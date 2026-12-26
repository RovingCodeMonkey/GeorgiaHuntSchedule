/**
 * React hooks for the trip's Messages tab: paged log loading ("Earlier messages"), sending (reusing stage 2's offline queue),
 * message removal, read cursor (`PUT /seen`), and mute toggle (`PUT /me`).
 */
import type { TripDto, TripEventDto } from '@ga-hunts/api/rpc';
import { DEFAULT_LOG_PAGE } from '@ga-hunts/api/trip-events';
import { notifications } from '@mantine/notifications';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, unwrap } from '../api/client';
import { meQuery } from '../auth/session';
import { newClientId } from './useCheckIn';
import { queuePhotoUpload, setPhotoUploadCompletedHandler } from './photoUploads';
import type { ShrunkPhoto } from './shrink';
import { applyTrip, TRIP_KEY, tripErrorText, useTripChange } from './useTrips';
import { sendOrKeep } from './useWaiting';
import type { WaitingCheckIn } from './core/waitingItem';
import type { TripLiveState } from './useTripLive';

export interface StagedPhoto extends ShrunkPhoto {
  readonly localId: string;
  readonly previewUrl: string;
  readonly alt: string;
}

export interface FailedMessage {
  readonly client_id: string;
  readonly text: string;
  readonly at: string;
  readonly message: string;
}

/**
 * Loads the newest page of the trip's log (at least 100 items, or `unread + 10`) and lets the user prepend older pages
 * with `loadEarlier()`. Automatically merges updates whenever `trip.rev` advances.
 */
export function useTripMessages(
  trip: Pick<TripDto, 'id' | 'rev' | 'unread'>,
  liveEvents: readonly TripEventDto[] = [],
): {
  readonly events: readonly TripEventDto[];
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly loadingEarlier: boolean;
  readonly error: unknown;
  readonly refetch: () => void;
  readonly loadEarlier: () => Promise<void>;
} {
  const pageSize = Math.max(DEFAULT_LOG_PAGE, trip.unread + 10);
  const [earlier, setEarlier] = useState<readonly TripEventDto[]>([]);
  const [earlierHasMore, setEarlierHasMore] = useState<boolean | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const latestQuery = useQuery({
    queryKey: [...TRIP_KEY, trip.id, 'messages', trip.rev, pageSize],
    queryFn: async () =>
      unwrap(
        api.trips[':tripId'].changes.$get({
          param: { tripId: String(trip.id) },
          query: { after: '0', limit: String(pageSize) },
        }),
      ),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  // Merge earlier pages, newest server page, and live WebSocket messages, preferring newer `rev` for any overlapping id.
  const latestEvents = latestQuery.data?.events ?? [];
  const mergedMap = new Map<number, TripEventDto>();
  for (const e of earlier) mergedMap.set(e.id, e);
  for (const e of latestEvents) {
    const existing = mergedMap.get(e.id);
    if (!existing || e.rev >= existing.rev) mergedMap.set(e.id, e);
  }
  for (const e of liveEvents) {
    const existing = mergedMap.get(e.id);
    if (!existing || e.rev >= existing.rev) mergedMap.set(e.id, e);
  }
  const events = [...mergedMap.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  const hasMore = earlierHasMore ?? latestQuery.data?.has_more ?? false;

  const loadEarlier = useCallback(async () => {
    const oldest = events[0];
    if (!oldest || loadingEarlier) return;
    setLoadingEarlier(true);
    try {
      const page = await unwrap(
        api.trips[':tripId'].changes.$get({
          param: { tripId: String(trip.id) },
          query: { after: '0', before: String(oldest.id), limit: String(DEFAULT_LOG_PAGE) },
        }),
      );
      setEarlier((prev) => {
        const byId = new Map<number, TripEventDto>();
        for (const e of page.events) byId.set(e.id, e);
        for (const e of prev) if (!byId.has(e.id)) byId.set(e.id, e);
        return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
      });
      setEarlierHasMore(page.has_more);
    } catch (error) {
      notifications.show({ color: 'red', message: tripErrorText(error) });
    } finally {
      setLoadingEarlier(false);
    }
  }, [events, loadingEarlier, trip.id]);

  return {
    events,
    hasMore,
    loading: latestQuery.isPending && events.length === 0,
    loadingEarlier,
    error: latestQuery.error,
    refetch: () => {
      void latestQuery.refetch();
    },
    loadEarlier,
  };
}

/**
 * Sends messages through stage 2's offline queue (`sendOrKeep`), so offline messages wait for signal and never double.
 * Messages with photos go over HTTP first (creating pending photo slots), then enqueue the shrunk JPEG blobs for
 * sequential background upload. Keeps refused messages locally with their text so the user can retry without retyping.
 */
export function useSendMessage(
  trip: TripDto,
  live?: Pick<TripLiveState, 'connected' | 'sendMessage'>,
): {
  readonly send: (text: string, photos?: readonly StagedPhoto[], retryId?: string) => Promise<boolean>;
  readonly failed: readonly FailedMessage[];
  readonly retry: (item: FailedMessage) => Promise<boolean>;
  readonly dismiss: (clientId: string) => void;
} {
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState<readonly FailedMessage[]>([]);

  useEffect(() => {
    setPhotoUploadCompletedHandler((completedTripId) => {
      if (completedTripId === trip.id) {
        void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, trip.id] });
      }
    });
    return () => {
      setPhotoUploadCompletedHandler(null);
    };
  }, [queryClient, trip.id]);

  const send = useCallback(
    async (raw: string, photos: readonly StagedPhoto[] = [], retryId?: string): Promise<boolean> => {
      const text = raw.trim();
      if (text === '' && photos.length === 0) return false;
      const client_id = retryId ?? newClientId();
      const at = new Date().toISOString();
      setFailed((prev) => prev.filter((f) => f.client_id !== client_id));

      if (photos.length > 0) {
        try {
          const res = await unwrap(
            api.trips[':tripId'].messages.$post({
              param: { tripId: String(trip.id) },
              json: {
                client_id,
                text,
                photos: photos.map((p) => ({
                  width: p.width,
                  height: p.height,
                  ...(p.alt.trim() ? { alt: p.alt.trim() } : {}),
                })),
                at,
                sent_at: at,
              },
            }),
          );
          if (res.trip) applyTrip(queryClient, trip.id, res.trip);
          void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, trip.id, 'messages'] });
          for (let i = 0; i < photos.length; i++) {
            const staged = photos[i];
            const slot = res.message.photos[i];
            if (staged && slot) {
              await queuePhotoUpload({
                userId: trip.me.user.id,
                tripId: trip.id,
                photoId: slot.id,
                thumb: staged.thumb,
                full: staged.full,
              });
            }
          }
          return true;
        } catch (error) {
          setFailed((prev) => [...prev, { client_id, text, at, message: tripErrorText(error) }]);
          return false;
        }
      }

      if (live?.connected) {
        const wsOutcome = await live.sendMessage({ client_id, text, at, sent_at: at });
        if (wsOutcome === 'sent') return true;
        if (typeof wsOutcome === 'object') {
          setFailed((prev) => [...prev, { client_id, text, at, message: wsOutcome.refused }]);
          return false;
        }
        // 'fallback': fall through to stage 2's offline queue with the exact same `client_id`.
      }
      const item: WaitingCheckIn = {
        client_id,
        user_id: trip.me.user.id,
        trip_id: trip.id,
        at,
        said: { message: text },
        shown: { state: null, place: null, back_by: null },
        phone: null,
        tried: false,
        by_itself: false,
        refused: null,
      };
      const signedIn = queryClient.getQueryData(meQuery.queryKey)?.user?.id;
      const outcome = await sendOrKeep(item, signedIn);
      if (outcome.kind === 'refused') {
        setFailed((prev) => [...prev, { client_id, text, at, message: outcome.message }]);
        return false;
      }
      if (outcome.kind === 'sent') {
        applyTrip(queryClient, trip.id, outcome.trip);
      }
      return true;
    },
    [live, queryClient, trip.id, trip.me.user.id],
  );

  const retry = useCallback((item: FailedMessage) => send(item.text, [], item.client_id), [send]);
  const dismiss = useCallback((clientId: string) => {
    setFailed((prev) => prev.filter((f) => f.client_id !== clientId));
  }, []);

  return { send, failed, retry, dismiss };
}

/** Removes a message in place (author or trip maker). */
export function useRemoveMessage(tripId: number): (eventId: number) => Promise<void> {
  const change = useTripChange(tripId);
  return useCallback(
    async (eventId: number) => {
      await change(() =>
        unwrap(
          api.trips[':tripId'].messages[':eventId'].$delete({
            param: { tripId: String(tripId), eventId: String(eventId) },
          }),
        ),
      );
    },
    [change, tripId],
  );
}

/**
 * Advances `seen_rev` on the server when the user views messages up to `rev`.
 * Deduplicated per ref so each `rev` is sent at most once and never bumps `trips.rev`.
 */
export function useMarkSeen(
  trip: Pick<TripDto, 'id' | 'me'>,
  live?: Pick<TripLiveState, 'sendSeen'>,
): (rev: number) => void {
  const queryClient = useQueryClient();
  const sentRef = useRef(trip.me.seen_rev);

  useEffect(() => {
    if (trip.me.seen_rev > sentRef.current) sentRef.current = trip.me.seen_rev;
  }, [trip.me.seen_rev]);

  return useCallback(
    (rev: number) => {
      if (rev <= sentRef.current) return;
      sentRef.current = rev;
      // Optimistically clear unread locally.
      queryClient.setQueryData<TripDto>([...TRIP_KEY, trip.id], (known) => {
        if (!known) return known;
        const nextSeen = Math.max(known.me.seen_rev, rev);
        return {
          ...known,
          unread: 0,
          me: { ...known.me, seen_rev: nextSeen },
          people: known.people.map((p) => (p.user.id === known.me.user.id ? { ...p, seen_rev: nextSeen } : p)),
        };
      });
      if (live?.sendSeen(rev)) return;
      void unwrap(
        api.trips[':tripId'].seen.$put({
          param: { tripId: String(trip.id) },
          json: { rev },
        }),
      ).catch(() => {
        // Ignore transient offline failures; next view retries.
      });
    },
    [live, queryClient, trip.id],
  );
}

/** Toggles message notification mute for this trip (never silences overdue notices). */
export function useToggleMute(tripId: number): (muted: boolean) => Promise<void> {
  const change = useTripChange(tripId);
  return useCallback(
    async (muted: boolean) => {
      await change(() =>
        unwrap(
          api.trips[':tripId'].me.$put({
            param: { tripId: String(tripId) },
            json: { status: 'going', muted },
          }),
        ),
      );
    },
    [change, tripId],
  );
}

/** Reports another member's message to the site's staff. */
export function useReportMessage(tripId: number): (eventId: number, reason: string) => Promise<void> {
  return useCallback(
    async (eventId: number, reason: string) => {
      await unwrap(
        api.trips[':tripId'].messages[':eventId'].report.$post({
          param: { tripId: String(tripId), eventId: String(eventId) },
          json: { reason },
        }),
      );
    },
    [tripId],
  );
}

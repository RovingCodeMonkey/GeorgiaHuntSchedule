/**
 * React hooks for the trip's Messages tab: paged log loading ("Earlier messages"), sending (reusing stage 2's offline queue),
 * message removal, read cursor (`PUT /seen`), and mute toggle (`PUT /me`).
 */
import type { TripDto, TripEventDto } from '@ga-hunts/api/rpc';
import { DEFAULT_LOG_PAGE } from '@ga-hunts/api/trip-events';
import { TRIP_USER_HEADER } from '@ga-hunts/api/trip-user';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api, unwrap } from '../api/client';
import { meQuery } from '../auth/session';
import { messageKeptUntil } from './core/waiting';
import type { WaitingCheckIn } from './core/waitingItem';
import { changeUnsent, type FailedMessage, type StagedPhoto } from './drafts';
import { queuePhotoUpload } from './photoUploads';
import { newClientId } from './useCheckIn';
import type { TripLiveState } from './useTripLive';
import {
  applyTrip,
  newestTripLog,
  noteSeen,
  TRIP_KEY,
  tripErrorText,
  tripMessagesQuery,
  useTripChange,
} from './useTrips';
import { sendOrKeep } from './useWaiting';

/**
 * Loads the newest page of the trip's log (at least 100 items, or `unread + 10`) and lets the user prepend older pages
 * with `loadEarlier()`. Automatically merges updates whenever `trip.rev` advances. Without signal it is the phone's copy.
 */
export function useTripMessages(
  trip: Pick<TripDto, 'id' | 'rev' | 'unread'>,
  liveEvents: readonly TripEventDto[] = [],
): {
  readonly events: readonly TripEventDto[];
  /** The trip's `rev` once everything up to it is here; null while the list is still an older one. */
  readonly upToRev: number | null;
  readonly hasMore: boolean;
  readonly loading: boolean;
  readonly loadingEarlier: boolean;
  readonly error: unknown;
  readonly refetch: () => void;
  readonly loadEarlier: () => Promise<void>;
} {
  const queryClient = useQueryClient();
  const [earlier, setEarlier] = useState<readonly TripEventDto[]>([]);
  const [earlierHasMore, setEarlierHasMore] = useState<boolean | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const latestQuery = useQuery({
    ...tripMessagesQuery(trip),
    placeholderData: (previous) => previous ?? newestTripLog(queryClient, trip.id),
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
    upToRev: latestQuery.isSuccess && !latestQuery.isPlaceholderData ? trip.rev : null,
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
 * sequential background upload. One the site didn't take stays whole in `drafts.ts`, so trying again sends its words and its
 * photos together.
 */
export function useSendMessage(
  trip: TripDto,
  live?: Pick<TripLiveState, 'connected' | 'sendMessage'>,
): {
  readonly send: (text: string, photos?: readonly StagedPhoto[], retryId?: string) => Promise<boolean>;
  readonly retry: (item: FailedMessage) => Promise<boolean>;
  readonly dismiss: (clientId: string) => void;
} {
  const queryClient = useQueryClient();
  const tripId = trip.id;
  const userId = trip.me.user.id;

  const dismiss = useCallback(
    (clientId: string) => {
      changeUnsent(userId, tripId, ({ failed }) => ({ failed: failed.filter((f) => f.client_id !== clientId) }));
    },
    [tripId, userId],
  );

  const send = useCallback(
    async (raw: string, photos: readonly StagedPhoto[] = [], retryId?: string): Promise<boolean> => {
      const text = raw.trim();
      if (text === '' && photos.length === 0) return false;
      const client_id = retryId ?? newClientId();
      const now = new Date();
      const at = now.toISOString();
      const until = messageKeptUntil(trip, now);
      dismiss(client_id);
      const failedWith = (message: string): false => {
        changeUnsent(userId, tripId, ({ failed }) => ({ failed: [...failed, { client_id, text, photos, message }] }));
        return false;
      };

      if (photos.length > 0) {
        try {
          const res = await unwrap(
            api.trips[':tripId'].messages.$post(
              {
                param: { tripId: String(tripId) },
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
              },
              { headers: { [TRIP_USER_HEADER]: userId } },
            ),
          );
          if (res.trip) applyTrip(queryClient, tripId, res.trip);
          void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, tripId, 'messages'] });
          for (const [i, { thumb, full }] of photos.entries()) {
            const slot = res.message.photos[i];
            // One that is there already: the answer to an earlier try was lost.
            if (slot && !slot.ready) await queuePhotoUpload({ userId, tripId, photoId: slot.id, thumb, full, until });
          }
          return true;
        } catch (error) {
          return failedWith(tripErrorText(error));
        }
      }

      if (live?.connected) {
        const wsOutcome = await live.sendMessage({ client_id, text, at, sent_at: at, user_id: userId });
        if (wsOutcome === 'sent') return true;
        if (typeof wsOutcome === 'object') return failedWith(wsOutcome.refused);
        // 'fallback': fall through to stage 2's offline queue with the exact same `client_id`.
      }
      const item: WaitingCheckIn = {
        client_id,
        user_id: userId,
        trip_id: tripId,
        at,
        until,
        said: { message: text },
        shown: { state: null, place: null, back_by: null },
        phone: null,
        tried: false,
        by_itself: false,
        refused: null,
      };
      const signedIn = queryClient.getQueryData(meQuery.queryKey)?.user?.id;
      const outcome = await sendOrKeep(item, signedIn);
      if (outcome.kind === 'refused') return failedWith(outcome.message);
      if (outcome.kind === 'sent') applyTrip(queryClient, tripId, outcome.trip);
      return true;
    },
    [dismiss, live, queryClient, trip, tripId, userId],
  );

  const retry = useCallback((item: FailedMessage) => send(item.text, item.photos, item.client_id), [send]);

  return { send, retry, dismiss };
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
 * Tells the site that this user has seen the messages up to `rev`. The trip here changes only once the site has it: what the
 * site believes unseen is what it still sends a notification for. The caller tells it again until then.
 */
export function useTellSeen(
  trip: Pick<TripDto, 'id' | 'me'>,
  live?: Pick<TripLiveState, 'sendSeen'>,
): (rev: number) => void {
  const queryClient = useQueryClient();
  const tripId = trip.id;
  const userId = trip.me.user.id;
  const sendSeen = live?.sendSeen;
  return useCallback(
    (rev: number) => {
      // The answer comes as the socket's own `seen` (`useTripLive`).
      if (sendSeen?.(rev)) return;
      unwrap(api.trips[':tripId'].seen.$put({ param: { tripId: String(tripId) }, json: { rev } })).then(
        ({ seen_rev: seenRev }) => {
          noteSeen(queryClient, tripId, userId, seenRev);
        },
        () => undefined,
      );
    },
    [sendSeen, queryClient, tripId, userId],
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

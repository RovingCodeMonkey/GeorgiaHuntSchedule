/**
 * React hook wrapping `createTripLiveClient` for one open trip:
 * - Connects over WebSocket when signed in and online; stops the 30 s HTTP poll while connected.
 * - Falls back to the 30 s HTTP poll (`['trip', id, 'live']`) whenever the socket is closed or unavailable.
 * - Streams incoming messages, read receipts (`seen`), presence (`online`), typing indicators, and `news` into TanStack Query.
 */
import type { TripDto, TripEventDto } from '@ga-hunts/api/rpc';
import { WS_CLOSE, type LiveEventDto } from '@ga-hunts/api/trip-live';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { meQuery } from '../auth/session';
import { createTripLiveClient, tripLiveUrl, type SendLiveResult, type TripLiveClient } from './live';
import { useNoSignal } from './useNoSignal';
import { cachedTrip, newestTripLog, noteSeen, TRIP_KEY } from './useTrips';

const LIVE_POLL_MS = 30_000;
const EMPTY_IDS: ReadonlySet<string> = new Set();

export interface TripLiveState {
  readonly connected: boolean;
  readonly onlineIds: ReadonlySet<string>;
  readonly typingIds: ReadonlySet<string>;
  readonly sendMessage: (input: {
    readonly client_id: string;
    readonly text: string;
    readonly at: string;
    readonly sent_at?: string | null;
    /** Who wrote it: the site refuses it when the connection is someone else's. */
    readonly user_id: string;
  }) => Promise<SendLiveResult>;
  readonly sendSeen: (rev: number) => boolean;
  readonly sendTyping: () => void;
  /** Latest messages pushed live over WebSocket for instant rendering without waiting on a refetch. */
  readonly liveEvents: readonly TripEventDto[];
}

export function useTripLiveConnection(trip: Pick<TripDto, 'id' | 'rev' | 'me'>): TripLiveState {
  const queryClient = useQueryClient();
  const noSignal = useNoSignal();
  const clientRef = useRef<TripLiveClient | null>(null);
  const initialRevRef = useRef(trip.rev);
  const [connected, setConnected] = useState(false);
  const [onlineIds, setOnlineIds] = useState<ReadonlySet<string>>(EMPTY_IDS);
  const [typingIds, setTypingIds] = useState<ReadonlySet<string>>(EMPTY_IDS);
  const [liveEvents, setLiveEvents] = useState<readonly TripEventDto[]>([]);
  const { id } = trip;
  const meId = trip.me.user.id;
  const isGoing = trip.me.status === 'going';
  const active = isGoing && !noSignal && typeof WebSocket !== 'undefined';

  /** The socket was closed as signed out: it stays closed until the site says that this user is signed in after all. */
  const refused = useRef(false);
  /**
   * Asks who is signed in. Nobody: the page says so (`TripPage`), and asks for nothing more. Still this user, with a
   * new sign-in, as after changing the password: live again.
   */
  const askWhoIsIn = useCallback(async (): Promise<void> => {
    try {
      const { user } = await queryClient.query({ ...meQuery, staleTime: 0 });
      if (user?.id !== meId || !refused.current) return;
      refused.current = false;
      clientRef.current?.start();
    } catch {
      // No answer: the poll goes on, and the next one it gets settles it.
    }
  }, [meId, queryClient]);

  // Fallback 30 s HTTP poll: active when not connected over WebSocket, and keeps `['trip', id, 'live']` refetchable.
  useQuery({
    queryKey: [...TRIP_KEY, id, 'live'],
    queryFn: async () => {
      const again = (): void => {
        void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, id], exact: true });
      };
      try {
        const after = cachedTrip(queryClient, id)?.rev ?? trip.rev;
        const { rev } = await unwrap(
          api.trips[':tripId'].changes.$get({ param: { tripId: String(id) }, query: { after: String(after) } }),
        );
        if (rev > (cachedTrip(queryClient, id)?.rev ?? after)) again();
        if (refused.current) void askWhoIsIn();
        return rev;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) again();
        if (error instanceof ApiError && error.status === 401) void askWhoIsIn();
        throw error;
      }
    },
    initialData: trip.rev,
    staleTime: LIVE_POLL_MS / 2,
    refetchInterval: connected ? false : LIVE_POLL_MS,
    retry: false,
  });

  useEffect(() => {
    clientRef.current?.setLastRev(trip.rev);
  }, [trip.rev]);

  useEffect(() => {
    if (!active) return;

    const invalidateTrip = (): void => {
      void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, id], exact: true });
    };

    /** Messages that came here: one comes again when its photos are in, or when it is removed. */
    const known = new Set<number>();
    refused.current = false;

    const client = createTripLiveClient({
      url: tripLiveUrl(id),
      userId: meId,
      initialRev: cachedTrip(queryClient, id)?.rev ?? initialRevRef.current,
      onConnectionChange: setConnected,
      onHello: ({ rev, seen }) => {
        for (const [userId, seenRev] of Object.entries(seen)) noteSeen(queryClient, id, userId, seenRev);
        const trip = cachedTrip(queryClient, id);
        if (trip && rev > trip.rev) invalidateTrip();
      },
      onMessage: (rawEvent: LiveEventDto, rev: number) => {
        const event: TripEventDto = { ...rawEvent, photos: rawEvent.photos ?? [] };
        setLiveEvents((prev) => {
          const idx = prev.findIndex((e) => e.id === event.id);
          if (idx >= 0) {
            const existing = prev[idx];
            if (existing && event.rev < existing.rev) return prev;
            const next = [...prev];
            next[idx] = event;
            return next;
          }
          return [...prev, event];
        });
        const again =
          known.has(event.id) || (newestTripLog(queryClient, id)?.events.some((e) => e.id === event.id) ?? false);
        known.add(event.id);
        queryClient.setQueryData<TripDto>([...TRIP_KEY, id], (current) => {
          if (!current) return current;
          const own = event.by?.id === current.me.user.id;
          const isNew =
            !own &&
            !again &&
            !event.removed &&
            // The trip as it was fetched counts this one already.
            event.rev > current.rev &&
            // It came before this page did: only its photo is new.
            !event.photos.some((p) => p.ready);
          // Their own message is no news to them, but what others wrote before it may be.
          const caughtUp = own && current.me.seen_rev >= current.rev;
          return {
            ...current,
            rev: Math.max(current.rev, rev),
            unread: isNew ? current.unread + 1 : current.unread,
            me: caughtUp ? { ...current.me, seen_rev: Math.max(current.me.seen_rev, rev) } : current.me,
          };
        });
      },
      onNews: (rev) => {
        const trip = cachedTrip(queryClient, id);
        if (!trip || rev > trip.rev) invalidateTrip();
      },
      onGap: () => {
        invalidateTrip();
      },
      onSeen: (userId, rev) => {
        noteSeen(queryClient, id, userId, rev);
      },
      onOnlineChange: setOnlineIds,
      onTypingChange: setTypingIds,
      onPermanentClose: (code) => {
        if (code === WS_CLOSE.unauthorized) {
          refused.current = true;
          void askWhoIsIn();
        } else {
          invalidateTrip();
        }
      },
    });
    clientRef.current = client;
    client.start();
    return () => {
      client.stop();
      clientRef.current = null;
      setConnected(false);
      setOnlineIds(EMPTY_IDS);
      setTypingIds(EMPTY_IDS);
    };
  }, [active, askWhoIsIn, id, meId, queryClient]);

  const sendMessage = useCallback(
    async (input: {
      readonly client_id: string;
      readonly text: string;
      readonly at: string;
      readonly sent_at?: string | null;
      readonly user_id: string;
    }): Promise<SendLiveResult> => {
      const client = clientRef.current;
      if (!client?.isConnected()) return 'fallback';
      return client.sendMessage(input);
    },
    [],
  );

  const sendSeen = useCallback((rev: number): boolean => {
    const client = clientRef.current;
    if (!client?.isConnected()) return false;
    client.sendSeen(rev);
    return true;
  }, []);

  const sendTyping = useCallback((): void => {
    clientRef.current?.sendTyping();
  }, []);

  return {
    connected: active && connected,
    onlineIds: active ? onlineIds : EMPTY_IDS,
    typingIds: active ? typingIds : EMPTY_IDS,
    sendMessage,
    sendSeen,
    sendTyping,
    liveEvents,
  };
}

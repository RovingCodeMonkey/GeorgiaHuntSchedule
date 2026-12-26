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
import { cachedTrip, TRIP_KEY } from './useTrips';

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
        return rev;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) again();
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

    const client = createTripLiveClient({
      url: tripLiveUrl(id),
      meId,
      initialRev: cachedTrip(queryClient, id)?.rev ?? initialRevRef.current,
      onConnectionChange: setConnected,
      onHello: ({ rev, seen }) => {
        const known = cachedTrip(queryClient, id);
        if (known && rev > known.rev) invalidateTrip();
        queryClient.setQueryData<TripDto>([...TRIP_KEY, id], (current) => {
          if (!current) return current;
          return {
            ...current,
            me: { ...current.me, seen_rev: Math.max(current.me.seen_rev, seen[current.me.user.id] ?? 0) },
            people: current.people.map((p) => {
              const s = seen[p.user.id];
              return s !== undefined && s > p.seen_rev ? { ...p, seen_rev: s } : p;
            }),
          };
        });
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
        queryClient.setQueryData<TripDto>([...TRIP_KEY, id], (current) => {
          if (!current) return current;
          const nextRev = Math.max(current.rev, rev);
          const fromOther = event.by?.id !== current.me.user.id && !event.removed;
          const nextUnread = fromOther && event.rev > current.me.seen_rev ? current.unread + 1 : current.unread;
          return {
            ...current,
            rev: nextRev,
            unread: nextUnread,
            me:
              event.by?.id === current.me.user.id
                ? { ...current.me, seen_rev: Math.max(current.me.seen_rev, rev) }
                : current.me,
          };
        });
      },
      onNews: (rev) => {
        const known = cachedTrip(queryClient, id);
        if (!known || rev > known.rev) invalidateTrip();
      },
      onGap: () => {
        invalidateTrip();
      },
      onSeen: (userId, rev) => {
        queryClient.setQueryData<TripDto>([...TRIP_KEY, id], (current) => {
          if (!current) return current;
          return {
            ...current,
            unread: userId === current.me.user.id ? 0 : current.unread,
            me:
              userId === current.me.user.id
                ? { ...current.me, seen_rev: Math.max(current.me.seen_rev, rev) }
                : current.me,
            people: current.people.map((p) => (p.user.id === userId && rev > p.seen_rev ? { ...p, seen_rev: rev } : p)),
          };
        });
      },
      onOnlineChange: setOnlineIds,
      onTypingChange: setTypingIds,
      onPermanentClose: (code) => {
        if (code === WS_CLOSE.unauthorized) {
          void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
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
  }, [active, id, meId, queryClient]);

  const sendMessage = useCallback(
    async (input: {
      readonly client_id: string;
      readonly text: string;
      readonly at: string;
      readonly sent_at?: string | null;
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

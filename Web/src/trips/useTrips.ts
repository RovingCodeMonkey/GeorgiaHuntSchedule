/**
 * The signed-in user's trips: the list, one trip, and every change to one. Personal: never in the saved copy of public
 * answers, dropped on sign-out (`dropPersonalQueries`); the trips that are on or near are kept on the phone in a store of
 * their own (`TripKeeper.tsx`). A change answers with the trip as
 * it is then, which replaces the cached one; a change someone else beat answers 409 `STALE` with the current trip,
 * which replaces it too, and the page says so. An open trip hears of others' changes by itself (`useTripLive.ts`), so a form
 * keeps the `rev` it was opened on and only takes the newer one after a 409 (`onStale`): saving over a change nobody saw
 * is what `rev` is there to prevent.
 */
import type { TripDto, TripEventDto, TripResponse, TripsResponse, TripStaleBody } from '@ga-hunts/api/rpc';
import { DEFAULT_LOG_PAGE } from '@ga-hunts/api/trip-events';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { pageUserId, PHONE_USER_KEY } from '../api/pageUser';
import { refreshMe, useMe } from '../auth/session';
import { refreshMarks } from '../marks/useMarks';
import type { SavedTrip } from './core/waiting';

export const TRIPS_KEY = ['trips'] as const;
export const TRIP_KEY = ['trip'] as const;

export type { TripDto, TripsResponse };

export const cachedTrip = (queryClient: QueryClient, id: number): TripDto | undefined =>
  queryClient.getQueryData<TripDto>([...TRIP_KEY, id]);

export { PHONE_USER_KEY };
export type PhoneUser = SavedTrip['user'];

export function usePhoneUser(): PhoneUser | null {
  return useQuery<PhoneUser>({ queryKey: PHONE_USER_KEY, enabled: false, staleTime: Infinity }).data ?? null;
}

/** Whether to ask for trips: someone is signed in, or may be, as this phone has their copies. */
function useMayHaveTrips(): boolean {
  const me = useMe().data;
  const phone = usePhoneUser();
  return me ? me.user !== null : phone !== null;
}

/** The user's trips: on now, invites, coming up, past (only while signed in). */
export function useTrips(): UseQueryResult<TripsResponse> {
  const signedIn = useMayHaveTrips();
  return useQuery({
    queryKey: TRIPS_KEY,
    queryFn: () => unwrap(api.trips.$get()),
    enabled: signedIn,
    staleTime: 30_000,
  });
}

/** One trip as this user sees it. A trip they aren't on (or no longer on) is a 404 `ApiError`. */
export const tripQuery = (queryClient: QueryClient, id: number) =>
  ({
    queryKey: [...TRIP_KEY, id],
    queryFn: async (): Promise<TripDto> => {
      const { trip } = await unwrap(api.trips[':tripId'].$get({ param: { tripId: String(id) } }));
      if (!trip) throw new ApiError('No such trip', 404, 'NOT_FOUND', null);
      // Asked before this user's own change and answered after it: the change's answer is the newer one.
      const known = cachedTrip(queryClient, id);
      return known && known.rev > trip.rev ? known : trip;
    },
    staleTime: 15_000,
    // A trip that isn't there won't appear by asking again.
    retry: (count: number, error: Error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  }) as const;

/** One trip, once `wanted` (`tripQuery`). */
export function useTrip(id: number, wanted = true): UseQueryResult<TripDto> {
  const signedIn = useMayHaveTrips();
  return useQuery({ ...tripQuery(useQueryClient(), id), enabled: signedIn && wanted });
}

/** The newest part of a trip's log, oldest line first. */
export interface TripLog {
  readonly events: readonly TripEventDto[];
  /** Whether there are older lines. */
  readonly has_more: boolean;
}

const messagesKey = (tripId: number) => [...TRIP_KEY, tripId, 'messages'] as const;

/** The trip's log as it is at the trip's `rev`: its newest page, with everything this user hasn't seen. */
export const tripMessagesQuery = (trip: Pick<TripDto, 'id' | 'rev' | 'unread'>) =>
  ({
    queryKey: [...messagesKey(trip.id), trip.rev],
    queryFn: async (): Promise<TripLog> => {
      const limit = String(Math.max(DEFAULT_LOG_PAGE, trip.unread + 10));
      const { events, has_more } = await unwrap(
        api.trips[':tripId'].changes.$get({ param: { tripId: String(trip.id) }, query: { after: '0', limit } }),
      );
      return { events, has_more };
    },
    staleTime: Infinity,
  }) as const;

/** The newest log this page has of a trip, at whatever `rev`: what to show until the trip's own comes. */
export function newestTripLog(queryClient: QueryClient, tripId: number): TripLog | undefined {
  const revOf = (key: readonly unknown[]): number => Number(key.at(-1));
  return queryClient
    .getQueriesData<TripLog>({ queryKey: messagesKey(tripId) })
    .filter(([, log]) => log !== undefined)
    .sort(([a], [b]) => revOf(b) - revOf(a))[0]?.[1];
}

/** Puts in the trip that `userId` has seen it up to `rev`, as the site just said. */
export function noteSeen(queryClient: QueryClient, tripId: number, userId: string, rev: number): void {
  const known = cachedTrip(queryClient, tripId);
  if (!known) return;
  const mine = userId === known.me.user.id;
  const all = rev >= known.rev;
  queryClient.setQueryData<TripDto>([...TRIP_KEY, tripId], {
    ...known,
    unread: mine && all ? 0 : known.unread,
    me: mine ? { ...known.me, seen_rev: Math.max(known.me.seen_rev, rev) } : known.me,
    people: known.people.map((p) => (p.user.id === userId && rev > p.seen_rev ? { ...p, seen_rev: rev } : p)),
  });
  // Seen in part (on another device, before the newest came): only the site knows how many are left.
  if (mine && !all && known.unread > 0 && rev > known.me.seen_rev) {
    void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, tripId], exact: true });
  }
}

/** The trip a 409 `STALE` answer carries (someone else changed it first), else undefined. */
export function staleTrip(error: unknown): TripDto | null | undefined {
  if (!(error instanceof ApiError) || error.code !== 'STALE') return undefined;
  const body = error.body as Partial<TripStaleBody> | null;
  return body?.trip ?? null;
}

/** What to say for a failed change. */
export function tripErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status !== 500) return error.message;
  return 'Could not save that. Try again.';
}

/** What a change touches beside the trip: the user's marks, and what `/api/me` says about trips. */
export interface Touched {
  readonly marks?: boolean;
  readonly me?: boolean;
}

/**
 * Keeps a trip the site answered with. Not one that came too late, when the page is someone else's by now: they would see it as
 * the last user did, and what is tapped on it would go out in their name (`api/pageUser.ts`). Returns whether it is this user's.
 */
function keepTrip(queryClient: QueryClient, trip: TripDto): boolean {
  if (trip.me.user.id !== pageUserId()) return false;
  // Several changes at once (marking people home) can be answered out of order: the newest stays.
  queryClient.setQueryData<TripDto>([...TRIP_KEY, trip.id], (known) => (known && known.rev > trip.rev ? known : trip));
  return true;
}

/**
 * Puts a change's answer in the cache: the trip as it is now, or null once the user is off it. Returns whether it is still
 * the page's user's (`keepTrip`).
 */
export function applyTrip(
  queryClient: QueryClient,
  tripId: number,
  trip: TripDto | null,
  { marks = false, me = false }: Touched = {},
): boolean {
  if (trip) {
    if (!keepTrip(queryClient, trip)) return false;
  } else queryClient.removeQueries({ queryKey: [...TRIP_KEY, tripId] });
  void queryClient.invalidateQueries({ queryKey: TRIPS_KEY });
  if (marks) void refreshMarks(queryClient);
  if (me) void refreshMe(queryClient);
  return true;
}

/**
 * Runs one change to a trip and puts the answer in the cache. Resolves to the trip as it is now (null once the user
 * is off it), or undefined when it failed (it has said why) or the page is someone else's by now. A stale change shows the other person's change and
 * says "Someone changed this a moment ago". `marks`: it can mark hunts Going; `me`: it answers an invite, so the
 * number on the account menu changes, or it says where they are, which the strip shows. `onStale` gets the trip as it is
 * now, for a form to go on from.
 */
export function useTripChange(
  tripId: number,
): (
  run: () => Promise<TripResponse>,
  options?: Touched & { readonly onStale?: (trip: TripDto) => void },
) => Promise<TripDto | null | undefined> {
  const queryClient = useQueryClient();
  return useCallback(
    async (run, options) => {
      try {
        const { trip } = await run();
        return applyTrip(queryClient, tripId, trip, options) ? trip : undefined;
      } catch (error) {
        // Removed from the trip meanwhile: ask again, so the page says so.
        if (error instanceof ApiError && error.status === 404) {
          void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, tripId] });
        }
        const current = staleTrip(error);
        if (current !== undefined) {
          if (current) {
            if (!keepTrip(queryClient, current)) return undefined;
            options?.onStale?.(current);
          }
          notifications.show({
            color: 'yellow',
            message: 'Someone changed this a moment ago. Here it is as it is now: check it, then try again.',
          });
          return undefined;
        }
        // One message for several that fail together.
        notifications.show({ id: `trip-${String(tripId)}-failed`, color: 'red', message: tripErrorText(error) });
        return undefined;
      }
    },
    [queryClient, tripId],
  );
}

/**
 * Makes a trip from the ticked hunts; resolves to its id, or null when it failed (it has said why) or the page is someone
 * else's by now.
 */
export function useCreateTrip(): {
  readonly create: (body: Parameters<typeof api.trips.$post>[0]['json']) => Promise<number | null>;
  readonly creating: boolean;
} {
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = useMutation({
    mutationFn: (json: Parameters<typeof api.trips.$post>[0]['json']) => unwrap(api.trips.$post({ json })),
  });
  const create = useCallback(
    async (json: Parameters<typeof api.trips.$post>[0]['json']) => {
      try {
        const { trip } = await mutateAsync(json);
        if (!trip || !keepTrip(queryClient, trip)) return null;
        void queryClient.invalidateQueries({ queryKey: TRIPS_KEY });
        void refreshMarks(queryClient);
        return trip.id;
      } catch (error) {
        notifications.show({ color: 'red', message: tripErrorText(error) });
        return null;
      }
    },
    [mutateAsync, queryClient],
  );
  return { create, creating: isPending };
}

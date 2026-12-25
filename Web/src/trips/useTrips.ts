/**
 * The signed-in user's trips: the list, one trip, and every change to one. Personal: never in the saved copy of public
 * answers, dropped on sign-out (`dropPersonalQueries`); the trips that are on or near are kept on the phone in a store of
 * their own (`TripKeeper.tsx`). A change answers with the trip as
 * it is then, which replaces the cached one; a change someone else beat answers 409 `STALE` with the current trip,
 * which replaces it too, and the page says so. An open trip asks for others' changes by itself (`useTripLive`), so a form
 * keeps the `rev` it was opened on and only takes the newer one after a 409 (`onStale`): saving over a change nobody saw
 * is what `rev` is there to prevent.
 */
import type { TripDto, TripEventDto, TripResponse, TripsResponse, TripStaleBody } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { refreshMe, useMe } from '../auth/session';
import { refreshMarks } from '../marks/useMarks';
import type { SavedTrip } from './core/waiting';

export const TRIPS_KEY = ['trips'] as const;
export const TRIP_KEY = ['trip'] as const;

export type { TripDto, TripsResponse };

/** How often an open trip asks for changes, while it is on screen. */
const LIVE_MS = 30_000;

export const cachedTrip = (queryClient: QueryClient, id: number): TripDto | undefined =>
  queryClient.getQueryData<TripDto>([...TRIP_KEY, id]);

/**
 * Whose copies on the phone the pages opened from, while the site hasn't said who is signed in (`openSaved.ts`). A name to go
 * by, never a session. Under the trips' key, so whatever drops trips drops it too.
 */
export const PHONE_USER_KEY = [...TRIP_KEY, 'phone'] as const;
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

/**
 * Keeps an open trip up to date: asks for its `rev` every 30 seconds while the page is on screen, and fetches the trip
 * again when it moved. Taken off it meanwhile, the trip's own query says so.
 */
export function useTripLive(trip: Pick<TripDto, 'id' | 'rev'>): void {
  const queryClient = useQueryClient();
  const { id } = trip;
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
    // The trip was just fetched: the first question comes after one interval, or on coming back to the page.
    initialData: trip.rev,
    staleTime: LIVE_MS / 2,
    refetchInterval: LIVE_MS,
    retry: false,
  });
}

/** The trip's log as it is at the trip's `rev`, oldest first. */
export const tripLogQuery = (trip: Pick<TripDto, 'id' | 'rev'>) =>
  ({
    queryKey: [...TRIP_KEY, trip.id, 'log', trip.rev],
    queryFn: async (): Promise<readonly TripEventDto[]> => {
      const { events } = await unwrap(
        api.trips[':tripId'].changes.$get({ param: { tripId: String(trip.id) }, query: { after: '0' } }),
      );
      return events;
    },
    staleTime: Infinity,
  }) as const;

/** The trip's log. Asked again when the trip's `rev` moves; the lines so far stay meanwhile. */
export function useTripLog(trip: Pick<TripDto, 'id' | 'rev'>): UseQueryResult<readonly TripEventDto[]> {
  return useQuery({ ...tripLogQuery(trip), placeholderData: keepPreviousData });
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

/** Puts a change's answer in the cache: the trip as it is now, or null once the user is off it. */
export function applyTrip(
  queryClient: QueryClient,
  tripId: number,
  trip: TripDto | null,
  { marks = false, me = false }: Touched = {},
): void {
  // Several changes at once (marking people home) can be answered out of order: the newest stays.
  if (trip) {
    queryClient.setQueryData<TripDto>([...TRIP_KEY, tripId], (known) => (known && known.rev > trip.rev ? known : trip));
  } else queryClient.removeQueries({ queryKey: [...TRIP_KEY, tripId] });
  void queryClient.invalidateQueries({ queryKey: TRIPS_KEY });
  if (marks) void refreshMarks(queryClient);
  if (me) void refreshMe(queryClient);
}

/**
 * Runs one change to a trip and puts the answer in the cache. Resolves to the trip as it is now (null once the user
 * is off it), or undefined when it failed (it has said why). A stale change shows the other person's change and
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
        applyTrip(queryClient, tripId, trip, options);
        return trip;
      } catch (error) {
        // Removed from the trip meanwhile: ask again, so the page says so.
        if (error instanceof ApiError && error.status === 404) {
          void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, tripId] });
        }
        const current = staleTrip(error);
        if (current !== undefined) {
          if (current) {
            queryClient.setQueryData([...TRIP_KEY, tripId], current);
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

/** Makes a trip from the ticked hunts; resolves to its id, or null when it failed (it has said why). */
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
        if (!trip) return null;
        queryClient.setQueryData([...TRIP_KEY, trip.id], trip);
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

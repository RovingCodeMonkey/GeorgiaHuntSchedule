/**
 * The signed-in user's trips: the list, one trip, and every change to one. Personal: never persisted offline
 * (only allowlisted public queries are), dropped on sign-out (`dropPersonalQueries`). A change answers with the trip as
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

export const TRIPS_KEY = ['trips'] as const;
export const TRIP_KEY = ['trip'] as const;

export type { TripDto, TripsResponse };

/** How often an open trip asks for changes, while it is on screen. */
const LIVE_MS = 30_000;

const cachedTrip = (queryClient: QueryClient, id: number): TripDto | undefined =>
  queryClient.getQueryData<TripDto>([...TRIP_KEY, id]);

/** The user's trips: on now, invites, coming up, past (only while signed in). */
export function useTrips(): UseQueryResult<TripsResponse> {
  const signedIn = Boolean(useMe().data?.user);
  return useQuery({
    queryKey: TRIPS_KEY,
    queryFn: () => unwrap(api.trips.$get()),
    enabled: signedIn,
    staleTime: 30_000,
  });
}

/** One trip as this user sees it, once `wanted`. A trip they aren't on (or no longer on) is a 404 `ApiError`. */
export function useTrip(id: number, wanted = true): UseQueryResult<TripDto> {
  const signedIn = Boolean(useMe().data?.user);
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...TRIP_KEY, id],
    queryFn: async () => {
      const { trip } = await unwrap(api.trips[':tripId'].$get({ param: { tripId: String(id) } }));
      if (!trip) throw new ApiError('No such trip', 404, 'NOT_FOUND', null);
      // Asked before this user's own change and answered after it: the change's answer is the newer one.
      const known = cachedTrip(queryClient, id);
      return known && known.rev > trip.rev ? known : trip;
    },
    enabled: signedIn && wanted,
    staleTime: 15_000,
    // A trip that isn't there won't appear by asking again.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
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

/** The trip's log, oldest first. Asked again when the trip's `rev` moves; the lines so far stay meanwhile. */
export function useTripLog(trip: Pick<TripDto, 'id' | 'rev'>): UseQueryResult<readonly TripEventDto[]> {
  return useQuery({
    queryKey: [...TRIP_KEY, trip.id, 'log', trip.rev],
    queryFn: async () => {
      const { events } = await unwrap(
        api.trips[':tripId'].changes.$get({ param: { tripId: String(trip.id) }, query: { after: '0' } }),
      );
      return events;
    },
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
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

/**
 * Runs one change to a trip and puts the answer in the cache. Resolves to the trip as it is now (null once the user
 * is off it), or undefined when it failed (it has said why). A stale change shows the other person's change and
 * says "Someone changed this a moment ago". `marks`: it can mark hunts Going; `me`: it answers an invite, so the
 * number on the account menu changes, or it says where they are, which the strip shows. `onStale` gets the trip as it is
 * now, for a form to go on from.
 */
export function useTripChange(tripId: number): (
  run: () => Promise<TripResponse>,
  options?: {
    readonly marks?: boolean;
    readonly me?: boolean;
    readonly onStale?: (trip: TripDto) => void;
  },
) => Promise<TripDto | null | undefined> {
  const queryClient = useQueryClient();
  return useCallback(
    async (run, options) => {
      try {
        const { trip } = await run();
        // Several changes at once (marking people home) can be answered out of order: the newest stays.
        if (trip) {
          queryClient.setQueryData<TripDto>([...TRIP_KEY, tripId], (known) =>
            known && known.rev > trip.rev ? known : trip,
          );
        } else queryClient.removeQueries({ queryKey: [...TRIP_KEY, tripId] });
        void queryClient.invalidateQueries({ queryKey: TRIPS_KEY });
        if (options?.marks) void refreshMarks(queryClient);
        if (options?.me) void refreshMe(queryClient);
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

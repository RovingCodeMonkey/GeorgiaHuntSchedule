/**
 * The signed-in user's trips: the list, one trip, and every change to one. Personal: never persisted offline
 * (only allowlisted public queries are), dropped on sign-out (`dropPersonalQueries`). A change answers with the trip as
 * it is then, which replaces the cached one; a change someone else beat answers 409 `STALE` with the current trip,
 * which replaces it too, and the page says so.
 */
import type { TripDto, TripResponse, TripsResponse, TripStaleBody } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { refreshMe, useMe } from '../auth/session';
import { refreshMarks } from '../marks/useMarks';

export const TRIPS_KEY = ['trips'] as const;
export const TRIP_KEY = ['trip'] as const;

export type { TripDto, TripsResponse };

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

/** One trip as this user sees it. A trip they aren't on (or no longer on) is a 404 `ApiError`. */
export function useTrip(id: number): UseQueryResult<TripDto> {
  const signedIn = Boolean(useMe().data?.user);
  return useQuery({
    queryKey: [...TRIP_KEY, id],
    queryFn: async () => {
      const { trip } = await unwrap(api.trips[':tripId'].$get({ param: { tripId: String(id) } }));
      if (!trip) throw new ApiError('No such trip', 404, 'NOT_FOUND', null);
      return trip;
    },
    enabled: signedIn,
    staleTime: 15_000,
    // A trip that isn't there won't appear by asking again.
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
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
 * number on the account menu changes.
 */
export function useTripChange(
  tripId: number,
): (
  run: () => Promise<TripResponse>,
  options?: { readonly marks?: boolean; readonly me?: boolean },
) => Promise<TripDto | null | undefined> {
  const queryClient = useQueryClient();
  return useCallback(
    async (run, options) => {
      try {
        const { trip } = await run();
        if (trip) queryClient.setQueryData([...TRIP_KEY, tripId], trip);
        else queryClient.removeQueries({ queryKey: [...TRIP_KEY, tripId] });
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
          if (current) queryClient.setQueryData([...TRIP_KEY, tripId], current);
          notifications.show({
            color: 'yellow',
            message: 'Someone changed this a moment ago. Here it is as it is now: check it, then try again.',
          });
          return undefined;
        }
        notifications.show({ color: 'red', message: tripErrorText(error) });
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

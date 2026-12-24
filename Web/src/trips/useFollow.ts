/**
 * Following someone's trip from home: by a private link, whose key goes in a request's body and never in an address, or as a
 * friend on the site. Both answer the same page (`FollowView`), look again every minute, and can say "I've heard from Sam".
 * Never kept offline: the queries aren't allowlisted (`app/queryPersist.ts`), and a link's is dropped on leaving the page.
 */
import type { FollowDto, FollowHeardResponse, FollowResponse, HeardBody } from '@ga-hunts/api/rpc';
import { firstName } from '@ga-hunts/api/trip-events';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { newClientId, showSaid, type Heard } from './useCheckIn';
import { TRIP_KEY, tripErrorText } from './useTrips';

/** How often an open page looks again. */
const LOOK_MS = 60_000;

const lookAgain = {
  refetchInterval: LOOK_MS,
  staleTime: LOOK_MS / 2,
  // Turned off or over: asking again won't bring it back.
  retry: (count: number, error: Error) => !(error instanceof ApiError && error.status < 500) && count < 2,
} as const;

/** A link that is wrong, turned off or over, or a trip this friend doesn't follow (any more). */
export const isGone = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

/** When the page's data is from, once looking again failed or waits for a connection; null while it is up to date. */
export const staleSince = (query: Pick<UseQueryResult, 'isError' | 'isPaused' | 'dataUpdatedAt'>): Date | null =>
  (query.isError || query.isPaused) && query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt) : null;

const linkKey = (key: string): QueryKey => ['follow', key];
const friendKey = (tripId: number): QueryKey => [...TRIP_KEY, tripId, 'following'];

export function useFollowLink(key: string): UseQueryResult<FollowDto> {
  return useQuery({
    queryKey: linkKey(key),
    queryFn: async () => (await unwrap(api.follow.$post({ json: { key } }))).follow,
    enabled: key !== '',
    gcTime: 0,
    ...lookAgain,
  });
}

/** Whom the signed-in user follows on a trip they aren't on; a 404 when nobody. */
export function useFollowing(tripId: number): UseQueryResult<readonly FollowDto[]> {
  return useQuery({
    queryKey: friendKey(tripId),
    queryFn: async () =>
      (await unwrap(api.trips[':tripId'].following.$get({ param: { tripId: String(tripId) } }))).following,
    ...lookAgain,
  });
}

/** How a follower's word is sent: by their link, or signed in. */
interface FollowRequests {
  readonly heard: (body: HeardBody) => Promise<FollowHeardResponse>;
  readonly undo: (eventId: number) => Promise<FollowResponse>;
  /** Puts an answer on the page. */
  readonly show: (follow: FollowDto) => void;
  /** Asks again, after a failure: someone may have heard from them meanwhile. */
  readonly again: () => void;
}

export function useLinkRequests(key: string): FollowRequests {
  const queryClient = useQueryClient();
  return {
    heard: (body) => unwrap(api.follow.heard.$post({ json: { key, ...body } })),
    undo: (eventId) => unwrap(api.follow.undo.$post({ json: { key, check_in_id: eventId } })),
    show: (follow) => queryClient.setQueryData<FollowDto>(linkKey(key), follow),
    again: () => void queryClient.invalidateQueries({ queryKey: linkKey(key) }),
  };
}

export function useFriendRequests(tripId: number, followerId: number): FollowRequests {
  const queryClient = useQueryClient();
  const param = { tripId: String(tripId), followerId: String(followerId) };
  const one = api.trips[':tripId'].following[':followerId'];
  return {
    heard: (json) => unwrap(one.heard.$post({ param, json })),
    undo: (eventId) => unwrap(one.heard[':eventId'].$delete({ param: { ...param, eventId: String(eventId) } })),
    show: (follow) =>
      queryClient.setQueryData<readonly FollowDto[]>(friendKey(tripId), (all) =>
        all?.map((f) => (f.id === follow.id ? follow : f)),
      ),
    again: () => void queryClient.invalidateQueries({ queryKey: friendKey(tripId) }),
  };
}

/** "I've heard from Sam" from home, with Undo; resolves to whether it went (it has said why not). */
export function useFollowerHeard(requests: FollowRequests, person: string): (heard: Heard) => Promise<boolean> {
  const tried = useRef<{ key: string; client_id: string } | null>(null);
  return useCallback(
    async (heard) => {
      const key = JSON.stringify(heard);
      if (tried.current?.key !== key) tried.current = { key, client_id: newClientId() };
      const failed = (error: unknown): void => {
        notifications.show({ color: 'red', message: tripErrorText(error) });
        requests.again();
      };
      try {
        const { follow, check_in } = await requests.heard({
          client_id: tried.current.client_id,
          how: heard.how,
          ...(heard.how === 'out' && heard.back_by !== null ? { back_by: heard.back_by } : {}),
        });
        tried.current = null;
        requests.show(follow);
        const name = firstName(person);
        showSaid(
          heard.how === 'home' ? `${name} is marked home safe.` : `Everyone on the trip sees that ${name} is OK.`,
          () => {
            requests
              .undo(check_in.id)
              .then((answer) => {
                requests.show(answer.follow);
              })
              .catch(failed);
          },
        );
        return true;
      } catch (error) {
        failed(error);
        return false;
      }
    },
    [requests, person],
  );
}

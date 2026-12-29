/**
 * The signed-in user's friends, requests and friend settings: queries and writes. Every write
 * shows a toast and refreshes `/api/me`, whose `notices` drive the dot on the avatar.
 */
import type { FriendMarksResponse, FriendSearchResponse, FriendsResponse, MyProfileResponse } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { samePageUser } from '../api/pageUser';
import { refreshMe, useMe } from '../auth/session';
import { friendsByHunt, mergeFriendsOnHunts, type FriendsOnHunt } from './friendMarks';

/** The signed-in user's invites to hunts, sent and received. */
export const HUNT_INVITES_KEY = ['hunt-invites'] as const;
export const FRIENDS_KEY = ['friends'] as const;
export const FRIEND_PROFILE_KEY = ['friend-profile'] as const;
/** `['friend-marks', season]`: friends' marks on one hunt year's hunts. */
export const FRIEND_MARKS_KEY = ['friend-marks'] as const;

export type { FriendCandidateDto, FriendLinkDto, FriendSearchResponse, FriendsResponse } from '@ga-hunts/api/rpc';
export type FriendProfile = MyProfileResponse;

/** Friends, incoming and outgoing requests (only while signed in). */
export function useFriends(): UseQueryResult<FriendsResponse> {
  const signedIn = Boolean(useMe().data?.user);
  return useQuery({
    queryKey: FRIENDS_KEY,
    queryFn: () => unwrap(api.me.friends.$get()),
    enabled: signedIn,
    staleTime: 30_000,
  });
}

/** Friends' marks on a hunt year's hunts (only while signed in, and once the hunt year is known). */
export function useFriendMarks(season: number | null): UseQueryResult<FriendMarksResponse> {
  const signedIn = Boolean(useMe().data?.user);
  return useQuery({
    queryKey: [...FRIEND_MARKS_KEY, season],
    queryFn: () => unwrap(api.me.friends.marks.$get({ query: { season: String(season) } })),
    enabled: signedIn && season !== null,
    staleTime: 60_000,
  });
}

const indexes = new WeakMap<FriendMarksResponse, ReadonlyMap<number, FriendsOnHunt>>();

/** Friends going and interested on one hunt; null when none (or signed out, or still loading). */
export function useFriendsOnHunt(hunt: {
  readonly id: number;
  readonly season_start_year: number;
}): FriendsOnHunt | null {
  return useFriendsOnHunts([hunt]);
}

/**
 * Friends on any of these hunts of one hunt year (a cluster card's): each friend once, Going if
 * going on any of them; null when none.
 */
export function useFriendsOnHunts(
  hunts: readonly { readonly id: number; readonly season_start_year: number }[],
): FriendsOnHunt | null {
  const { data } = useFriendMarks(hunts[0]?.season_start_year ?? null);
  if (!data || data.marks.length === 0) return null;
  let index = indexes.get(data);
  if (!index) {
    index = friendsByHunt(data);
    indexes.set(data, index);
  }
  const found = index;
  return mergeFriendsOnHunts(hunts.map((h) => found.get(h.id) ?? null));
}

/** The account's friend settings: phone, findable by name, sharing marks, emails. */
export function useFriendProfile(): UseQueryResult<FriendProfile> {
  return useQuery({ queryKey: FRIEND_PROFILE_KEY, queryFn: () => unwrap(api.me.profile.$get()) });
}

/**
 * Saves the settings that one card on Account holds. Only those the user changed there are sent: the card can have been
 * loaded a while ago, and a trip's sheet or another device may have switched one off since, which must stay off.
 * Resolves with an error message, or null when saved.
 */
export function useSaveFriendProfile(
  loaded: FriendProfile,
  said = 'Friend settings saved',
): (own: Partial<FriendProfile>) => Promise<string | null> {
  const queryClient = useQueryClient();
  return useCallback(
    async (own) => {
      const pick = (
        from: Partial<FriendProfile>,
        keep: (key: keyof FriendProfile) => boolean,
      ): Partial<FriendProfile> =>
        Object.fromEntries(Object.entries(from).filter(([key]) => keep(key as keyof FriendProfile)));
      const stillTheirs = samePageUser();
      try {
        const saved = await unwrap(api.me.profile.$put({ json: pick(own, (key) => own[key] !== loaded[key]) }));
        // Their name and phone number: never on the next user's page.
        if (!stillTheirs()) return null;
        // Only this card's: the other card's save may have been answered first, and this answer be older.
        queryClient.setQueryData<FriendProfile>(FRIEND_PROFILE_KEY, (now) => ({
          ...(now ?? saved),
          ...pick(saved, (key) => key in own),
        }));
        notifications.show({ color: 'green', message: said });
        return null;
      } catch (err) {
        return friendErrorText(err, 'Could not save your settings. Try again.');
      }
    },
    [queryClient, loaded, said],
  );
}

/** Searches people by email, phone or name (one request per search, never cached). */
export function useFriendSearch(): UseMutationResult<FriendSearchResponse, Error, string> {
  return useMutation({
    mutationFn: (query: string): Promise<FriendSearchResponse> =>
      unwrap(api.me.friends.search.$post({ json: { query } })),
  });
}

export interface FriendActions {
  readonly request: (userId: string) => Promise<boolean>;
  readonly accept: (userId: string) => Promise<boolean>;
  readonly decline: (userId: string) => Promise<boolean>;
  readonly cancel: (userId: string) => Promise<boolean>;
  readonly remove: (userId: string) => Promise<boolean>;
  readonly invite: (email: string, name: string) => Promise<boolean>;
}

/** Friend requests and invitations; each resolves true when it worked (a failure shows a toast). */
export function useFriendActions(): FriendActions {
  const queryClient = useQueryClient();

  const run = useCallback(
    async (call: () => Promise<FriendsResponse | null>, success: string | null, failure: string): Promise<boolean> => {
      const stillTheirs = samePageUser();
      try {
        const lists = await call();
        if (!stillTheirs()) return true;
        if (lists) queryClient.setQueryData(FRIENDS_KEY, lists);
        else await queryClient.invalidateQueries({ queryKey: FRIENDS_KEY });
        // A friendship that began or ended changes whose marks show (and ending one withdraws invites).
        await queryClient.invalidateQueries({ queryKey: FRIEND_MARKS_KEY });
        await queryClient.invalidateQueries({ queryKey: HUNT_INVITES_KEY });
        await refreshMe(queryClient);
        if (success) notifications.show({ color: 'green', message: success });
        return true;
      } catch (err) {
        notifications.show({ color: 'red', message: friendErrorText(err, failure) });
        return false;
      }
    },
    [queryClient],
  );

  const param = (userId: string): { param: { userId: string } } => ({ param: { userId } });
  return {
    request: (userId) =>
      run(
        async () => {
          const { outcome } = await unwrap(api.me.friends.requests.$post({ json: { user_id: userId } }));
          if (outcome === 'accepted') notifications.show({ color: 'green', message: 'You’re now friends' });
          return null;
        },
        null,
        'Could not send the friend request. Try again.',
      ),
    accept: (userId) =>
      run(
        () => unwrap(api.me.friends.requests[':userId'].accept.$post(param(userId))),
        'You’re now friends',
        'Could not accept the request. Try again.',
      ),
    decline: (userId) =>
      run(
        () => unwrap(api.me.friends.requests[':userId'].decline.$post(param(userId))),
        null,
        'Could not decline the request. Try again.',
      ),
    cancel: (userId) =>
      run(
        () => unwrap(api.me.friends.requests[':userId'].$delete(param(userId))),
        null,
        'Could not cancel the request. Try again.',
      ),
    remove: (userId) =>
      run(
        () => unwrap(api.me.friends[':userId'].$delete(param(userId))),
        'Removed from your friends',
        'Could not remove this friend. Try again.',
      ),
    invite: (email, name) =>
      run(
        async () => {
          await unwrap(api.me.friends.invite.$post({ json: { email, ...(name.trim() && { name: name.trim() }) } }));
          return null;
        },
        `Invitation sent to ${email}`,
        'Could not send the invitation. Try again.',
      ),
  };
}

/** Drops the friend data fetched for one user (sign-out, or another user signing in). */
export function dropFriendQueries(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: FRIENDS_KEY });
  queryClient.removeQueries({ queryKey: FRIEND_PROFILE_KEY });
  queryClient.removeQueries({ queryKey: FRIEND_MARKS_KEY });
  queryClient.removeQueries({ queryKey: HUNT_INVITES_KEY });
}

/** Our own plain messages (offline, limits, caps, a request that's gone); a fixed sentence otherwise. */
export function friendErrorText(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (['NETWORK', 'UNAUTHORIZED', 'CONFLICT', 'FORBIDDEN', 'RATE_LIMITED'].includes(err.code)) return err.message;
  if (err.code === 'NOT_FOUND') return 'That request or person is no longer there.';
  if (err.code === 'VALIDATION_FAILED' && err.message === 'That is your own email address') return err.message;
  return fallback;
}

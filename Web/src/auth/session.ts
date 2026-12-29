import { hasPermission, type Permissions } from '@ga-hunts/api/permissions';
import type { MeResponse, MeUser } from '@ga-hunts/api/rpc';
import {
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { ME_KEY, PHONE_USER_KEY } from '../api/pageUser';

export type { MeResponse, MeUser };

/**
 * Sign-in options plus the current user, from one request. Kept briefly: every auth action
 * (sign-in, sign-out, MFA changes) invalidates it with `refreshMe`. Asked again whenever the page is looked at again,
 * however fresh it is: someone else may have signed in meanwhile, in another tab too. Its answer also says whether the
 * public data changed (`api/dataVersion.ts`), so nothing else needs asking.
 */
export const meQuery = queryOptions({
  queryKey: ME_KEY,
  queryFn: () => unwrap(api.me.$get()),
  staleTime: 60_000,
  refetchOnWindowFocus: 'always',
});

export function useMe(): UseQueryResult<MeResponse> {
  return useQuery(meQuery);
}

/** `pageUserId`, for what is drawn: null while nobody is signed in. */
export function usePageUserId(): string | null {
  const me = useMe().data;
  const phone = useQuery<{ readonly id: string }>({
    queryKey: PHONE_USER_KEY,
    // Only ever put there (`trips/copies.ts`), never asked for.
    queryFn: skipToken,
    staleTime: Infinity,
  }).data;
  return me ? (me.user?.id ?? null) : (phone?.id ?? null);
}

/**
 * Changes what the page knows of one user, ahead of the site's answer or to put it back: only while that user is the one it
 * shows, and only what `change` names, so a late answer never brings the last user back.
 */
export function patchMe(
  queryClient: QueryClient,
  userId: string,
  change: Partial<MeUser> | ((user: MeUser) => Partial<MeUser>),
): void {
  queryClient.setQueryData(meQuery.queryKey, (me) =>
    me?.user?.id === userId
      ? { ...me, user: { ...me.user, ...(typeof change === 'function' ? change(me.user) : change) } }
      : me,
  );
}

/** Re-reads the session after anything that changes it. */
export async function refreshMe(queryClient: QueryClient): Promise<MeResponse> {
  await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
  return queryClient.query(meQuery);
}

export function useRefreshMe(): () => Promise<MeResponse> {
  const queryClient = useQueryClient();
  return () => refreshMe(queryClient);
}

/**
 * Whether the user's roles grant a permission. Only for showing or hiding controls: the server
 * checks every request.
 */
export function can(user: MeUser | null | undefined, permissions: Permissions): boolean {
  return user ? hasPermission(user.role, permissions) : false;
}

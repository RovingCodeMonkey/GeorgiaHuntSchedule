import { hasPermission, type Permissions } from '@ga-hunts/api/permissions';
import type { MeResponse, MeUser } from '@ga-hunts/api/rpc';
import { queryOptions, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { ME_KEY } from '../api/pageUser';

export type { MeResponse, MeUser };

/**
 * Sign-in options plus the current user, from one request. Kept briefly: every auth action
 * (sign-in, sign-out, MFA changes) invalidates it with `refreshMe`. Asked again when a page left open is looked at
 * again: its answer also says whether the public data changed (`api/dataVersion.ts`), so nothing else needs asking.
 */
export const meQuery = queryOptions({
  queryKey: ME_KEY,
  queryFn: () => unwrap(api.me.$get()),
  staleTime: 60_000,
  refetchOnWindowFocus: true,
});

export function useMe(): UseQueryResult<MeResponse> {
  return useQuery(meQuery);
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

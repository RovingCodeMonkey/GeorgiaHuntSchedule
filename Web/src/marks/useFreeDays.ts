/**
 * The signed-in user's free days (the calendar's Availability tab): the query, and changes that show
 * at once and are sent one after another. Personal: never persisted offline, dropped on sign-out.
 */
import { changeFreeDays } from '@ga-hunts/api/free-days';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, ApiError, errorText, unwrap } from '../api/client';
import { samePageUser } from '../api/pageUser';
import { useMe } from '../auth/session';
import type { FreeDaysChange } from '../calendar/free';
import { todayIso } from '../search/when';
import type { DayRange } from './days';

export const FREE_DAYS_KEY = ['free-days'] as const;

const NONE: readonly DayRange[] = [];

/** The user's saved free days (empty while signed out, loading or not `enabled`). */
export function useFreeDays(
  enabled = true,
): UseQueryResult<readonly DayRange[]> & { readonly days: readonly DayRange[] } {
  const signedIn = Boolean(useMe().data?.user);
  const query = useQuery({
    queryKey: FREE_DAYS_KEY,
    queryFn: async () => (await unwrap(api.me['free-days'].$get())).days,
    enabled: signedIn && enabled,
    staleTime: 60_000,
  });
  return Object.assign(query, { days: signedIn ? (query.data ?? NONE) : NONE });
}

/** Drops the user's free days (sign-out, another user). */
export function dropFreeDays(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: FREE_DAYS_KEY });
}

// Changes go to the server one after another, so a quick second tap can't arrive first.
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

/**
 * Saves a change to the free days, on screen at once (the API's own merge, so both sides agree). A
 * change the API would refuse (too far ahead, too many runs) says so and saves nothing; a failed save
 * puts the days back as the server has them and says so. Resolves to whether it saved.
 */
export function useChangeFreeDays(): (change: FreeDaysChange) => Promise<boolean> {
  const queryClient = useQueryClient();
  return useCallback(
    async (change) => {
      const patch = {
        ...(change.add?.length ? { add: [...change.add] } : {}),
        ...(change.remove?.length ? { remove: [...change.remove] } : {}),
      };
      if (!patch.add && !patch.remove) return true;
      const before = queryClient.getQueryData<readonly DayRange[]>(FREE_DAYS_KEY) ?? NONE;
      let next: DayRange[];
      try {
        next = changeFreeDays(before, patch, todayIso());
      } catch (err) {
        notifications.show({ color: 'red', message: err instanceof Error ? err.message : 'Could not save that.' });
        return false;
      }
      const stillTheirs = samePageUser();
      await queryClient.cancelQueries({ queryKey: FREE_DAYS_KEY });
      if (!stillTheirs()) return false;
      queryClient.setQueryData<readonly DayRange[]>(FREE_DAYS_KEY, next);
      waiting += 1;
      const sent = queue.then(() => {
        // It waited for the change before it: someone else can have signed in meanwhile, and it isn't theirs.
        if (!stillTheirs()) throw new ApiError('Someone else is signed in here now.', 401, 'UNAUTHORIZED', null);
        return unwrap(api.me['free-days'].$patch({ json: patch }));
      });
      queue = sent.catch(() => undefined);
      try {
        const saved = await sent;
        waiting -= 1;
        // Later changes are still on their way: their screen state stays until the last one answers.
        if (waiting === 0 && stillTheirs()) {
          queryClient.setQueryData<readonly DayRange[]>(FREE_DAYS_KEY, saved.days);
        }
        return true;
      } catch (err) {
        waiting -= 1;
        if (waiting === 0 && stillTheirs()) queryClient.setQueryData(FREE_DAYS_KEY, before);
        void queryClient.invalidateQueries({ queryKey: FREE_DAYS_KEY });
        notifications.show({
          color: 'red',
          message: errorText(err, 'Could not save your free days. Try again.', 'VALIDATION_FAILED'),
        });
        return false;
      }
    },
    [queryClient],
  );
}

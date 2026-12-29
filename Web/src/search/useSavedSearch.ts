import type { SavedSearch } from '@ga-hunts/api/rpc';
import { isOffSeason } from '@ga-hunts/api/season-phase';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { SEARCH_LINK } from '../app/addresses';
import { api, unwrap } from '../api/client';
import { meQuery, patchMe, useMe } from '../auth/session';
import { fromSaved, hasFilterParams, sameSearch, toSaved } from './saved';
import type { SearchState } from './schema';
import { useSeasonPhase } from './useSeasonPhase';
import { todayIso } from './when';

const route = getRouteApi('/hunt/$state/');

/** A user's ticks in a row save once. */
export const SAVE_DELAY_MS = 1000;

/**
 * Set by the user's own changes (`update`, `reset`, the quick filters), so the search page saves what
 * the user picked, and never a link they only opened or the page's own corrections (`replace`).
 */
let userChanged = false;
/** The saved search is restored once a visit: the title link later opens the default search. */
let restoreChecked = false;

/** Marks the next search the page shows as the user's own choice, to be saved. */
export function noteUserSearchChange(): void {
  userChanged = true;
}

/** For tests: a fresh visit. */
export function resetSavedSearchVisit(): void {
  userChanged = false;
  restoreChecked = false;
}

/**
 * The search page's half of "Remember my last search": restores the account's saved search on a bare
 * `/hunt/georgia` (once a visit, once `/api/me` answers, never blocking the first paint), and saves the user's
 * changes a moment after they make them. Signed out, or with remembering off, it does nothing.
 */
export function useRememberedSearch(search: SearchState): void {
  const queryClient = useQueryClient();
  const navigate = route.useNavigate();
  const me = useMe().data;
  const user = me?.user ?? null;
  const phase = useSeasonPhase();
  const pending = useRef<Pending | null>(null);
  const timer = useRef<number | undefined>(undefined);

  // Restore.
  useEffect(() => {
    if (restoreChecked) return;
    if (userChanged || hasFilterParams(search)) {
      restoreChecked = true;
      return;
    }
    if (search.notice !== undefined) return; // `useEmailConfirmed` takes it out of the address first
    if (me === undefined) return; // still asking: the default search shows meanwhile
    const saved = me.user?.remember_search ? me.user.saved_search : null;
    if (saved && phase === null) return; // what "Open now" becomes depends on it
    restoreChecked = true;
    if (saved)
      void navigate({ ...SEARCH_LINK, search: fromSaved(saved, todayIso(), isOffSeason(phase)), replace: true });
  }, [me, search, navigate, phase]);

  // Save.
  const userId = user?.remember_search === true ? user.id : null;
  useEffect(() => {
    if (!userChanged) return;
    userChanged = false;
    restoreChecked = true;
    if (userId === null) return;
    pending.current = { userId, search: toSaved(search) };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      flush(queryClient, pending);
    }, SAVE_DELAY_MS);
  }, [search, userId, queryClient]);

  // Leaving the page or the tab: save what is waiting now (keepalive outlives the page).
  useEffect(() => {
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer.current);
        flush(queryClient, pending);
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.clearTimeout(timer.current);
      flush(queryClient, pending);
    };
  }, [queryClient]);
}

/** A search waiting to be saved, and whose it is: someone else can sign in while it waits. */
interface Pending {
  readonly userId: string;
  readonly search: SavedSearch;
}

function flush(queryClient: QueryClient, pending: { current: Pending | null }): void {
  const waiting = pending.current;
  pending.current = null;
  if (!waiting) return;
  const { userId, search } = waiting;
  const user = queryClient.getQueryData(meQuery.queryKey)?.user;
  if (user?.id !== userId || !user.remember_search || sameSearch(user.saved_search, search)) return;
  patchMe(queryClient, userId, { saved_search: search });
  // Remembering is a convenience: a failure is not worth a message for every filter tick.
  unwrap(
    api.me.searches[':page'].$put({ param: { page: 'search' }, json: { search } }, { init: { keepalive: true } }),
  ).catch(() => undefined);
}

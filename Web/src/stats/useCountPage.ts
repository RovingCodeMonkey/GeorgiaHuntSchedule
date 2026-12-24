import { useEffect } from 'react';
import { useAllFilterOptions } from '../api/queries';
import { countPage, setCounter } from './count';

/** Tells the counter's address to `count.ts`. For a page that counts something but isn't counted itself. */
export function useStatsUrl(): void {
  // undefined while loading, and in options an earlier release stored for offline use: counts wait.
  const statsUrl = useAllFilterOptions().data?.statsUrl;
  useEffect(() => {
    if (statsUrl !== undefined) setCounter(statsUrl);
  }, [statsUrl]);
}

/**
 * Counts one opening of a public page. Only a page that calls this is counted, so account, friends, trips, sign-in and
 * staff pages can't be. `path` is built from our own data (`@ga-hunts/api/addresses`), never read from the address bar;
 * null while the page doesn't know it.
 */
export function useCountPage(path: string | null): void {
  useStatsUrl();
  useEffect(() => {
    if (path !== null) countPage(path);
  }, [path]);
}

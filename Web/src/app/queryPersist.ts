/** Which answers are public, and how long they are kept. The saved copy itself is in `savedCopy.tsx`. */
import type { Query, QueryKey } from '@tanstack/react-query';
import { hasAnonScope, hasMarkedBody, hasRecommendedBody, hasSignedInScope } from '../marks/useMarks';

const DAY = 24 * 60 * 60 * 1000;
/** Filters, outlines and other reference data stay on the device this long after they were last on screen. */
export const PERSIST_MAX_AGE = 90 * DAY;
/** Searches: there are many, and most start from a day that has passed. */
export const SEARCH_MAX_AGE = 7 * DAY;

const SEARCHES: ReadonlySet<unknown> = new Set(['hunts', 'locations', 'names']);
const REFERENCE = [
  'filters',
  'season-overview',
  'season-page',
  'season-areas',
  'public-land',
  'hunt-booklet',
  'harvest-stats',
  'zone-map',
  'rut',
  'county-notices',
  'county-harvest',
] as const;

export const isSearchKey = (key: QueryKey): boolean => SEARCHES.has(key[0]);

/** An answer worked out from the public data, whoever asked: out of date when that data changes. */
export function isPublicQuery({ queryKey }: { readonly queryKey: QueryKey }): boolean {
  return isSearchKey(queryKey) || (REFERENCE as readonly unknown[]).includes(queryKey[0]);
}

/** Query keys of reference data, the same for everyone. */
export const REFERENCE_QUERY_KEYS: readonly QueryKey[] = REFERENCE.map((key) => [key]);

/** Query keys of signed-out searches. */
export const ANON_SEARCH_QUERY_KEYS: readonly QueryKey[] = [
  ['hunts', 'anon'],
  ['hunts', 'areas', 'anon'],
  ['locations', 'anon'],
  ['names', 'anon'],
  ['hunts', 'quick-filters', 'anon'],
  ['hunts', 'calendar', 'anon'],
  ['hunts', 'calendar-month', 'anon'],
  ['hunts', 'calendar-months', 'anon'],
];

/** Keys whose body carries the user's own data whatever the scope: Availability's free days, as `ranges`. */
const PERSONAL_HUNT_QUERIES: ReadonlySet<string> = new Set(['calendar-ranges']);

/**
 * Only non-personal public queries in a successful state are persisted to IndexedDB:
 * auth/account/marks/friends/invites/admin/free-days queries, Availability's counts and signed-in or
 * marked searches are excluded, while anonymous `recommended` searches are persisted for offline field mode.
 */
export function shouldDehydratePublicQuery(query: Query): boolean {
  if (query.state.status !== 'success' || !isPublicQuery(query)) return false;
  const [prefix, kind] = query.queryKey;
  if (prefix === 'hunts' && typeof kind === 'string' && PERSONAL_HUNT_QUERIES.has(kind)) return false;
  if (hasSignedInScope(query) || hasMarkedBody(query)) return false;
  if (hasRecommendedBody(query) && !hasAnonScope(query)) return false;
  return true;
}

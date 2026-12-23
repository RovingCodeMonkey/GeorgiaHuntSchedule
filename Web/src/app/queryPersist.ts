import type { Query } from '@tanstack/react-query';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { hasAnonScope, hasMarkedBody, hasRecommendedBody, hasSignedInScope } from '../marks/useMarks';

/** Public cached data remains valid offline for 7 days. */
export const PERSIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export const PERSIST_BUSTER = import.meta.env.VITE_BUILD_ID ?? 'ga-hunts-v1';
const STORAGE_KEY = 'ga-hunts-query-cache';

const PUBLIC_QUERY_PREFIXES: ReadonlySet<string> = new Set([
  'filters',
  'hunts',
  'locations',
  'names',
  'public-land',
  'hunt-booklet',
  'harvest-stats',
  'zone-map',
  'rut',
  'county-notices',
  'county-harvest',
]);

/** Query key prefixes that qualify for the 7-day offline `gcTime` default. */
export const PUBLIC_GC_QUERY_KEYS: readonly (readonly string[])[] = [
  ['filters'],
  ['public-land'],
  ['hunt-booklet'],
  ['harvest-stats'],
  ['zone-map'],
  ['rut'],
  ['county-notices'],
  ['county-harvest'],
  ['hunts', 'anon'],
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
  if (query.state.status !== 'success') return false;
  const prefix = query.queryKey[0];
  if (typeof prefix !== 'string' || !PUBLIC_QUERY_PREFIXES.has(prefix)) return false;
  const kind = query.queryKey[1];
  if (prefix === 'hunts' && typeof kind === 'string' && PERSONAL_HUNT_QUERIES.has(kind)) return false;
  if (hasSignedInScope(query) || hasMarkedBody(query)) return false;
  if (hasRecommendedBody(query) && !hasAnonScope(query)) return false;
  return true;
}

/** IndexedDB persister for public query cache; tolerates private-browsing/quota failures silently. */
export function createIdbPersister(): Persister {
  return {
    persistClient: async (client: PersistedClient) => {
      try {
        await set(STORAGE_KEY, client);
      } catch {
        /* ignore storage failures offline or in private windows */
      }
    },
    restoreClient: async () => {
      try {
        return await get<PersistedClient>(STORAGE_KEY);
      } catch {
        return undefined;
      }
    },
    removeClient: async () => {
      try {
        await del(STORAGE_KEY);
      } catch {
        /* ignore */
      }
    },
  };
}

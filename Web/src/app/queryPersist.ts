import type { Query } from '@tanstack/react-query';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { hasMarkedBody, hasRecommendedBody } from '../marks/useMarks';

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

/**
 * Only non-personal public queries in a successful state are persisted to IndexedDB:
 * auth/account/marks/friends/invites/admin queries and viewer-personalized searches are excluded.
 */
export function shouldDehydratePublicQuery(query: Query): boolean {
  if (query.state.status !== 'success') return false;
  const prefix = query.queryKey[0];
  if (typeof prefix !== 'string' || !PUBLIC_QUERY_PREFIXES.has(prefix)) return false;
  if (hasMarkedBody(query) || hasRecommendedBody(query)) return false;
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

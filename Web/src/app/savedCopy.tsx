/**
 * The copy of public answers in the browser's own database (IndexedDB), which makes the site work without a connection
 * and a return visit show its results at once. Loaded beside the first page's own code (`main.tsx`), so it isn't part
 * of the first download.
 */
import type { QueryClient } from '@tanstack/react-query';
import {
  PersistQueryClientProvider,
  persistQueryClientSave,
  type PersistedClient,
  type Persister,
  type PersistQueryClientProviderProps,
} from '@tanstack/react-query-persist-client';
import { createStore, delMany, getMany, promisifyRequest } from 'idb-keyval';
import type { ComponentType, PropsWithChildren } from 'react';
import { checkedVersion, startFromVersion } from '../api/dataVersion';
import { isSearchKey, PERSIST_MAX_AGE, SEARCH_MAX_AGE, shouldDehydratePublicQuery } from './queryPersist';

export const PERSIST_BUSTER = import.meta.env.VITE_BUILD_ID ?? 'ga-hunts-v1';
/** The searches used most recently; the rest are not saved. */
export const MAX_SAVED_SEARCHES = 50;
/** Several changes at once become one save. */
const SAVE_DELAY_MS = 1000;

/** Our records in the browser's database. Anything else kept there is not this file's to touch. */
export const COPY_KEY = 'ga-hunts-query-cache';
export const OUTLINES_KEY = 'ga-hunts-outlines';
/** The query hash of `useLandOutlines`: 2.5 MB of JSON, so it has a record of its own. */
export const OUTLINES_HASH = JSON.stringify(['public-land', 'outlines']);

/** `idb-keyval`'s own database, where earlier releases kept the copy. */
const records = createStore('keyval-store', 'keyval');

/**
 * Writes all the entries or none. The commit is explicit because the browser drops a write still open when its page
 * closes, and the last save often starts just then.
 */
function putAll(entries: readonly (readonly [string, unknown])[]): Promise<void> {
  return records('readwrite', (store) => {
    for (const [key, value] of entries) store.put(value, key);
    store.transaction.commit();
    return promisifyRequest(store.transaction);
  });
}

type SavedQuery = PersistedClient['clientState']['queries'][number];

/** The map outlines, written only when they change. */
interface SavedOutlines {
  readonly stamp: number;
  readonly data: unknown;
}

/** Everything else: public answers without the outlines' data. */
export interface SavedCopy extends PersistedClient {
  /** The data version the answers belong to (`checkedVersion`). */
  readonly version: string | null;
  /** When each answer was last on screen, by query hash. */
  readonly used: Readonly<Record<string, number>>;
  /** The stamp of the outlines this copy was saved with. Another tab may have saved others since. */
  readonly outlines: number | null;
}

/** How the saved copy is read and written: the options of TanStack Query's own provider. */
export function savedCopyOptions(client: QueryClient): PersistQueryClientProviderProps['persistOptions'] {
  const options = {
    persister: createIdbPersister(client, () => void persistQueryClientSave({ ...options, queryClient: client })),
    maxAge: PERSIST_MAX_AGE,
    buster: PERSIST_BUSTER,
    dehydrateOptions: {
      shouldDehydrateQuery: shouldDehydratePublicQuery,
      // A form sent without a connection waits as a mutation: a trip, or a friend's email address.
      shouldDehydrateMutation: () => false,
    },
  };
  return options;
}

/** The query provider that restores the saved copy before the first question, and keeps it up to date. */
export function savedAnswersProvider(client: QueryClient): ComponentType<PropsWithChildren> {
  const persistOptions = savedCopyOptions(client);
  return function SavedAnswers({ children }) {
    return (
      <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
        {children}
      </PersistQueryClientProvider>
    );
  };
}

/**
 * Reads and writes IndexedDB; tolerates private browsing and a full disk silently. `handOver` gives `persistClient` the
 * answers as they are now.
 */
function createIdbPersister(queryClient: QueryClient, handOver: () => void): Persister {
  const cache = queryClient.getQueryCache();
  /** When answers were last on screen. Personal ones too, so only the saved answers' times are ever written. */
  const used = new Map<string, number>();
  cache.subscribe(({ type, query }) => {
    if (type === 'observerAdded' || type === 'observerRemoved') used.set(query.queryHash, Date.now());
  });
  const lastUsed = ({ queryHash, state }: SavedQuery): number =>
    cache.get(queryHash)?.isActive() ? Date.now() : (used.get(queryHash) ?? state.dataUpdatedAt);

  let outlines: SavedOutlines | null = null;
  let waiting: { readonly client: PersistedClient; readonly version: string | null } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    const next = waiting;
    waiting = null;
    if (!next) return;
    try {
      outlines = await write(next.client, next.version, lastUsed, outlines);
    } catch {
      /* ignore storage failures offline or in private windows */
    }
  };
  /** Until the saved copy has been read, writing would replace it with next to nothing. */
  let isRead = false;
  // A phone may never come back to a page it put away. Written even when no answer changed: opening a search that is
  // already here changes only when it was last used.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    if (isRead) handOver();
    void save();
  });

  return {
    persistClient: (client) => {
      waiting = { client, version: checkedVersion() };
      timer ??= setTimeout(() => void save(), SAVE_DELAY_MS);
    },
    restoreClient: async () => {
      try {
        const [copy, shapes] = await getMany<unknown>([COPY_KEY, OUTLINES_KEY], records);
        // Another build's: the caller removes it.
        if (!isOurs(copy)) return copy as PersistedClient | undefined;
        startFromVersion(copy.version);
        outlines = (shapes as SavedOutlines | undefined) ?? null;
        const queries = copy.clientState.queries.flatMap((query) => restored(query, copy, outlines));
        for (const { queryHash } of queries) used.set(queryHash, copy.used[queryHash] ?? 0);
        return { ...copy, clientState: { ...copy.clientState, queries } };
      } catch {
        return undefined;
      } finally {
        isRead = true;
      }
    },
    removeClient: async () => {
      try {
        await delMany([COPY_KEY, OUTLINES_KEY], records);
      } catch {
        /* ignore */
      }
    },
  };
}

const isOurs = (copy: unknown): copy is SavedCopy =>
  typeof copy === 'object' && copy !== null && 'buster' in copy && copy.buster === PERSIST_BUSTER;

/** A saved answer as it goes back into the page, or nothing when nobody has looked at it for too long. */
function restored(query: SavedQuery, copy: SavedCopy, outlines: SavedOutlines | null): SavedQuery[] {
  const age = Date.now() - (copy.used[query.queryHash] ?? 0);
  if (age > (isSearchKey(query.queryKey) ? SEARCH_MAX_AGE : PERSIST_MAX_AGE)) return [];
  if (query.queryHash !== OUTLINES_HASH) return [query];
  if (!outlines) return [];
  const isInvalidated = query.state.isInvalidated || outlines.stamp !== copy.outlines;
  return [{ ...query, state: { ...query.state, data: outlines.data, isInvalidated } }];
}

/**
 * Saves the answers, with the outlines only when they are not `saved` already: writing them froze a phone's page for
 * 0.2 to 0.3 s each time. Returns the outlines now saved; rejects when the browser refuses.
 */
async function write(
  client: PersistedClient,
  version: string | null,
  lastUsed: (query: SavedQuery) => number,
  saved: SavedOutlines | null,
): Promise<SavedOutlines | null> {
  const all = client.clientState.queries.map((query) => ({ query, at: lastUsed(query) }));
  const searches = all
    .filter(({ query }) => isSearchKey(query.queryKey))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_SAVED_SEARCHES);
  const kept = [...all.filter(({ query }) => !isSearchKey(query.queryKey)), ...searches];

  const shapes = kept.find(({ query }) => query.queryHash === OUTLINES_HASH)?.query.state.data;
  const outlines = shapes === undefined || shapes === saved?.data ? saved : { stamp: Date.now(), data: shapes };
  const copy: SavedCopy = {
    ...client,
    version,
    used: Object.fromEntries(kept.map(({ query, at }) => [query.queryHash, at])),
    outlines: outlines?.stamp ?? null,
    clientState: {
      ...client.clientState,
      queries: kept.map(({ query }) =>
        query.queryHash === OUTLINES_HASH ? { ...query, state: { ...query.state, data: undefined } } : query,
      ),
    },
  };
  // Both in one write, so a copy never names outlines that aren't there.
  await putAll(
    outlines === saved
      ? [[COPY_KEY, copy]]
      : [
          [OUTLINES_KEY, outlines],
          [COPY_KEY, copy],
        ],
  );
  return outlines;
}

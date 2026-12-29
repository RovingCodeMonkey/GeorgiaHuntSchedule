import { onlineManager, QueryCache, QueryClient, type Query } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { servePage } from '../api/pageUser';
import { ANON_SEARCH_QUERY_KEYS, isPublicQuery, REFERENCE_QUERY_KEYS, SEARCH_MAX_AGE } from './queryPersist';

/**
 * Public answers (reference data and signed-out searches) never go stale by themselves: the page asks for them again
 * when the server says the data has another version (`api/dataVersion.ts`). Everything else is fresh for ten minutes.
 * `keepPublic` holds on to public answers for as long as the page is open, for the saved copy.
 */
export function createQueryClient(
  options: { retry?: number | false; gcTime?: number; keepPublic?: boolean } = {},
): QueryClient {
  // TanStack Query's onlineManager defaults to online=true until an 'offline' event fires;
  // sync cold offline launches (e.g. installed PWA opened without signal) from navigator.onLine.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    onlineManager.setOnline(false);
  }
  const client = new QueryClient({
    queryCache: new QueryCache({ onError: keepAnswer }),
    defaultOptions: {
      queries: {
        staleTime: 10 * 60_000,
        gcTime: options.gcTime ?? 30 * 60_000,
        retry: options.retry ?? 1,
        refetchOnWindowFocus: false,
      },
    },
  });
  // Not PERSIST_MAX_AGE: a timer can't wait 90 days, and one set to more than 24 goes off at once.
  const keep = (gcTime: number): { gcTime?: number } => (options.keepPublic ? { gcTime } : {});
  for (const queryKey of REFERENCE_QUERY_KEYS) {
    client.setQueryDefaults(queryKey, { staleTime: Infinity, ...keep(Infinity) });
  }
  for (const queryKey of ANON_SEARCH_QUERY_KEYS) {
    client.setQueryDefaults(queryKey, { staleTime: Infinity, ...keep(SEARCH_MAX_AGE) });
  }
  servePage(client);
  return client;
}

/**
 * When asking again fails because the server can't be reached, the answer already here stays, on screen and in the saved
 * copy: someone who loses signal just after an update still has the old dates. It counts as out of date, so it is asked
 * for again when next opened. A refusal (a land that is gone) replaces the answer as usual.
 */
function keepAnswer(error: unknown, query: Query<unknown, unknown>): void {
  if (query.state.data === undefined || !(error instanceof ApiError)) return;
  const unanswered = error.status === 0 || error.status === 429 || error.status >= 500;
  // `me` too: it is asked again each time the page is looked at, and an error would replace a half-filled form.
  if (unanswered && (isPublicQuery(query) || query.queryKey[0] === 'me')) {
    query.setState({ status: 'success', error: null });
  }
}

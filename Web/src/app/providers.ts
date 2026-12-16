import { onlineManager, QueryClient } from '@tanstack/react-query';
import { PUBLIC_GC_QUERY_KEYS } from './queryPersist';

/** Season data only changes when a booklet is imported, so cached results stay fresh for a while. */
export function createQueryClient(
  options: { retry?: number | false; gcTime?: number; publicGcTime?: number } = {},
): QueryClient {
  // TanStack Query's onlineManager defaults to online=true until an 'offline' event fires;
  // sync cold offline launches (e.g. installed PWA opened without signal) from navigator.onLine.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    onlineManager.setOnline(false);
  }
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10 * 60_000,
        gcTime: options.gcTime ?? 30 * 60_000,
        retry: options.retry ?? 1,
        refetchOnWindowFocus: false,
      },
    },
  });
  if (options.publicGcTime !== undefined) {
    for (const queryKey of PUBLIC_GC_QUERY_KEYS) {
      client.setQueryDefaults(queryKey, { gcTime: options.publicGcTime });
    }
  }
  return client;
}

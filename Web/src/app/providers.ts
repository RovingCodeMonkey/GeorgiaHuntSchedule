import { QueryClient } from '@tanstack/react-query';

/** Season data only changes when a booklet is imported, so cached results stay fresh for a while. */
export function createQueryClient(options: { retry?: number | false; gcTime?: number } = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10 * 60_000,
        gcTime: options.gcTime ?? 30 * 60_000,
        retry: options.retry ?? 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

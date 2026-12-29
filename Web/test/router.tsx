import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  type AnyRouter,
} from '@tanstack/react-router';
import { createContext, useContext, useState, type JSX, type ReactNode } from 'react';
import type { MeResponse } from '../src/auth/session';
import { INVITE_CONFIG } from './msw/auth';

const Slot = createContext<ReactNode>(null);

function Children(): JSX.Element {
  return <>{useContext(Slot)}</>;
}

/**
 * Renders a component that contains router links (`AnchorLink`, `ButtonLink`) inside a minimal
 * in-memory router, Mantine and a query client. The router mounts after its first load: query
 * with `findBy…`. Rerendering with new children keeps the same router.
 *
 * `/api/me` is answered from the cache: signed out unless `me` is given, so no request is made.
 * Pass `queryClient` to share one (and its handlers' data) with the test.
 */
export function InRouter({
  children,
  me = { config: INVITE_CONFIG, user: null },
  queryClient,
  url = '/',
}: {
  readonly children: ReactNode;
  /** The address the page finds, for one that reads its query. */
  readonly url?: string;
  readonly me?: MeResponse;
  readonly queryClient?: QueryClient;
}): JSX.Element {
  const [router] = useState<AnyRouter>(() =>
    createRouter({
      routeTree: createRootRoute({ component: Children }),
      history: createMemoryHistory({ initialEntries: [url] }),
    }),
  );
  const [client] = useState(() => {
    const created = queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
    created.setQueryData(['me'], me);
    return created;
  });
  return (
    <QueryClientProvider client={client}>
      <MantineProvider>
        <Slot.Provider value={children}>
          <RouterProvider router={router} />
        </Slot.Provider>
      </MantineProvider>
    </QueryClientProvider>
  );
}

import { MantineProvider } from '@mantine/core';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  type AnyRouter,
} from '@tanstack/react-router';
import { createContext, useContext, useState, type JSX, type ReactNode } from 'react';

const Slot = createContext<ReactNode>(null);

function Children(): JSX.Element {
  return <>{useContext(Slot)}</>;
}

/**
 * Renders a component that contains router links (`AnchorLink`, `ButtonLink`) inside a minimal
 * in-memory router and Mantine. The router mounts after its first load: query with `findBy…`.
 * Rerendering with new children keeps the same router.
 */
export function InRouter({ children }: { readonly children: ReactNode }): JSX.Element {
  const [router] = useState<AnyRouter>(() =>
    createRouter({
      routeTree: createRootRoute({ component: Children }),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    }),
  );
  return (
    <MantineProvider>
      <Slot.Provider value={children}>
        <RouterProvider router={router} />
      </Slot.Provider>
    </MantineProvider>
  );
}

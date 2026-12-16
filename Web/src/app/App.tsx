import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider, type Persister } from '@tanstack/react-query-persist-client';
import { RouterProvider } from '@tanstack/react-router';
import { useMemo, type JSX } from 'react';
import { useThemeColorMeta } from '../hooks/useThemeColorMeta';
import { useUiStore } from '../state/ui';
import { PERSIST_BUSTER, PERSIST_MAX_AGE, shouldDehydratePublicQuery } from './queryPersist';
import type { createAppRouter } from './router';
import { buildTheme, cssVariablesResolver } from './themes';

export interface AppProps {
  readonly router: ReturnType<typeof createAppRouter>;
  readonly queryClient: QueryClient;
  readonly persister?: Persister | undefined;
}

/**
 * Colour scheme (light / dark / system) is Mantine's: saved in localStorage under
 * `mantine-color-scheme-value`, and applied before first paint by the script in index.html.
 * The accent colour comes from the UI store; the warm page and panel colours come from `cssVariablesResolver`.
 */
export function App({ router, queryClient, persister }: AppProps): JSX.Element {
  const accent = useUiStore((s) => s.accent);
  const theme = useMemo(() => buildTheme(accent), [accent]);
  const content = <RouterProvider router={router} context={{ queryClient }} />;
  return (
    <MantineProvider theme={theme} defaultColorScheme="auto" cssVariablesResolver={cssVariablesResolver}>
      <ThemeColorMeta />
      <Notifications position="top-center" />
      {persister ? (
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister,
            maxAge: PERSIST_MAX_AGE,
            buster: PERSIST_BUSTER,
            dehydrateOptions: { shouldDehydrateQuery: shouldDehydratePublicQuery },
            hydrateOptions: { defaultOptions: { queries: { gcTime: PERSIST_MAX_AGE } } },
          }}
        >
          {content}
        </PersistQueryClientProvider>
      ) : (
        <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>
      )}
    </MantineProvider>
  );
}

/** Keeps the browser's address-bar colour in step with the theme (needs MantineProvider). */
function ThemeColorMeta(): null {
  useThemeColorMeta();
  return null;
}

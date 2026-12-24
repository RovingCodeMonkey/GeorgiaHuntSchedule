import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { focusManager, QueryClientProvider, type Query, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useMemo, type ComponentType, type JSX, type PropsWithChildren } from 'react';
import { onOutdated } from '../api/dataVersion';
import { useThemeColorMeta } from '../hooks/useThemeColorMeta';
import { useUiStore } from '../state/ui';
import { isPublicQuery } from './queryPersist';
import type { createAppRouter } from './router';
import { buildTheme, cssVariablesResolver } from './themes';

export interface AppProps {
  readonly router: ReturnType<typeof createAppRouter>;
  readonly queryClient: QueryClient;
  /** The provider for `queryClient` that keeps a saved copy (`savedCopy.tsx`); absent = nothing is saved. */
  readonly SavedAnswers?: ComponentType<PropsWithChildren> | undefined;
}

/**
 * Colour scheme (light / dark / system) is Mantine's: saved in localStorage under
 * `mantine-color-scheme-value`, and applied before first paint by the script in index.html.
 * The accent colour comes from the UI store; the warm page and panel colours come from `cssVariablesResolver`.
 */
export function App({ router, queryClient, SavedAnswers }: AppProps): JSX.Element {
  const accent = useUiStore((s) => s.accent);
  const theme = useMemo(() => buildTheme(accent), [accent]);
  useEffect(() => {
    // An answer already on its way is waited for: if it turns out to be an older one, the next round asks again.
    const waitForRunning = { cancelRefetch: false };
    // The public data changed: what is on screen is asked for again now, and the rest when next opened.
    const stopListening = onOutdated(
      () => void queryClient.invalidateQueries({ predicate: isPublicQuery }, waitForRunning),
    );
    // What could not be fetched then kept its old answer (`keepAnswer`): try once more when the page is looked at.
    const stopWatching = focusManager.subscribe((focused) => {
      if (!focused) return;
      const missed = (query: Query): boolean => query.state.isInvalidated && isPublicQuery(query);
      void queryClient.refetchQueries({ type: 'active', predicate: missed }, waitForRunning);
    });
    return () => {
      stopListening();
      stopWatching();
    };
  }, [queryClient]);
  const content = <RouterProvider router={router} context={{ queryClient }} />;
  return (
    <MantineProvider
      theme={theme}
      defaultColorScheme="auto"
      cssVariablesResolver={cssVariablesResolver}
      // Mantine hides a dropdown until its field is measured, and jsdom measures nothing. Vite fills in the mode at build time.
      env={import.meta.env.MODE === 'test' ? 'test' : 'default'}
    >
      <ThemeColorMeta />
      <Notifications position="top-center" />
      {SavedAnswers ? (
        <SavedAnswers>{content}</SavedAnswers>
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

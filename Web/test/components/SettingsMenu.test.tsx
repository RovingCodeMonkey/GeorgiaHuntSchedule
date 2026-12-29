import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
  type AnyRouter,
} from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTheme } from '../../src/app/themes';
import { SettingsMenu, type ShareKind } from '../../src/components/layout/SettingsMenu';
import { useUiStore } from '../../src/state/ui';
import { INVITE_CONFIG } from '../msw/auth';

/** Mirrors App: the accent from the store drives the Mantine theme. */
function Harness({ share }: { readonly share?: ShareKind }) {
  const accent = useUiStore((s) => s.accent);
  const theme = useMemo(() => buildTheme(accent), [accent]);
  const [client] = useState(() => {
    const signedOut = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    signedOut.setQueryData(['me'], { config: INVITE_CONFIG, user: null });
    return signedOut;
  });
  const [router] = useState<AnyRouter>(() =>
    createRouter({
      routeTree: createRootRoute({ component: () => <SettingsMenu share={share} /> }),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    }),
  );
  return (
    <QueryClientProvider client={client}>
      <MantineProvider theme={theme} defaultColorScheme="auto">
        <RouterProvider router={router} />
      </MantineProvider>
    </QueryClientProvider>
  );
}

/** Opens the menu. jsdom has no layout, so Mantine keeps the dropdown display:none: query with hidden. */
async function openMenu() {
  const user = userEvent.setup();
  render(<Harness />);
  const target = await screen.findByRole('button', { name: 'Share and settings' });
  await user.click(target);
  expect(target).toHaveAttribute('aria-expanded', 'true');
  const menu = within(await screen.findByRole('menu', { hidden: true }));
  return { user, menu };
}

const hidden = { hidden: true } as const;

describe('SettingsMenu', () => {
  afterEach(() => {
    useUiStore.setState({ accent: 'forest' });
    document.documentElement.removeAttribute('data-mantine-color-scheme');
  });

  it('asks for the filter options, which name the assistants’ address, only once it opens', async () => {
    const asked = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => undefined));
    const filters = () =>
      asked.mock.calls.filter(([input]) => (input instanceof Request ? input.url : String(input)).includes('/filters'));
    try {
      render(<Harness />);
      const target = await screen.findByRole('button', { name: 'Share and settings' });
      expect(filters()).toHaveLength(0);
      await userEvent.setup().click(target);
      await waitFor(() => {
        expect(filters()).toHaveLength(1);
      });
    } finally {
      asked.mockRestore();
    }
  });

  it('switches to dark mode and remembers it', async () => {
    const { user, menu } = await openMenu();
    await user.click(menu.getByText('Dark'));
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'dark');
    expect(localStorage.getItem('mantine-color-scheme-value')).toBe('dark');
  });

  it('can go back to following the system', async () => {
    localStorage.setItem('mantine-color-scheme-value', 'dark');
    const { user, menu } = await openMenu();
    await user.click(menu.getByText('System'));
    expect(localStorage.getItem('mantine-color-scheme-value')).toBe('auto');
    // The test environment's system preference is light.
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'light');
  });

  it('changes the accent colour and marks the chosen swatch', async () => {
    const { user, menu } = await openMenu();
    expect(menu.getByRole('button', { name: 'Forest', ...hidden })).toHaveAttribute('aria-pressed', 'true');
    await user.click(menu.getByRole('button', { name: 'Blaze orange', ...hidden }));
    expect(useUiStore.getState().accent).toBe('blaze');
    expect(menu.getByRole('button', { name: 'Blaze orange', ...hidden })).toHaveAttribute('aria-pressed', 'true');
    expect(menu.getByRole('button', { name: 'Forest', ...hidden })).toHaveAttribute('aria-pressed', 'false');
  });

  it('copies a link to the current search', async () => {
    // userEvent.setup() installs a clipboard stub we can read back.
    const { user, menu } = await openMenu();
    await act(async () => {
      await user.click(menu.getByRole('menuitem', { name: 'Share this search', ...hidden }));
    });
    expect(await navigator.clipboard.readText()).toBe(window.location.href);
  });

  it('leads to the seasons by animal', async () => {
    const { menu } = await openMenu();
    expect(menu.getByRole('menuitem', { name: 'Seasons', ...hidden })).toHaveAttribute('href', '/hunt/georgia/seasons');
  });

  it('shares "this page" away from the search, and nothing on account pages', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness share="page" />);
    await user.click(await screen.findByRole('button', { name: 'Share and settings' }));
    const page = within(await screen.findByRole('menu', { hidden: true }));
    expect(page.getByRole('menuitem', { name: 'Share this page', ...hidden })).toBeInTheDocument();
    unmount();

    render(<Harness share={false} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const account = within(await screen.findByRole('menu', { hidden: true }));
    expect(account.queryByRole('menuitem', { name: /^Share/, ...hidden })).not.toBeInTheDocument();
    expect(account.getByRole('radiogroup', { name: 'Colour scheme', ...hidden })).toBeInTheDocument();
  });
});

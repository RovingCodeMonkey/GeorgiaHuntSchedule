import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminWrites } from '../../src/admin/api';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminHunt, adminReadHandlers, LAND, managedUser } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { adminLandChange } from '../msw/landChanges';

// jsdom has no WebGL.
vi.mock('../../src/pages/admin/lands/LandShapesMap', () => ({ default: () => <div>Shapes map</div> }));

const server = setupServer(meHandler({ config: INVITE_CONFIG, user: meUser() }), ...adminReadHandlers());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  vi.restoreAllMocks();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const NEXT = { config: INVITE_CONFIG, user: meUser({ id: 'next', name: 'Next Staff' }) };

const click = async (name: string): Promise<void> => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const confirm = async (open: string, yes: string): Promise<void> => {
  await click(open);
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: yes }));
};

const CASES = [
  {
    what: 'adding a hunt',
    write: 'createHunt',
    answer: adminHunt(),
    url: '/admin/hunts/new',
    goesTo: '/admin/hunts/7',
    message: 'Hunt added',
    start: async () => {
      await userEvent.type(await screen.findByRole('combobox', { name: /^Location name/ }), 'Allatoona WMA');
      await userEvent.type(screen.getByRole('combobox', { name: /^Animal/ }), 'Deer');
      await userEvent.type(screen.getByRole('combobox', { name: /^Weapon/ }), 'Archery');
      await userEvent.type(screen.getByRole('combobox', { name: 'Specifications' }), 'State Season{Enter}');
      await click('Add hunt');
    },
  },
  {
    what: 'deleting a hunt',
    write: 'deleteHunt',
    answer: null,
    url: '/admin/hunts/7',
    goesTo: '/admin/hunts',
    message: 'Hunt deleted',
    start: () => confirm('Delete', 'Delete hunt'),
  },
  {
    what: 'saving a hunt',
    write: 'updateHunt',
    answer: adminHunt(),
    url: '/admin/hunts/7',
    goesTo: null,
    message: 'Hunt saved',
    start: () => click('Save changes'),
  },
  {
    what: 'adding a land',
    write: 'createLand',
    answer: LAND,
    url: '/admin/public-lands/new',
    goesTo: '/admin/public-lands/3',
    message: 'Public land added',
    start: async () => {
      await userEvent.type(await screen.findByRole('textbox', { name: /^Name/ }), 'Allatoona WMA');
      await click('Add public land');
    },
  },
  {
    what: 'deleting a land',
    write: 'deleteLand',
    answer: null,
    url: '/admin/public-lands/3',
    goesTo: '/admin/public-lands',
    message: 'Public land deleted',
    start: () => confirm('Delete', 'Delete land'),
  },
  {
    what: 'saving a land',
    write: 'updateLand',
    answer: LAND,
    url: '/admin/public-lands/3',
    goesTo: null,
    message: 'Public land saved',
    start: () => click('Save changes'),
  },
  {
    what: 'keeping a land’s flag',
    write: 'reviewLandChange',
    answer: adminLandChange(),
    url: '/admin/public-lands/changes',
    goesTo: null,
    message: 'Flag kept',
    start: () => click("Keep Allatoona WMA's flag"),
  },
  {
    what: 'renaming a lookup',
    write: 'renameLookup',
    answer: null,
    url: '/admin/lookups',
    goesTo: null,
    message: 'Renamed to "Wild Hog"',
    start: async () => {
      await click('Actions for Hog');
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename', hidden: true }));
      const dialog = await screen.findByRole('dialog');
      const name = within(dialog).getByRole('textbox', { name: 'New name' });
      await userEvent.clear(name);
      await userEvent.type(name, 'Wild Hog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    },
  },
  {
    what: 'disabling an account',
    write: 'disableUser',
    answer: null,
    url: '/admin/users',
    goesTo: null,
    message: 'Disabled New Person',
    start: async () => {
      await click('Actions for New Person');
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Disable…', hidden: true }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Disable' }));
    },
  },
] as const;

const TIMES = ['with the answer', 'while the page refreshes'] as const;

/** Starts the save; its answer comes when someone else has signed in here, or (`null`) nobody has. */
async function save(c: (typeof CASES)[number], signsIn: (typeof TIMES)[number] | null) {
  server.use(
    http.get('*/api/me/marks', () => HttpResponse.json({ marks: [] })),
    http.get('*/api/admin/hunts', () => HttpResponse.json({ total: 0, limit: 50, offset: 0, hunts: [] })),
    http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt())),
    http.get('*/api/admin/public-lands/3', () => HttpResponse.json(LAND)),
    http.get('*/api/admin/public-lands/3/geometries', () =>
      HttpResponse.json({ type: 'FeatureCollection', features: [] }),
    ),
    http.get('*/api/admin/public-lands/3/feral-hogs', () =>
      HttpResponse.json({ version: 1, sections: [], evidence: [] }),
    ),
    http.get('*/api/admin/land-changes', () =>
      HttpResponse.json({ changes: [adminLandChange()], latestSeason: 2026, unreviewed: 1 }),
    ),
    http.get('*/api/admin/users', () =>
      HttpResponse.json({
        users: [managedUser({ id: 'u2', email: 'new@example.org', name: 'New Person' })],
        total: 1,
        limit: 1000,
      }),
    ),
  );
  const router = createAppRouter(c.url);
  const queryClient = createQueryClient({ retry: false });
  const signIn = (): void => {
    server.use(meHandler(NEXT));
    queryClient.setQueryData(['me'], NEXT);
  };
  const sent = vi.spyOn(adminWrites, c.write).mockImplementation(async () => {
    await Promise.resolve();
    if (signsIn === 'with the answer') signIn();
    if (signsIn === 'while the page refreshes') {
      // The admin menu's count, which every save reads again.
      server.use(
        http.get('*/api/admin/data/sources', async () => {
          await delay(30);
          signIn();
          return HttpResponse.json([]);
        }),
      );
    }
    return c.answer as never;
  });
  render(<App router={router} queryClient={queryClient} />);
  await c.start();
  await waitFor(() => {
    expect(sent).toHaveBeenCalledOnce();
  });
  return { router, queryClient };
}

describe('a save whose answer comes once someone else has signed in here', () => {
  describe.each(TIMES)('%s', (signsIn) => {
    // A flag's message shows before the page refreshes, so then it is still its own user's.
    const cases = CASES.filter((c) => signsIn === 'with the answer' || c.write !== 'reviewLandChange');
    it.each(cases)('says nothing and stays off their page: $what', async (c) => {
      const { router, queryClient } = await save(c, signsIn);
      await waitFor(() => {
        expect(queryClient.getQueryData(['me'])).toMatchObject({ user: { id: 'next' } });
      });
      await act(() => new Promise((done) => setTimeout(done, 150)));
      expect(router.state.location.pathname).toBe(c.url);
      expect(screen.queryByText(c.message)).not.toBeInTheDocument();
    });
  });

  it.each(CASES)('is shown to the one who made it: $what', async (c) => {
    const { router } = await save(c, null);
    expect(await screen.findByText(c.message)).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(c.goesTo ?? c.url);
    });
  });
});

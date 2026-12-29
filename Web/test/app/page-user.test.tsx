/**
 * Sam's page is left open and Dale signs in, in another tab: what is tapped there is refused and says so, what was typed and
 * open goes, and an answer to Sam that comes late never lands on Dale's page. Trips have their own: `trip-page-user.test.tsx`.
 */
import type { MeResponse, MeUser } from '@ga-hunts/api/rpc';
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { notifications } from '@mantine/notifications';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_USER_KEY } from '../../src/api/pageUser';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { authClient } from '../../src/auth/client';
import { usePageUserId } from '../../src/auth/session';
import { FRIEND_PROFILE_KEY, FRIENDS_KEY, HUNT_INVITES_KEY } from '../../src/friends/useFriends';
import { useFriendActions, useSaveFriendProfile } from '../../src/friends/useFriends';
import { useInviteActions } from '../../src/friends/useInvites';
import { FREE_DAYS_KEY, useChangeFreeDays } from '../../src/marks/useFreeDays';
import { MARKS_KEY, useSetMark, useSetShowMarks } from '../../src/marks/useMarks';
import { setPushOn } from '../../src/notify/pushOn';
import { NOTIFICATIONS_KEY } from '../../src/notify/usePush';
import { HomeShortcutSection } from '../../src/pages/account/HomeShortcutSection';
import { NotificationsSection } from '../../src/pages/account/NotificationsSection';
import { SearchSettingsSection } from '../../src/pages/account/SearchSettingsSection';
import { accountHandlers, huntInvite, huntMark, INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { DALE, SAM } from '../msw/trips';
import { InRouter } from '../router';

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const PUSH = { key: 'key', on: false };
const user = (who: typeof SAM, over: Partial<MeUser> = {}): MeUser =>
  meUser({
    id: who.id,
    name: who.name,
    email: `${who.id}@example.org`,
    role: 'user',
    staff: false,
    push: PUSH,
    ...over,
  });
const me = (who: typeof SAM | null): MeResponse => ({ config: INVITE_CONFIG, user: who && user(who) });

const SAID = 'Someone else is signed in here now. Sign in again to go on.';
const refusal = () => HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: SAID } }, { status: 401 });

describe('every request to the site', () => {
  it('goes through the client that names the page’s user, or says here why not', () => {
    const src = resolve(import.meta.dirname, '../../src');
    const bare = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => /(?<![\w.])(?:globalThis\.|window\.)?fetch\(/.test(readFileSync(join(src, file), 'utf8')))
      .map((file) => file.replaceAll('\\', '/'))
      .sort();
    expect(bare).toEqual([
      // The client itself.
      'api/client.ts',
      // By a key of its own; pages and files, not answers.
      'sw/notices.ts',
      'sw/sw.ts',
      // What waited on the phone names whom it was kept for.
      'trips/photoUploads.ts',
      'trips/sendWaiting.ts',
    ]);
  });

  describe('of the account pages', () => {
    let named: (string | null)[] = [];
    beforeEach(() => {
      named = [];
    });
    const answering = (answer: () => Response) => {
      server.use(
        http.post('*/api/auth/*', ({ request }) => {
          named.push(request.headers.get(PAGE_USER_HEADER));
          return answer();
        }),
      );
    };

    it('names the user, and nobody while signed out', async () => {
      answering(() => HttpResponse.json({}));
      const queryClient = createQueryClient();
      queryClient.setQueryData(['me'], me(SAM));
      await authClient.changePassword({ currentPassword: 'a', newPassword: 'b' });
      queryClient.setQueryData(['me'], me(null));
      await authClient.requestPasswordReset({ email: 'sam@example.org' });
      expect(named).toEqual([SAM.id, null]);
    });

    it('asks who is signed in once one was refused, not after a wrong password', async () => {
      const asked = vi.fn();
      server.use(
        http.get('*/api/me', () => {
          asked();
          return HttpResponse.json(me(DALE));
        }),
      );
      answering(refusal);
      const queryClient = createQueryClient({ retry: false });
      queryClient.setQueryData(['me'], me(null));
      const { unmount } = renderHook(usePageUserId, { wrapper: withClient(queryClient) });
      await authClient.signIn.email({ email: 'sam@example.org', password: 'x' });
      expect(asked).not.toHaveBeenCalled();

      act(() => {
        queryClient.setQueryData(['me'], me(SAM));
      });
      await authClient.updateUser({ name: 'Sam' });
      await waitFor(() => {
        expect(queryClient.getQueryData<MeResponse>(['me'])?.user?.id).toBe(DALE.id);
      });
      unmount();
    });
  });
});

const withClient = (queryClient: QueryClient) =>
  function Wrapper({ children }: { readonly children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };

describe('an answer to Sam that comes once the page is Dale’s', () => {
  const PROFILE = {
    phone: null,
    findable_by_name: false,
    share_marks: true,
    email_notices: true,
    allow_nearby_asks: false,
    receive_nearby_asks: false,
  };
  const HUNT = { ...huntMark(), id: 1 };
  const NO_FRIENDS = { friends: [], incoming: [], outgoing: [] };

  interface Case {
    readonly name: string;
    /** What Dale has by then. It has to stay. */
    readonly key: readonly unknown[];
    readonly dales: unknown;
    /** What the site answers Sam. */
    readonly route: readonly ['post' | 'put' | 'patch', string];
    readonly sams: object;
    /** What Sam taps. */
    readonly use: () => () => Promise<unknown>;
  }
  const CASES: readonly Case[] = [
    {
      name: 'a mark',
      key: MARKS_KEY,
      dales: [huntMark({ hunt_id: 9 })],
      route: ['put', '*/api/me/marks/:huntId'],
      sams: huntMark(),
      use: () => {
        const set = useSetMark();
        return () => set(HUNT, 'going');
      },
    },
    {
      name: 'the "My marks" choice',
      key: ['me'],
      dales: me(DALE),
      route: ['put', '*/api/me/settings'],
      sams: { show_marks: ['going'] },
      use: () => {
        const set = useSetShowMarks();
        return () => set(['going']);
      },
    },
    {
      name: 'free days',
      key: FREE_DAYS_KEY,
      dales: [{ from: '2099-01-01', to: '2099-01-02' }],
      route: ['patch', '*/api/me/free-days'],
      sams: { days: [{ from: '2026-12-30', to: '2026-12-30' }] },
      use: () => {
        const change = useChangeFreeDays();
        const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
        return () => change({ add: [{ from: day, to: day }] });
      },
    },
    {
      name: 'the friend settings, with a phone number',
      key: FRIEND_PROFILE_KEY,
      dales: PROFILE,
      route: ['put', '*/api/me/profile'],
      sams: { ...PROFILE, phone: '+17705550100' },
      use: () => {
        const save = useSaveFriendProfile(PROFILE);
        return () => save({ phone: '+17705550100' });
      },
    },
    {
      name: 'a friend accepted',
      key: FRIENDS_KEY,
      dales: NO_FRIENDS,
      route: ['post', '*/api/me/friends/requests/:userId/accept'],
      sams: { ...NO_FRIENDS, friends: [{ user: SAM, since: '2026-12-01T10:00:00.000Z' }] },
      use: () => {
        const actions = useFriendActions();
        return () => actions.accept('u9');
      },
    },
    {
      name: 'a hunt invite sent',
      key: HUNT_INVITES_KEY,
      dales: { incoming: [], outgoing: [] },
      route: ['post', '*/api/me/invites'],
      sams: { incoming: [], outgoing: [huntInvite()] },
      use: () => {
        const actions = useInviteActions();
        return () => actions.send({ huntId: 1, userIds: ['u9'], days: null, note: '' });
      },
    },
  ];

  /** Dale signs in while the request is out. */
  const daleIsIn = (queryClient: QueryClient, key: readonly unknown[], dales: unknown): void => {
    queryClient.setQueryData(['me'], me(DALE));
    queryClient.setQueryData(key, dales);
  };

  describe.each(CASES)('$name', ({ key, dales, route: [method, url], sams, use }) => {
    it.each([
      ['saved', () => HttpResponse.json(sams)],
      ['refused', refusal],
      ['failed', () => HttpResponse.error()],
    ])('%s: Dale’s stays as it is', async (_how, answer) => {
      const queryClient = createQueryClient({ retry: false });
      queryClient.setQueryData(['me'], me(SAM));
      const named: (string | null)[] = [];
      server.use(
        meHandler(me(DALE)),
        http[method](url, ({ request }) => {
          named.push(request.headers.get(PAGE_USER_HEADER));
          daleIsIn(queryClient, key, dales);
          return answer();
        }),
      );
      const { result } = renderHook(use, { wrapper: withClient(queryClient) });
      await act(async () => {
        await result.current();
      });
      expect(named).toEqual([SAM.id]);
      expect(queryClient.getQueryData(key)).toEqual(dales);
      expect(queryClient.getQueryData<MeResponse>(['me'])?.user?.id).toBe(DALE.id);
    });
  });

  it('puts back only what Sam changed, while the page is still Sam’s', async () => {
    const queryClient = createQueryClient({ retry: false });
    queryClient.setQueryData(['me'], me(SAM));
    server.use(
      http.put('*/api/me/settings', () => {
        // Something else about Sam got newer meanwhile.
        queryClient.setQueryData(['me'], {
          config: INVITE_CONFIG,
          user: user(SAM, { trip_now: null, name: 'Samuel' }),
        });
        return HttpResponse.error();
      }),
    );
    const { result } = renderHook(useSetShowMarks, { wrapper: withClient(queryClient) });
    await act(async () => {
      await result.current(['going']);
    });
    expect(queryClient.getQueryData<MeResponse>(['me'])?.user).toMatchObject({
      name: 'Samuel',
      show_marks: user(SAM).show_marks,
    });
  });

  it('sends a free day that waited for the one before it to nobody else', async () => {
    const queryClient = createQueryClient({ retry: false });
    queryClient.setQueryData(['me'], me(SAM));
    let sent = 0;
    server.use(
      http.patch('*/api/me/free-days', () => {
        sent += 1;
        daleIsIn(queryClient, FREE_DAYS_KEY, []);
        return HttpResponse.json({ days: [] });
      }),
    );
    const { result } = renderHook(useChangeFreeDays, { wrapper: withClient(queryClient) });
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    let done: boolean[] = [];
    await act(async () => {
      done = await Promise.all([3, 9].map((n) => result.current({ add: [{ from: day(n), to: day(n) }] })));
    });
    expect(done).toEqual([true, false]);
    expect(sent).toBe(1);
    expect(queryClient.getQueryData(FREE_DAYS_KEY)).toEqual([]);
  });

  it('says of notifications only Sam’s that they are on', () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(['me'], me(DALE));
    setPushOn(queryClient, SAM.id, true);
    expect(queryClient.getQueryData(['me'])).toEqual(me(DALE));
    setPushOn(queryClient, DALE.id, true);
    expect(queryClient.getQueryData<MeResponse>(['me'])?.user?.push?.on).toBe(true);
  });

  describe('on the account page', () => {
    const NOTES = { on_since: null, check_ins: true };
    const SECTIONS = [
      {
        name: 'a new home safe key',
        section: <HomeShortcutSection />,
        key: ['account', 'home-shortcut'],
        dales: { shortcut: null },
        route: ['post', '*/api/me/home-shortcut'],
        sams: { shortcut: { created_at: '2026-12-29T10:00:00.000Z', last_used_at: null }, token: 'gahome_sams' },
        tap: () => screen.findByRole('button', { name: 'Set it up' }),
      },
      {
        name: 'which notifications',
        section: <NotificationsSection />,
        key: NOTIFICATIONS_KEY,
        dales: NOTES,
        route: ['put', '*/api/me/notifications/choices'],
        sams: { ...NOTES, check_ins: false },
        tap: async () => {
          const box = await screen.findByRole('switch', { name: /^Check-ins/ });
          await waitFor(() => {
            expect(box).toBeEnabled();
          });
          return box;
        },
      },
      {
        name: 'remembering the last search',
        section: <SearchSettingsSection user={user(SAM)} />,
        key: ['me'],
        dales: me(DALE),
        route: ['put', '*/api/me/settings'],
        sams: { remember_search: false },
        tap: () => screen.findByRole('switch', { name: /Remember my last search/ }),
      },
    ] as const;

    describe.each(SECTIONS)('$name', ({ section, key, dales, route: [method, url], sams, tap }) => {
      it.each([
        ['saved', () => HttpResponse.json(sams)],
        ['refused', refusal],
      ])('%s: Dale’s stays as it is', async (_how, answer) => {
        const queryClient = createQueryClient({ retry: false });
        let answered = false;
        server.use(
          meHandler(me(DALE)),
          http.get('*/api/me/home-shortcut', () => HttpResponse.json({ shortcut: null })),
          http.get('*/api/me/notifications', () => HttpResponse.json(NOTES)),
          http[method](url, () => {
            daleIsIn(queryClient, key, dales);
            answered = true;
            return answer();
          }),
        );
        render(
          <InRouter queryClient={queryClient} me={me(SAM)}>
            {section}
          </InRouter>,
        );
        await userEvent.click(await tap());
        await waitFor(() => {
          expect(answered).toBe(true);
        });
        // The answer is in by the time this one is.
        await act(() => fetch('http://localhost:3000/api/me'));
        await act(() => new Promise((done) => setTimeout(done, 50)));
        expect(queryClient.getQueryData(key)).toEqual(dales);
        expect(queryClient.getQueryData<MeResponse>(['me'])?.user?.id).toBe(DALE.id);
      });
    });
  });
});

describe('the account page, with someone else signed in here since', () => {
  let refused: string[] = [];
  /** The site, with `who` signed in: it refuses what names someone else, whichever of its two halves is asked. */
  const signIn = (who: typeof SAM): void => {
    server.use(
      http.all(/[/]api[/](?!me$)/, ({ request }) => {
        const named = request.headers.get(PAGE_USER_HEADER);
        if (named === null || named === who.id) return undefined;
        refused.push(`${request.method} ${new URL(request.url).pathname}`);
        return refusal();
      }),
      meHandler(me(who)),
      ...accountHandlers(user(who)),
      http.get('*/api/me/notifications', () => HttpResponse.json({ on_since: null, check_ins: true })),
      http.get('*/api/me/assistants', () => HttpResponse.json({ enabled: false, assistants: [] })),
      http.post('*/api/me/home-shortcut', () =>
        HttpResponse.json(
          { shortcut: { created_at: '2026-12-29T10:00:00.000Z', last_used_at: null }, token: `gahome_${who.id}` },
          { status: 201 },
        ),
      ),
    );
  };
  const open = async (): Promise<QueryClient> => {
    signIn(SAM);
    const queryClient = createQueryClient({ retry: false });
    render(<App router={createAppRouter('/account')} queryClient={queryClient} />);
    await screen.findByRole('button', { name: 'Set it up' });
    return queryClient;
  };
  const section = (name: string): HTMLElement => screen.getByRole('region', { name });

  beforeEach(() => {
    refused = [];
  });

  it('changes nothing of theirs, and becomes theirs: their name, none of what Sam typed', async () => {
    await open();
    const taps = userEvent.setup();
    await taps.type(within(section('Password')).getByLabelText(/^Current password/), 'sams old secret');
    const name = within(section('Profile')).getByRole('textbox', { name: /^Name/ });
    await taps.clear(name);
    await taps.type(name, 'Samuel');
    signIn(DALE);
    await taps.click(within(section('Profile')).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(within(section('Profile')).getByRole('textbox', { name: /^Name/ })).toHaveValue(DALE.name);
    });
    expect(refused).toContain('POST /api/auth/update-user');
    expect(within(section('Password')).getByLabelText(/^Current password/)).toHaveValue('');
  });

  it('takes Sam’s new home safe key off the screen', async () => {
    const queryClient = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Set it up' }));
    expect(await screen.findByText(`Bearer gahome_${SAM.id}`)).toBeInTheDocument();
    signIn(DALE);
    act(() => {
      queryClient.setQueryData(['me'], me(DALE));
    });
    await waitFor(() => {
      expect(screen.queryByText(`Bearer gahome_${SAM.id}`)).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: 'Set it up' })).toBeInTheDocument();
  });

  it('asks who is signed in whenever it is looked at again, however lately it did', async () => {
    const queryClient = await open();
    signIn(DALE);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });
    await waitFor(() => {
      expect(queryClient.getQueryData<MeResponse>(['me'])?.user?.id).toBe(DALE.id);
    });
  });
});

describe('whose page is drawn', () => {
  it('is the same once the site confirms whose copies on the phone it opened from, so the page doesn’t start anew', async () => {
    const queryClient = createQueryClient({ retry: false });
    queryClient.setQueryData(PHONE_USER_KEY, { id: SAM.id, name: SAM.name });
    // No signal at first.
    server.use(http.get('*/api/me', () => HttpResponse.error()));
    const seen: (string | null)[] = [];
    renderHook(
      () => {
        seen.push(usePageUserId());
      },
      { wrapper: withClient(queryClient) },
    );
    /** The page draws again a moment after what it knows changed. */
    const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));
    await settled();
    queryClient.setQueryData(['me'], me(SAM));
    await settled();
    queryClient.removeQueries({ queryKey: PHONE_USER_KEY, exact: true });
    await settled();
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen)).toEqual(new Set([SAM.id]));
    queryClient.setQueryData(['me'], me(DALE));
    await settled();
    expect(seen.at(-1)).toBe(DALE.id);
  });
});

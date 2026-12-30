/** Turning notifications on and off: from a trip's page, on the account page, and what keeps them on after that. */
import type { MeUser, TripDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useNotNow } from '../../src/notify/notNow';
import { useUiStore } from '../../src/state/ui';
import {
  accountHandlers,
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, followed, person, SAM, samTrip, tripHandlers } from '../msw/trips';
import { KEY, noNotifications, pushHandlers, withNotifications, type PushSite } from './browser';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

const sam = (over: Partial<MeUser> = {}): MeUser =>
  meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name, push: { key: KEY, on: false }, ...over });

const withDale = (over: Partial<TripDto> = {}): TripDto => {
  const base = samTrip();
  return { ...base, people: [base.me, person(DALE)], ...over };
};

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
});
beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-27T19:00:00Z'));
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  useNotNow.setState({ trips: [] });
  noNotifications();
  vi.restoreAllMocks();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

function open(
  url: string,
  {
    user = sam(),
    trip = withDale(),
    site: over,
    queryClient = createQueryClient({ retry: false }),
  }: {
    user?: MeUser;
    trip?: TripDto;
    site?: Partial<Pick<PushSite, 'onSince' | 'checkIns'>>;
    queryClient?: QueryClient;
  } = {},
): PushSite {
  const { site, handlers } = pushHandlers(() => user, over);
  server.use(
    ...handlers,
    ...accountHandlers(user),
    ...tripHandlers(() => trip, []),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    http.get('*/api/me/assistants', () => HttpResponse.json({ enabled: false, assistants: [] })),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return site;
}

const card = (): Promise<HTMLElement> => screen.findByRole('region', { name: /^Hear about it on this/ });
const noCard = async (): Promise<void> => {
  await screen.findByRole('heading', { name: 'Seminole and Silver Lake', level: 2 });
  expect(screen.queryByRole('region', { name: /^Hear about it on this/ })).not.toBeInTheDocument();
};

describe('on a trip', () => {
  it('asks the browser only after a tap, and gives the site this phone’s address', async () => {
    const browser = withNotifications();
    const site = open('/trips/5');
    const region = await card();
    expect(region).toHaveTextContent('When someone on this trip checks in or is overdue.');
    expect(browser.asked).toBe(0);
    await userEvent.click(within(region).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Notifications are on for this computer.')).toBeInTheDocument();
    expect(site.sent).toEqual([
      {
        route: 'PUT device',
        body: { endpoint: 'https://push.example/1', keys: { p256dh: 'p256dh-key', auth: 'auth-key' } },
      },
    ]);
    expect(useUiStore.getState().pushFor).toBe(SAM.id);
    await noCard();
  });

  it('says how to change it when the browser blocks them, and asks no more', async () => {
    withNotifications({ answers: 'denied' });
    const site = open('/trips/5');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('This browser blocks them')).toBeInTheDocument();
    expect(site.sent).toEqual([]);
    await noCard();
  });

  it('stays, and says so, when the site couldn’t be told', async () => {
    withNotifications();
    open('/trips/5');
    server.use(
      http.put('*/api/me/notifications/device', () =>
        HttpResponse.json({ error: { code: 'INTERNAL', message: 'Something broke' } }, { status: 500 }),
      ),
    );
    await userEvent.click(within(await card()).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Couldn’t turn on notifications')).toBeInTheDocument();
    expect(await card()).toBeInTheDocument();
    expect(useUiStore.getState().pushFor).toBeNull();
  });

  it('“Not now” holds for that trip', async () => {
    withNotifications();
    open('/trips/5');
    await userEvent.click(within(await card()).getByRole('button', { name: 'Not now' }));
    await noCard();
    expect(useNotNow.getState().trips).toEqual([5]);
  });

  it.each<[string, () => void, Parameters<typeof open>[1]]>([
    ['a site that sends none', () => withNotifications(), { user: sam({ push: null }) }],
    ['a browser that can’t', () => undefined, {}],
    ['one that blocks them', () => withNotifications({ permission: 'denied' }), {}],
    ['a phone where they are on', () => withNotifications(), { site: { onSince: '2026-12-22T17:00:00.000Z' } }],
    ['a trip that ended', () => withNotifications(), { trip: withDale({ ended_at: '2026-12-27T18:00:00.000Z' }) }],
    [
      'someone alone on a trip that is far off',
      () => {
        withNotifications();
        vi.setSystemTime(new Date('2026-12-10T19:00:00Z'));
      },
      { trip: samTrip() },
    ],
  ])('doesn’t ask on %s', async (_, prepare, options) => {
    prepare();
    open('/trips/5', options);
    await noCard();
  });

  it('shows how to add the site to the Home Screen on an iPhone', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1',
    );
    open('/trips/5');
    const region = await card();
    expect(region).toHaveAccessibleName('Hear about it on this phone');
    await userEvent.click(within(region).getByRole('button', { name: 'Turn on' }));
    const sheet = await screen.findByRole('dialog', { name: 'One more step on an iPhone' });
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Got it' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('asks someone who follows from home too', async () => {
    withNotifications();
    open('/trips/5');
    server.use(
      http.get('*/api/trips/:id', () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'No' } }, { status: 404 }),
      ),
      http.get('*/api/trips/:id/following', () => HttpResponse.json({ following: [followed()] })),
    );
    expect(await card()).toHaveTextContent('When Sam checks in or is overdue.');
  });
});

describe('on the account page', () => {
  const section = async (): Promise<HTMLElement> => {
    const heading = await screen.findByRole('heading', { name: 'Notifications' });
    const found = heading.closest('section') ?? heading.parentElement?.parentElement;
    if (!found) throw new Error('No section');
    return found;
  };

  it('turns them on, sends a test, saves the choice, and turns them off', async () => {
    const browser = withNotifications();
    const site = open('/account');
    const s = within(await section());
    await userEvent.click(await s.findByRole('button', { name: 'Turn on' }));
    expect(await s.findByText(/on since Dec 22/)).toBeInTheDocument();
    await userEvent.click(s.getByRole('button', { name: 'Send a test' }));
    expect(await screen.findByText(/^Sent\./)).toBeInTheDocument();
    await userEvent.click(s.getByRole('switch', { name: /^Check-ins/ }));
    await waitFor(() => {
      expect(s.getByRole('switch', { name: /^Check-ins/ })).not.toBeChecked();
    });
    // No switch that nobody can turn.
    expect(s.getByText('Someone overdue')).toBeInTheDocument();
    expect(s.getByText('Always on')).toBeInTheDocument();
    expect(s.queryByRole('switch', { name: /^Someone overdue/ })).not.toBeInTheDocument();
    await userEvent.click(s.getByRole('button', { name: 'Turn off' }));
    expect(await s.findByRole('button', { name: 'Turn on' })).toBeInTheDocument();
    expect(site.sent.map((c) => c.route)).toEqual(['PUT device', 'POST test', 'PUT choices', 'DELETE device']);
    expect(browser.subscription).toBeNull();
    expect(useUiStore.getState().pushFor).toBeNull();
  });

  it('puts the choice back when it couldn’t be saved', async () => {
    withNotifications();
    open('/account');
    server.use(http.put('*/api/me/notifications/choices', () => HttpResponse.error()));
    const box = await within(await section()).findByRole('switch', { name: /^Check-ins/ });
    await waitFor(() => {
      expect(box).toBeEnabled();
    });
    await userEvent.click(box);
    expect(await screen.findByText(/^Could not reach the server/)).toBeInTheDocument();
    expect(box).toBeChecked();
  });

  it('says what stands in the way', async () => {
    withNotifications({ permission: 'denied' });
    open('/account');
    const found = await section();
    expect(found).toHaveTextContent('Blocked. Allow notifications from this site');
    expect(within(found).queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
  });

  it('has nothing on a site that sends none', async () => {
    withNotifications();
    open('/account', { user: sam({ push: null }) });
    await screen.findByRole('heading', { name: 'Profile' });
    expect(screen.queryByRole('heading', { name: 'Notifications' })).not.toBeInTheDocument();
  });
});

describe('when someone else signs in here meanwhile', () => {
  const dale = sam({ id: DALE.id, name: DALE.name });
  /** Sam's account page, which can become Dale's. */
  const openSams = async (): Promise<{ readonly site: PushSite; readonly daleIsIn: () => void }> => {
    const queryClient = createQueryClient({ retry: false });
    const site = open('/account', { queryClient });
    await screen.findByRole('region', { name: 'Notifications' });
    // Or an answer that still names Sam would come after Dale's.
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    return {
      site,
      daleIsIn: () => {
        server.use(meHandler({ config: INVITE_CONFIG, user: dale }));
        queryClient.setQueryData(['me'], { config: INVITE_CONFIG, user: dale });
      },
    };
  };
  const turnOn = async (): Promise<void> => {
    const region = await screen.findByRole('region', { name: 'Notifications' });
    await userEvent.click(await within(region).findByRole('button', { name: 'Turn on' }));
  };

  it('never gives the site this computer for Dale, when Sam’s question stood open until then', async () => {
    const browser = withNotifications();
    const { site, daleIsIn } = await openSams();
    browser.meanwhile = daleIsIn;
    await turnOn();
    expect(await screen.findByText('Someone else is signed in here now.')).toBeInTheDocument();
    expect(browser.asked).toBe(1);
    expect(site.sent).toEqual([]);
    expect(useUiStore.getState().pushFor).toBeNull();
    expect(screen.queryByText(/^Notifications are on/)).not.toBeInTheDocument();
  });

  it('leaves Dale’s on, when the answer to Sam comes after Dale turned them on', async () => {
    withNotifications();
    const { daleIsIn } = await openSams();
    /** Whose they were said to be, each time that changed. */
    const named: (string | null)[] = [];
    const stop = useUiStore.subscribe((now, before) => {
      if (now.pushFor !== before.pushFor) named.push(now.pushFor);
    });
    server.use(
      http.put('*/api/me/notifications/device', () => {
        daleIsIn();
        useUiStore.setState({ pushFor: DALE.id });
        return HttpResponse.json({ on_since: '2026-12-27T19:00:00.000Z', check_ins: true });
      }),
    );
    await turnOn();
    // Said once the answer is in. The page would note whose they are a moment later.
    expect(await screen.findByText('Notifications are on for this computer.')).toBeInTheDocument();
    await act(() => new Promise((done) => setTimeout(done, 100)));
    stop();
    expect(named).toEqual([DALE.id]);
  });
});

describe('staying on', () => {
  const OLD_KEY = KEY.replace(/^.{4}/, 'BAAA');
  const routes = (site: PushSite): string[] => site.sent.map((c) => c.route);

  it('registers again after a new sign-in, without asking', async () => {
    const browser = withNotifications({ permission: 'granted' });
    browser.subscribe(KEY);
    useUiStore.setState({ pushFor: SAM.id });
    const site = open('/account');
    await waitFor(() => {
      expect(routes(site)).toEqual(['PUT device']);
    });
    expect(browser.asked).toBe(0);
    expect(browser.subscription?.endpoint).toBe('https://push.example/1');
  });

  it('subscribes again when the site has another key', async () => {
    const browser = withNotifications({ permission: 'granted' });
    browser.subscribe(OLD_KEY);
    useUiStore.setState({ pushFor: SAM.id });
    const site = open('/account', { site: { onSince: '2026-12-22T17:00:00.000Z' } });
    await waitFor(() => {
      expect(routes(site)).toEqual(['PUT device']);
    });
    expect(browser.subscription?.endpoint).toBe('https://push.example/2');
  });

  it('tells the site when they were taken back in the browser’s settings', async () => {
    withNotifications({ permission: 'default' });
    useUiStore.setState({ pushFor: SAM.id });
    const site = open('/account', { site: { onSince: '2026-12-22T17:00:00.000Z' } });
    await waitFor(() => {
      expect(routes(site)).toEqual(['DELETE device']);
    });
    expect(useUiStore.getState().pushFor).toBeNull();
  });

  it('ends them for someone else who signs in here', async () => {
    const browser = withNotifications({ permission: 'granted' });
    browser.subscribe(KEY);
    useUiStore.setState({ pushFor: DALE.id });
    const site = open('/account');
    await waitFor(() => {
      expect(browser.subscription).toBeNull();
    });
    expect(routes(site)).toEqual([]);
    expect(useUiStore.getState().pushFor).toBeNull();
  });

  it('signing out ends them, and clears what is on the screen', async () => {
    const browser = withNotifications({ permission: 'granted' });
    browser.subscribe(KEY);
    browser.shown = 2;
    useUiStore.setState({ pushFor: SAM.id });
    open('/account', { site: { onSince: '2026-12-22T17:00:00.000Z' } });
    server.use(
      http.post('*/api/auth/sign-out', () => {
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out', hidden: true }));
    await waitFor(() => {
      expect(browser.subscription).toBeNull();
    });
    expect(browser.shown).toBe(0);
    expect(useUiStore.getState().pushFor).toBeNull();
    // The end of it: a test that stops before leaves the router going on without a page.
    expect(await screen.findByText(/signed out/i)).toBeInTheDocument();
  });
});

/** Someone at home follows Sam's trip: Share and the People tab, the page behind the private link, and a friend's page. */
import type { FollowDto, TripDto, TripsResponse } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import {
  DALE,
  followed,
  follower,
  late,
  MOM_KEY,
  NO_TRIPS,
  SAM,
  samTrip,
  SEARCH,
  tripHandlers,
  type Sent,
} from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

/** Sunday, Dec 27, in Georgia. */
const PM_4 = '2026-12-27T21:00:00Z';
const PM_9_40 = '2026-12-28T02:40:00Z';

const sent: Sent[] = [];
const server = setupServer(meHandler());
const lands = http.get('*/api/public-lands/:id', () => HttpResponse.json(null));
const notFound = (message = 'No such trip'): Response =>
  HttpResponse.json({ error: { code: 'NOT_FOUND', message } }, { status: 404 });

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
});
beforeEach(() => {
  vi.setSystemTime(new Date(PM_4));
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

const show = (url: string): void => {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
};

function signedIn(user: typeof SAM, handlers: Parameters<typeof server.use>): void {
  server.use(
    meHandler({
      config: INVITE_CONFIG,
      user: meUser({ id: user.id, role: 'user', staff: false, name: user.name, trip_now: null }),
    }),
    lands,
    ...handlers,
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
  );
}

describe('Share', () => {
  function open(trip: () => TripDto, options: Parameters<typeof tripHandlers>[2] = {}): void {
    signedIn(SAM, [...tripHandlers(trip, sent, options), friendsHandler([DALE])]);
    show('/trips/5');
  }

  it('makes a private link, to copy', async () => {
    let trip = samTrip();
    open(() => trip);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    const sheet = await screen.findByRole('dialog', { name: 'Let someone follow you' });
    await user.click(within(sheet).getByRole('button', { name: 'Make the link' }));
    expect(await within(sheet).findByText('Say who it’s for')).toBeInTheDocument();
    await user.type(within(sheet).getByLabelText('Who is it for?'), 'Mom');
    await user.type(within(sheet).getByLabelText('Their email (optional)'), 'mom');
    expect(within(sheet).getByText('That doesn’t look like an email address')).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.type(within(sheet).getByLabelText('Their email (optional)'), '@example.org');
    trip = samTrip({ rev: 4, followers: [follower()] });
    await user.click(within(sheet).getByRole('button', { name: 'Make the link' }));

    const link = await screen.findByRole('dialog', { name: 'Mom can follow you' });
    expect(sent).toEqual([{ route: 'POST follower', body: { name: 'Mom', email: 'mom@example.org' } }]);
    expect(link).toHaveTextContent('We’re emailing this link to mom@example.org.');
    const url = `${window.location.origin}/t#${MOM_KEY}`;
    expect(within(link).getByLabelText('The link')).toHaveValue(url);
    await user.click(within(link).getByRole('button', { name: 'Copy' }));
    expect(await navigator.clipboard.readText()).toBe(url);
    expect(within(link).getByRole('link', { name: 'See what Mom sees' })).toHaveAttribute('href', url);
  });

  it('lists followers on the People tab, and turns a link off after asking', async () => {
    let trip = samTrip({ followers: [follower()] });
    open(() => trip);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'People' }));
    const section = await screen.findByRole('region', { name: 'Following you from home' });
    const row = within(section).getByRole('listitem', { name: 'Mom' });
    expect(row).toHaveTextContent('mom@example.org · not opened yet');
    expect(screen.getByRole('region', { name: 'If you’re overdue' })).toHaveTextContent(
      'Mom, who follows you from home, sees it until you’re home.',
    );
    await user.click(within(row).getByRole('button', { name: 'More for Mom' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Turn off the link', hidden: true }));
    const ask = await screen.findByRole('dialog', { name: 'Stop sharing with Mom?' });
    expect(sent).toEqual([]);
    trip = samTrip({ rev: 4 });
    await user.click(within(ask).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => {
      expect(within(section).queryByRole('listitem')).not.toBeInTheDocument();
    });
    expect(sent).toEqual([{ route: 'DELETE follower 21', body: null }]);
  });
});

describe('the page behind the link', () => {
  const asked: unknown[] = [];

  function openLink(page: () => FollowDto | null, url = `/t#${MOM_KEY}`): void {
    asked.length = 0;
    server.use(
      lands,
      http.post('*/api/follow', async ({ request }) => {
        asked.push(await request.json());
        const follow = page();
        return follow ? HttpResponse.json({ follow }) : notFound('This link has stopped working');
      }),
      http.post('*/api/follow/heard', async ({ request }) => {
        sent.push({ route: 'POST heard', body: await request.json() });
        return HttpResponse.json({ follow: page(), check_in: { id: 40 } });
      }),
      http.post('*/api/follow/undo', async ({ request }) => {
        sent.push({ route: 'POST undo', body: await request.json() });
        return HttpResponse.json({ follow: page() });
      }),
    );
    show(url);
  }

  it('shows where Sam is and plans to be, the newest check-in first, and what to do', async () => {
    openLink(() => followed());
    expect(await screen.findByRole('heading', { name: 'Sam’s trip' })).toBeInTheDocument();
    // The key goes in the body, and nobody is asked to sign in.
    expect(asked).toEqual([{ key: MOM_KEY }]);
    expect(screen.queryByRole('link', { name: /Sign in/ })).not.toBeInTheDocument();
    const now = screen.getByRole('region', { name: 'At Food plot stand' });
    expect(now).toHaveTextContent('Since 2:48 PM · back by 6:30 PM');
    const plans = screen.getByRole('region', { name: 'Where Sam plans to be' });
    expect(within(plans).getByRole('link', { name: 'Directions to Food plot stand' })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/dir/?api=1&destination=30.77800,-84.90900',
    );
    expect(within(plans).getAllByText('Nothing planned.')).toHaveLength(1);
    const lines = within(screen.getByRole('region', { name: 'Check-ins' })).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([
      expect.stringContaining('Food plot stand') as string,
      expect.stringContaining('leaving') as string,
      expect.stringContaining('Camp, site 14') as string,
    ]);
    const steps = screen.getByRole('region', { name: 'If you can’t reach Sam' });
    expect(steps).toHaveTextContent('Call 911 and say it’s for Seminole County, Georgia.');
    expect(within(steps).getByRole('link', { name: 'Call Sam' })).toHaveAttribute('href', 'tel:+14045550142');
    expect(screen.queryByRole('button', { name: 'I’ve heard from Sam' })).not.toBeInTheDocument();
  });

  it('three hours late, says what to do first and lets Mom say she heard from Sam', async () => {
    vi.setSystemTime(new Date(PM_9_40));
    const base = followed();
    let page = followed({ status: base.status && { ...base.status, late: late(SEARCH) }, can_say_heard: true });
    openLink(() => page);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sam is 3 hours overdue');
    const user = userEvent.setup();
    const steps = screen.getByRole('region', { name: 'What to do' });
    expect(steps).toHaveTextContent('Tell them Sam’s phone was last at 30.76120, -84.87010');
    await user.click(within(steps).getByRole('button', { name: 'I’ve heard from Sam' }));
    const sheet = await screen.findByRole('dialog', { name: 'You’ve heard from Sam' });
    await user.click(within(sheet).getByRole('radio', { name: /Sam is home safe/ }));
    expect(sheet).toHaveTextContent('Mom says Sam is home safe.');
    page = followed({
      status: base.status && { ...base.status, state: 'home', place: null, back_by: null, vehicle: null },
      contact: null,
    });
    await user.click(within(sheet).getByRole('button', { name: 'Tell everyone' }));
    expect(await screen.findByRole('region', { name: 'Sam is home safe' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /reach Sam|What to do/ })).not.toBeInTheDocument();
    expect(sent[0]).toEqual({
      route: 'POST heard',
      body: { key: MOM_KEY, client_id: expect.stringMatching(/^[\w-]{8,64}$/) as unknown, how: 'home' },
    });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(sent[1]).toEqual({ route: 'POST undo', body: { key: MOM_KEY, check_in_id: 40 } });
    });
  });

  it('a link that is over, or has no key, says so', async () => {
    openLink(() => null);
    expect(await screen.findByRole('heading', { name: 'This link has stopped working' })).toBeInTheDocument();
    expect(screen.getByText(/Ask them for a new one/)).toBeInTheDocument();
  });

  it('without its key it asks the server nothing', async () => {
    openLink(() => null, '/t');
    expect(await screen.findByRole('heading', { name: 'This link has stopped working' })).toBeInTheDocument();
    expect(asked).toEqual([]);
  });

  it('stops the emails at a tap, never by opening the page', async () => {
    const stops: unknown[] = [];
    server.use(
      http.post('*/api/follow/stop', async ({ request }) => {
        stops.push(await request.json());
        return HttpResponse.json({ stopped: true });
      }),
    );
    show('/t/stop#21.c3RvcA');
    const button = await screen.findByRole('button', { name: 'Stop these emails' });
    expect(stops).toEqual([]);
    await userEvent.setup().click(button);
    expect(await screen.findByRole('heading', { name: 'No more emails' })).toBeInTheDocument();
    expect(stops).toEqual([{ key: '21.c3RvcA' }]);
  });
});

describe('a friend on the site', () => {
  const list: TripsResponse = {
    ...NO_TRIPS,
    following: [{ trip_id: 5, person: SAM, from: '2026-12-26', to: '2026-12-30', home: false, overdue: true }],
  };

  function asDale(url: string, following: () => Response): void {
    signedIn(DALE, [
      http.get('*/api/trips/:id/following', following),
      http.get('*/api/trips/:id', () => notFound()),
      http.delete('*/api/trips/:id/following/:follower', ({ params }) => {
        sent.push({ route: `DELETE following ${String(params.follower)}`, body: null });
        return HttpResponse.json({ stopped: true });
      }),
      http.get('*/api/trips', () => HttpResponse.json(list)),
      friendsHandler(),
    ]);
    show(url);
  }

  it('finds whom they follow under Trips', async () => {
    asDale('/trips', () => notFound());
    const section = await screen.findByRole('region', { name: 'Following' });
    const card = within(section).getByRole('article', { name: 'Sam’s trip' });
    expect(card).toHaveTextContent('Overdue');
    expect(within(card).getByRole('link')).toHaveAttribute('href', '/trips/5');
  });

  it('sees the same page at the trip’s address, and can stop following', async () => {
    asDale('/trips/5', () => HttpResponse.json({ following: [followed({ you: 'Dale Hughes' })] }));
    expect(await screen.findByRole('region', { name: 'At Food plot stand' })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Stop following Sam' }));
    const ask = await screen.findByRole('dialog', { name: 'Stop following Sam?' });
    await user.click(within(ask).getByRole('button', { name: 'Stop following' }));
    expect(await screen.findByRole('heading', { name: 'Trips', level: 1 })).toBeInTheDocument();
    expect(sent).toEqual([{ route: 'DELETE following 21', body: null }]);
  });

  it('who follows nobody on it is told they’re not on this trip', async () => {
    asDale('/trips/5', () => notFound());
    expect(await screen.findByText('You’re not on this trip')).toBeInTheDocument();
  });
});

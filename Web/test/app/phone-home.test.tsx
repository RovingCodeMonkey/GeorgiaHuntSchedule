/** "Home safe" from the user's own phone: setting it up on the account page, and saying on the trip that it was wrong. */
import type { HomeShortcutDto, TripDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { HomeShortcutSection } from '../../src/pages/account/HomeShortcutSection';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, late, person, SAM, samTrip, SEARCH, status, tripHandlers, type Sent } from '../msw/trips';
import { InRouter } from '../router';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

/** 4:48 PM on Sunday, Dec 27, in Georgia. */
const PM_4_48 = '2026-12-27T21:48:00.000Z';
const at = (minutes: number): Date => new Date(Date.parse(PM_4_48) + minutes * 60_000);

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'], now: at(5) });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
  sent.length = 0;
  vi.setSystemTime(at(5));
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

describe('setting it up on the account page', () => {
  /** The site's side: the key's state, and what the page asked for. */
  function site(start: HomeShortcutDto | null) {
    const state = { shortcut: start, asked: [] as string[], keys: 0 };
    server.use(
      http.get('*/api/me/home-shortcut', () => HttpResponse.json({ shortcut: state.shortcut })),
      http.post('*/api/me/home-shortcut', () => {
        state.asked.push('make');
        state.shortcut = { created_at: PM_4_48, last_used_at: null };
        return HttpResponse.json(
          { shortcut: state.shortcut, token: `gahome_key${String(++state.keys)}` },
          { status: 201 },
        );
      }),
      http.delete('*/api/me/home-shortcut', () => {
        state.asked.push('off');
        state.shortcut = null;
        return HttpResponse.json({ shortcut: null });
      }),
    );
    render(
      <InRouter>
        <HomeShortcutSection />
      </InRouter>,
    );
    return state;
  }
  const button = (name: string): Promise<HTMLElement> => screen.findByRole('button', { name });

  it('shows the key once, copies what the phone needs, and says when the phone got through', async () => {
    const state = site(null);
    const user = userEvent.setup();
    await user.click(await button('Set it up'));
    await user.click(await button('Copy: Your key (the header’s value)'));
    expect(await navigator.clipboard.readText()).toBe('Bearer gahome_key1');
    await user.click(await button('Copy: Address'));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/api/trips/home-shortcut`);
    // jsdom is no phone: the iPhone's steps come first.
    expect(screen.getByText('Get Contents of URL')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Samsung or Android' }));
    expect(screen.getByRole('link', { name: 'HTTP Shortcuts' })).toBeInTheDocument();
    expect(screen.queryByText('Get Contents of URL')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for your phone…');

    state.shortcut = { created_at: PM_4_48, last_used_at: at(4).toISOString() };
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your phone last got through at 4:52 PM today (Sun, Dec 27).',
      );
    });
  });

  it('later says when it was used, makes a new key, and turns off', async () => {
    const state = site({ created_at: '2026-12-01T15:00:00.000Z', last_used_at: null });
    const user = userEvent.setup();
    expect(await screen.findByRole('status')).toHaveTextContent('Made on Dec 1. Your phone hasn’t used it yet.');
    // The key itself never comes back.
    expect(screen.queryByText(/^Bearer/)).not.toBeInTheDocument();
    await user.click(await button('Make a new key'));
    expect(await screen.findByText('Bearer gahome_key1')).toBeInTheDocument();
    await user.click(await button('Turn off'));
    expect(await button('Set it up')).toBeInTheDocument();
    expect(screen.queryByText(/^Bearer/)).not.toBeInTheDocument();
    expect(state.asked).toEqual(['make', 'off']);
  });

  it('says why when it can’t', async () => {
    site(null);
    server.use(
      http.post('*/api/me/home-shortcut', () =>
        HttpResponse.json({ error: { code: 'RATE_LIMITED', message: 'Too many changes.' } }, { status: 429 }),
      ),
    );
    await userEvent.click(await button('Set it up'));
    expect(await screen.findByText('Too many changes.')).toBeInTheDocument();
    expect(await button('Set it up')).toBeEnabled();
  });
});

describe('on the trip’s page', () => {
  const people = [person(SAM, { role: 'maker' }), person(DALE)];
  const home = status(SAM, { state: 'home', since: PM_4_48, by_phone: true });
  const samsTrip = (over: Partial<TripDto> = {}): TripDto =>
    samTrip({ people, now: [home], phone_said_home: { check_in_id: 9, at: PM_4_48 }, ...over });

  function open(trip: () => TripDto, me = SAM): void {
    server.use(
      meHandler({
        config: INVITE_CONFIG,
        user: meUser({ id: me.id, role: 'user', staff: false, name: me.name, trip_now: null }),
      }),
      ...tripHandlers(trip, sent),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );
    render(<App router={createAppRouter('/trips/5')} queryClient={createQueryClient({ retry: false })} />);
  }

  it('asks whether they really are home, and takes it back in one tap', async () => {
    let trip = samsTrip();
    open(() => trip);
    const panel = await screen.findByRole('region', { name: 'We told everyone you’re home. Not home?' });
    expect(panel).toHaveTextContent('Your phone got home at 4:48 PM. If you didn’t, say so, and we tell the others.');
    // One question is enough.
    expect(screen.queryByText('You’re home safe')).not.toBeInTheDocument();
    expect(await screen.findByText('4:48 PM · noticed by the phone')).toBeInTheDocument();
    trip = samsTrip({ now: [status(SAM)], phone_said_home: null, rev: 4 });
    await userEvent.click(within(panel).getByRole('button', { name: 'I’m not home' }));
    expect(await screen.findByText('The trip doesn’t show you as home any more.')).toBeInTheDocument();
    expect(sent).toEqual([{ route: 'DELETE check-in 9', body: null }]);
    expect(screen.queryByRole('region', { name: /Not home\?$/ })).not.toBeInTheDocument();
  });

  it('says that nobody was told while that is so', async () => {
    open(() => samsTrip({ people: [person(SAM, { role: 'maker' })] }));
    const panel = await screen.findByRole('region', { name: 'We marked you home safe. Not home?' });
    expect(panel).not.toHaveTextContent('others');
  });

  it('stops asking after a day, when the site takes it back no more', async () => {
    vi.setSystemTime(at(24 * 60 + 1));
    open(() => samsTrip());
    expect(await screen.findByText('You’re home safe')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Not home\?$/ })).not.toBeInTheDocument();
  });

  it('tells the others where the phone of someone overdue is, and still asks them to call', async () => {
    vi.setSystemTime(new Date('2026-12-28T03:40:00Z'));
    const overdue = status(SAM, { late: late(SEARCH, { phone_home_at: '2026-12-28T03:30:00.000Z' }) });
    open(() => samsTrip({ me: person(DALE), now: [overdue], phone_said_home: null }), DALE);
    const panel = await screen.findByRole('region', { name: /^Sam is .* overdue$/ });
    expect(panel).toHaveTextContent('Sam’s phone got home at 10:30 PM');
    expect(panel).toHaveTextContent('Nobody has heard from Sam, so call to be sure');
    expect(within(panel).getByRole('button', { name: 'I’ve heard from Sam' })).toBeInTheDocument();
  });
});

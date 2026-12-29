/** Trips without signal: opened from the phone's own copy, checked in on, kept up to date, and gone at sign-out. */
import type { MeUser, TripDto } from '@ga-hunts/api/rpc';
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { notifications } from '@mantine/notifications';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useUiStore } from '../../src/state/ui';
import type { SavedTrip } from '../../src/trips/core/waiting';
import type { WaitingCheckIn } from '../../src/trips/core/waitingItem';
import {
  keepCheckIn,
  keepPhotoUpload,
  pendingPhotoUploads,
  savedTrips,
  saveTrip,
  waitingCheckIns,
} from '../../src/trips/phoneStore';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, logLine, person, pinPlan, place, SAM, samTrip, status, tripHandlers, type Sent } from '../msw/trips';
import { addServiceWorker } from '../serviceWorker';

// MapLibre needs WebGL, which jsdom lacks: the map is covered by e2e.
vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

/** Sunday, Dec 27, 2:00 PM in Georgia: the trip's second day. */
const NOW = '2026-12-27T19:00:00Z';
/** When the site last gave the trip: noon that day. */
const SAVED = '2026-12-27T17:00:00.000Z';

function onTrip(over: Partial<TripDto> = {}): TripDto {
  const base = samTrip();
  const camp = pinPlan(10, { people: [SAM.id, DALE.id] });
  return { ...base, people: [base.me, person(DALE)], plans: [...base.plans, camp], ...over };
}

const copy = (trip: TripDto, user: typeof SAM = SAM): SavedTrip => ({
  user: { id: user.id, name: user.name },
  trip,
  log: [],
  lands: [],
  at: SAVED,
});

/** Sam's check-in, still on the phone. */
const HOME_SAFE: WaitingCheckIn = {
  client_id: 'tap-00001',
  user_id: SAM.id,
  trip_id: 5,
  at: NOW,
  said: { draft: { what: 'home' } },
  shown: { state: 'home', place: null, back_by: null },
  phone: null,
  tried: false,
  by_itself: false,
  refused: null,
};

const sam = (over: Partial<MeUser> = {}): MeUser =>
  meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name, ...over });

const sent: Sent[] = [];
const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
});
beforeEach(() => {
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    notifications.clean();
    // The queries remember "offline" from one page to the next.
    window.dispatchEvent(new Event('online'));
  });
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

function useTripServer(
  trip: () => TripDto,
  user: MeUser = sam(),
  options: Parameters<typeof tripHandlers>[2] = {},
): void {
  server.use(
    meHandler({ config: INVITE_CONFIG, user }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
}

let online = true;
/** Turns the phone's connection off, or on again: nothing the site says gets through without it. */
function signal(on: boolean): void {
  online = on;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  if (!on) server.use(http.all('*/api/*', () => HttpResponse.error()));
  window.dispatchEvent(new Event(on ? 'online' : 'offline'));
}

async function onPhone(...copies: readonly SavedTrip[]): Promise<void> {
  for (const c of copies) await saveTrip(c);
  useUiStore.setState({ tripsOnPhone: true });
}

function renderAt(url: string): ReturnType<typeof createQueryClient> {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return queryClient;
}

describe('without signal', () => {
  it('opens a trip from the phone, says how old it is, and takes a check-in that goes once there is signal', async () => {
    await onPhone(copy(onTrip({ now: [status(DALE, { place: place('Camp, site 14', 10) })] })));
    signal(false);
    const user = userEvent.setup();
    renderAt('/trips/5');
    expect(await screen.findByRole('heading', { name: 'Seminole and Silver Lake', level: 2 })).toBeInTheDocument();
    expect(
      screen.getByText(
        'No signal. This is your trip as it was at 12:00 PM. You can check in; changing the trip needs signal.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Dale Hughes' })).toHaveTextContent('At Camp, site 14');
    expect(screen.getByRole('button', { name: 'Add a pin (needs signal)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Share (needs signal)' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Check in' }));
    const sheet = await screen.findByRole('dialog', { name: 'Check in' });
    // The time goes by the site's clock, so a short one at a camp without signal worries the others for nothing.
    expect(within(sheet).getByText(/^Signal is weak here\./)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('radio', { name: 'Arrived' }));
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    expect(await screen.findByRole('region', { name: 'Waiting for signal' })).toHaveTextContent('tapped 2:00 PM');
    expect(sent).toEqual([]);

    // Signal again: the page hears who is signed in, sends it, and is an ordinary page.
    server.resetHandlers();
    useTripServer(() => onTrip({ rev: 4 }), sam({ phone_trips: [{ id: 5, rev: 4 }] }));
    act(() => {
      signal(true);
    });
    expect(await screen.findByText('Your check-in went out')).toBeInTheDocument();
    expect(sent.map((s) => s.route)).toEqual(['POST check-in']);
    expect(sent[0]?.body).toMatchObject({ what: 'arrived', at: '2026-12-27T19:00:00.000Z' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Waiting for signal' })).not.toBeInTheDocument();
      expect(screen.queryByText(/^No signal\./)).not.toBeInTheDocument();
    });
    expect(await waitingCheckIns()).toEqual([]);
  });

  it('opens within seconds when the site doesn’t answer, although the phone calls itself online', async () => {
    await onPhone(copy(onTrip()));
    server.use(http.all('*/api/*', () => delay('infinite')));
    renderAt('/trips/5');
    expect(await screen.findByRole('heading', { name: 'Seminole and Silver Lake', level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/^No signal\. This is your trip as it was at 12:00 PM\./)).toBeInTheDocument();
  });

  it('lists the trips on the phone, and says so for one that isn’t there', async () => {
    await onPhone(copy(onTrip()));
    signal(false);
    const user = userEvent.setup();
    renderAt('/trips');
    expect(await screen.findByText(/^No signal\. These are the trips on this phone/)).toBeInTheDocument();
    const list = screen.getByRole('main');
    await user.click(within(list).getByRole('link', { name: /Seminole and Silver Lake/ }));
    expect(await screen.findByRole('heading', { name: 'Seminole and Silver Lake', level: 2 })).toBeInTheDocument();
  });

  it('says a trip isn’t on the phone', async () => {
    await onPhone(copy(onTrip()));
    signal(false);
    renderAt('/trips/6');
    expect(await screen.findByText('This trip isn’t on your phone')).toBeInTheDocument();
  });
});

describe('with signal', () => {
  it('the site’s word on who is signed in comes first: signed out, no trip opens from the phone', async () => {
    await onPhone(copy(onTrip()));
    await keepCheckIn(HOME_SAFE);
    await keepCheckIn({ ...HOME_SAFE, client_id: 'month-old', at: '2026-11-20T19:00:00Z' });
    server.use(meHandler());
    renderAt('/trips/5');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('Seminole and Silver Lake')).not.toBeInTheDocument();
    // And the copy goes. A check-in waits for its user to sign in again, but not for ever.
    await waitFor(async () => {
      expect(await savedTrips()).toEqual([]);
      expect((await waitingCheckIns()).map((i) => i.client_id)).toEqual(['tap-00001']);
    });
  });

  it('saves the trips the site names, again when one changed, and drops the rest and anyone else’s', async () => {
    const other = onTrip({ id: 9, name: 'Long over' });
    await onPhone(copy(other), copy(onTrip(), DALE), copy(onTrip({ rev: 2, name: 'Old name' })));
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    renderAt('/trips');
    await waitFor(async () => {
      const kept = (await savedTrips()).map((s) => [s.user.name, s.trip.id, s.trip.name, s.trip.rev]);
      expect(kept).toEqual([['Sam Hunter', 5, 'Seminole and Silver Lake', 3]]);
    });
    expect(useUiStore.getState().tripsOnPhone).toBe(true);
  });

  it('never keeps one user’s view of a trip under another’s name', async () => {
    let asked = 0;
    useTripServer(
      () => {
        asked++;
        return onTrip({ me: person(DALE), people: [person(DALE), person(SAM)] });
      },
      sam({ phone_trips: [{ id: 5, rev: 3 }] }),
    );
    renderAt('/trips');
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 300)));
    expect(await savedTrips()).toEqual([]);
  });
});

describe('a message that waits', () => {
  const at = '2026-12-27T18:00:00.000Z';
  const LATE: WaitingCheckIn = {
    ...HOME_SAFE,
    client_id: 'said-0001',
    at,
    said: { message: 'Running late' },
    shown: { state: null, place: null, back_by: null },
  };
  const asked: MeUser['trip_now'] = {
    id: 5,
    name: 'Seminole and Silver Lake',
    from: '2026-12-26',
    to: '2026-12-30',
    state: 'leaving',
    place: null,
    back_by: at,
    question: { what: 'back', at, place: 'Camp', step: 1 },
  };

  it('never stands in the strip as a check-in: the question is still asked', async () => {
    await onPhone(copy(onTrip()));
    await keepCheckIn(LATE);
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }], trip_now: asked }));
    server.use(http.post('*/api/trips/:id/messages', () => HttpResponse.error()));
    renderAt('/trips');
    const strip = await screen.findByRole('region', { name: 'Your trip now' });
    await waitFor(async () => {
      expect((await waitingCheckIns())[0]?.tried).toBe(true);
    });
    expect(within(strip).getByRole('link', { name: 'Answer' })).toBeInTheDocument();
    expect(strip).not.toHaveTextContent('Waiting for signal');
  });

  it('goes without a word that a check-in went', async () => {
    await onPhone(copy(onTrip()));
    await keepCheckIn(LATE);
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    renderAt('/trips');
    await waitFor(async () => {
      expect(sent.map((s) => s.route)).toEqual(['POST message']);
      expect(await waitingCheckIns()).toEqual([]);
    });
    expect(screen.queryByText('Your check-in went out')).not.toBeInTheDocument();
  });
});

describe('messages without signal', () => {
  const user = { id: DALE.id, name: DALE.name, image: null };
  const line = {
    ...logLine(4, 'Meet at gate 4', { about: user, by: user }),
    kind: 'message' as const,
    text: 'Meet at gate 4',
  };

  it('show from the phone’s copy, which the site’s answer made', async () => {
    useTripServer(() => onTrip({ plans: [] }), sam({ phone_trips: [{ id: 5, rev: 3 }] }), { log: () => [line] });
    renderAt('/trips');
    await waitFor(async () => {
      expect((await savedTrips())[0]?.log).toHaveLength(1);
    });
    cleanup();
    signal(false);
    renderAt('/trips/5?tab=messages');
    expect(await screen.findByText('Meet at gate 4')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading messages' })).not.toBeInTheDocument();
  });
});

describe('signing out', () => {
  const signOut = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
    await user.click(await screen.findByRole('button', { name: /^Account menu/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out', hidden: true }));
  };

  it('empties the phone', async () => {
    let signedOut = false;
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    server.use(
      http.post('*/api/auth/sign-out', () => {
        signedOut = true;
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    await waitFor(async () => {
      expect(await savedTrips()).toHaveLength(1);
    });
    await signOut(user);
    await waitFor(async () => {
      expect(signedOut).toBe(true);
      expect(await savedTrips()).toEqual([]);
      expect(useUiStore.getState().tripsOnPhone).toBe(false);
    });
  });

  it('takes the photos too, although the site’s own note says that nothing is on the phone', async () => {
    const worker = addServiceWorker();
    const blob = new Blob(['jpeg']);
    // One of Sam's that the site refused: it stays until its user does something, or signs out.
    const refused = {
      key: '5/8',
      userId: SAM.id,
      tripId: 5,
      photoId: 8,
      thumb: blob,
      full: blob,
      attempts: 1,
      error: 'No',
    };
    await keepPhotoUpload(refused);
    useTripServer(() => onTrip());
    server.use(
      http.post('*/api/auth/sign-out', () => {
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    expect(useUiStore.getState().tripsOnPhone).toBe(false);
    await signOut(user);
    await waitFor(async () => {
      // Photos and pages: the worker keeps nothing else beside the public site.
      expect(worker.told).toContainEqual({ type: 'drop-trip-pages' });
      expect(await pendingPhotoUploads()).toEqual([]);
    });
    worker.remove();
  });

  it('waits for a check-in that is still on the phone', async () => {
    await onPhone(copy(onTrip()));
    await keepCheckIn(HOME_SAFE);
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    server.use(http.post('*/api/trips/:id/check-ins', () => HttpResponse.error()));
    const user = userEvent.setup();
    renderAt('/trips');
    await signOut(user);
    // No request to sign out went: it would be an unhandled one here.
    expect(await screen.findByText('A check-in is still waiting for signal')).toBeInTheDocument();
    expect(await waitingCheckIns()).toHaveLength(1);
  });

  it('waits for a photo that is still on the phone', async () => {
    const blob = new Blob(['jpeg']);
    const photo = { userId: SAM.id, tripId: 5, photoId: 8, thumb: blob, full: blob, attempts: 0, error: null };
    await keepPhotoUpload({ ...photo, key: '5/8' });
    useTripServer(() => onTrip());
    server.use(http.put('*/api/trips/5/photos/8', () => HttpResponse.error()));
    const user = userEvent.setup();
    renderAt('/trips');
    await signOut(user);
    // As above: no request to sign out went.
    expect(await screen.findByText('A photo is still waiting for signal')).toBeInTheDocument();
    expect(await pendingPhotoUploads()).toHaveLength(1);
  });

  it.each([
    ['no answer', () => HttpResponse.error()],
    ['an error of the site', () => HttpResponse.json({ message: 'Broken' }, { status: 500 })],
  ])('changes nothing when the site didn’t end the sign-in: %s', async (_what, answer) => {
    const worker = addServiceWorker();
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    let asked = 0;
    server.use(
      http.post('*/api/auth/sign-out', () => {
        asked += 1;
        return answer();
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    await waitFor(async () => {
      expect(await savedTrips()).toHaveLength(1);
      expect(worker.told.at(-1)).toEqual({ type: 'keep-trip-pages' });
    });
    worker.told.length = 0;
    await signOut(user);
    expect(await screen.findByText('You’re still signed in')).toBeInTheDocument();
    expect(asked).toBe(1);
    expect(await savedTrips()).toHaveLength(1);
    expect(worker.told).not.toContainEqual({ type: 'drop-trip-pages' });
    expect(screen.getByRole('button', { name: /^Account menu/ })).toBeInTheDocument();
    worker.remove();
  });

  it('empties the phone when the sign-in did end and only the answer was lost', async () => {
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    server.use(
      http.post('*/api/auth/sign-out', () => {
        server.use(meHandler());
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    await waitFor(async () => {
      expect(await savedTrips()).toHaveLength(1);
    });
    await signOut(user);
    expect(await screen.findByText(/signed out/i)).toBeInTheDocument();
    expect(await savedTrips()).toEqual([]);
    expect(screen.queryByText('You’re still signed in')).not.toBeInTheDocument();
  });

  it('is done, and says so, when the site stops answering right after', async () => {
    useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
    server.use(
      http.post('*/api/auth/sign-out', () => {
        server.use(http.get('*/api/me', () => HttpResponse.error()));
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    const queryClient = renderAt('/trips/5');
    await screen.findByRole('tab', { name: 'People' });
    await signOut(user);
    expect(await screen.findByText(/signed out/i)).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'People' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Account menu/ })).not.toBeInTheDocument();
    expect(queryClient.getQueryData(['trip', 5])).toBeUndefined();
  });

  it('waits for a check-in tapped while the photos went', async () => {
    const blob = new Blob(['jpeg']);
    const photo = { userId: SAM.id, tripId: 5, photoId: 8, thumb: blob, full: blob, attempts: 0, error: null };
    useTripServer(() => onTrip());
    server.use(
      http.put('*/api/trips/5/photos/8', async () => {
        await keepCheckIn(HOME_SAFE);
        return HttpResponse.json({ photo: null });
      }),
      http.post('*/api/trips/:id/check-ins', () => HttpResponse.error()),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    await screen.findByRole('button', { name: /^Account menu/ });
    await keepPhotoUpload({ ...photo, key: '5/8' });
    await signOut(user);
    // No request to sign out went.
    expect(await screen.findByText('A check-in is still waiting for signal')).toBeInTheDocument();
    expect(await waitingCheckIns()).toHaveLength(1);
  });

  it('keeps a check-in tapped while the site ended the sign-in, and says so', async () => {
    useTripServer(() => onTrip());
    server.use(
      http.post('*/api/auth/sign-out', async () => {
        await keepCheckIn({ ...HOME_SAFE, client_id: 'words', said: { message: 'Bye' } });
        await keepCheckIn(HOME_SAFE);
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
      // Nobody is signed in any more, whatever the page still believes.
      http.post('*/api/trips/:id/check-ins', () => new HttpResponse(null, { status: 401 })),
      http.post('*/api/trips/:id/messages', () => new HttpResponse(null, { status: 401 })),
    );
    const user = userEvent.setup();
    renderAt('/trips');
    await signOut(user);
    expect(await screen.findByText('A check-in is still on this phone')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Account menu/ })).not.toBeInTheDocument();
    });
    // For when Sam signs in again; the rest went.
    expect((await waitingCheckIns()).map((i) => i.client_id)).toEqual([HOME_SAFE.client_id]);
  });

  describe('on a page left open, with someone else signed in here since', () => {
    const daleIn = meHandler({ config: INVITE_CONFIG, user: sam({ id: DALE.id, name: DALE.name }) });
    /** The site refuses all that Sam's page sends, and ends nobody's sign-in. */
    const daleSignsIn = (): { readonly named: (string | null)[] } => {
      const named: (string | null)[] = [];
      const refuse = ({ request }: { readonly request: Request }): Response => {
        named.push(request.headers.get(PAGE_USER_HEADER));
        return HttpResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Someone else' } }, { status: 401 });
      };
      server.use(
        daleIn,
        http.post('*/api/auth/sign-out', refuse),
        http.post('*/api/trips/:id/check-ins', refuse),
        http.post('*/api/trips/:id/messages', refuse),
      );
      return { named };
    };

    it('ends nobody’s sign-in, and takes what was Sam’s off the page and the phone', async () => {
      useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
      const user = userEvent.setup();
      renderAt('/trips');
      await waitFor(async () => {
        expect(await savedTrips()).toHaveLength(1);
      });
      const { named } = daleSignsIn();
      await signOut(user);
      expect(await screen.findByText('Someone else is signed in here now. They stay signed in.')).toBeInTheDocument();
      expect(named).toEqual([SAM.id]);
      expect(await savedTrips()).toEqual([]);
      // The page is Dale's now.
      await user.click(await screen.findByRole('button', { name: /^Account menu/ }));
      expect(await screen.findByText(DALE.name)).toBeInTheDocument();
    });

    it('leaves nothing of Sam’s on the page when the site stops answering right after', async () => {
      useTripServer(() => onTrip(), sam({ phone_trips: [{ id: 5, rev: 3 }] }));
      const user = userEvent.setup();
      const queryClient = renderAt('/trips/5');
      await screen.findByRole('tab', { name: 'People' });
      daleSignsIn();
      // It says once who is in, which the page asks when the sign-out was refused.
      const dale = { config: INVITE_CONFIG, user: sam({ id: DALE.id, name: DALE.name }) };
      server.use(
        http.get('*/api/me', () => HttpResponse.json(dale), { once: true }),
        http.get('*/api/me', () => HttpResponse.error()),
      );
      await signOut(user);
      expect(await screen.findByText('Someone else is signed in here now. They stay signed in.')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByRole('tab', { name: 'People' })).not.toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: /^Account menu/ })).not.toBeInTheDocument();
      expect(queryClient.getQueryData(['trip', 5])).toBeUndefined();
    });

    it('doesn’t wait for what can’t go: a check-in stays for its user, a message goes, and both are said', async () => {
      useTripServer(() => onTrip());
      const user = userEvent.setup();
      renderAt('/trips');
      await screen.findByRole('button', { name: /^Account menu/ });
      await keepCheckIn(HOME_SAFE);
      await keepCheckIn({ ...HOME_SAFE, client_id: 'words', said: { message: 'Bye' } });
      daleSignsIn();
      await signOut(user);
      expect(await screen.findByText('A check-in is still on this phone')).toBeInTheDocument();
      expect(await screen.findByText('Someone else is signed in here now. They stay signed in.')).toBeInTheDocument();
      expect((await waitingCheckIns()).map((i) => i.client_id)).toEqual([HOME_SAFE.client_id]);
    });

    it('says that a message didn’t go', async () => {
      useTripServer(() => onTrip());
      const user = userEvent.setup();
      renderAt('/trips');
      await screen.findByRole('button', { name: /^Account menu/ });
      await keepCheckIn({ ...HOME_SAFE, said: { message: 'Bye' } });
      daleSignsIn();
      await signOut(user);
      expect(await screen.findByText('A message didn’t go')).toBeInTheDocument();
      expect(await waitingCheckIns()).toEqual([]);
    });
  });

  it('forgets what was half-written, also for the same user on this page', async () => {
    useTripServer(() => onTrip({ plans: [] }));
    server.use(
      http.post('*/api/auth/sign-out', () => {
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');
    const box = await screen.findByRole('textbox', { name: 'Message' });
    await user.type(box, 'My gate code is');
    await signOut(user);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Account menu/ })).not.toBeInTheDocument();
    });
    cleanup();
    // The site is still open: only signing out empties the page's memory.
    useTripServer(() => onTrip({ plans: [] }));
    renderAt('/trips/5?tab=messages');
    expect(await screen.findByRole('textbox', { name: 'Message' })).toHaveValue('');
  });
});

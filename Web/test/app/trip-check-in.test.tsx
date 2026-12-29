/** A trip while it is on: checking in from its page and from the strip, Right now, the Check-ins tab, and live refresh. */
import type { TripDto, TripNowDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import type { PlacedSpot } from '../../src/components/trips/PinPlacer';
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
  logLine,
  MARCUS,
  person,
  pinPlan,
  place,
  SAM,
  samTrip,
  status,
  tripHandlers,
  type Sent,
} from '../msw/trips';

// MapLibre needs WebGL, which jsdom lacks: the map is covered by e2e.
vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));
vi.mock('../../src/components/trips/PinPlacer', () => ({
  default: ({ onPlace }: { readonly onPlace: (spot: PlacedSpot) => void }) => (
    <button
      type="button"
      onClick={() => {
        onPlace({ lat: 30.75, lon: -84.85, radius_m: null });
      }}
    >
      Put it here
    </button>
  ),
}));

/** Sunday, Dec 27, 2:00 PM in Georgia: the trip's second day. */
const NOW = '2026-12-27T19:00:00Z';
const LAST_EVENING = '2026-12-30T23:30:00Z';

const ON: TripNowDto = {
  id: 5,
  name: 'Seminole and Silver Lake',
  from: '2026-12-26',
  to: '2026-12-30',
  state: 'arrived',
  place: 'Food plot stand',
  back_by: null,
  question: null,
};

const camp = pinPlan(10, { people: [SAM.id, DALE.id] });
const gate = pinPlan(11, { kind: 'parking', name: 'Gate 4' });
const stand = pinPlan(12, { kind: 'spot', name: 'Food plot stand', audience: 'one' });

function onTrip(over: Partial<TripDto> = {}): TripDto {
  const base = samTrip();
  return { ...base, people: [base.me, person(DALE)], plans: [...base.plans, camp, gate, stand], ...over };
}

const sent: Sent[] = [];
const server = setupServer(meHandler());

/** What the phone answers when it is asked where it is. */
type Locate = Geolocation['getCurrentPosition'];
const locate = vi.fn<Locate>();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: locate } });
});
beforeEach(() => {
  vi.setSystemTime(new Date(NOW));
  locate.mockImplementation((found) => {
    found({
      coords: { latitude: 30.7612, longitude: -84.8701, accuracy: 12.4 },
      timestamp: Date.parse(NOW),
    } as GeolocationPosition);
  });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
  locate.mockReset();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'geolocation');
});

function useTripServer(
  trip: () => TripDto,
  options: Parameters<typeof tripHandlers>[2] = {},
  tripNow: TripNowDto | null = ON,
): void {
  const sam = meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name, trip_now: tripNow });
  server.use(
    meHandler({ config: INVITE_CONFIG, user: sam }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
}

function renderAt(url: string): ReturnType<typeof createQueryClient> {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return queryClient;
}

const openSheet = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
  await user.click(await screen.findByRole('button', { name: 'Check in' }));
  return screen.findByRole('dialog', { name: 'Check in' });
};

describe('checking in', () => {
  it('two taps: the likely step, place and time are picked, and the sentence is shown first', async () => {
    useTripServer(() =>
      onTrip({ now: [status(SAM, { place: place('Food plot stand', 12), since: '2026-12-27T17:10:00.000Z' })] }),
    );
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    expect(within(sheet).getByText('You’re at Food plot stand since 12:10 PM.')).toBeInTheDocument();
    expect(within(sheet).getByRole('radio', { name: 'Leaving' })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: /^Camp, site 14\./ })).toBeChecked();
    expect(within(sheet).getByText(/^We ask you then, and tell the others 3 hours later\./)).toBeInTheDocument();
    const reading = within(sheet).getByRole('region', { name: 'What the others will see' });
    expect(reading).toHaveTextContent('Dale will see');
    expect(reading).toHaveTextContent('Sam is leaving Food plot stand, heading to Camp, site 14. Back by 6:45 PM.');
    expect(reading).toHaveTextContent('Only people on the trip see this.');
    // The location is asked for in the tap, not on opening.
    expect(locate).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    await waitFor(() => {
      expect(sent.map((s) => s.route)).toEqual(['POST check-in', 'PUT phone place']);
    });
    expect(sent[0]?.body).toEqual({
      client_id: expect.stringMatching(/^[\w-]{8,64}$/) as unknown,
      what: 'leaving',
      where: { item_id: 10 },
      at: '2026-12-27T19:00:00.000Z',
      sent_at: '2026-12-27T19:00:00.000Z',
      back_by: '2026-12-27T23:45:00.000Z',
    });
    expect(sent[1]?.body).toEqual({ lat: 30.7612, lon: -84.8701, accuracy_m: 12, at: '2026-12-27T19:00:00.000Z' });
    expect(await screen.findByText('Checked in. Dale can see it.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Check in' })).not.toBeInTheDocument();
  });

  it('arriving asks for the vehicle, and Undo takes it all back', async () => {
    useTripServer(() => onTrip({ now: [status(SAM, { state: 'leaving', place: place('Food plot stand', 12) })] }));
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    expect(within(sheet).getByRole('radio', { name: 'Arrived' })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: 'Gate 4' })).toBeChecked();
    await user.click(within(sheet).getByRole('radio', { name: 'Elsewhere' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Where is it? (optional)' }), 'The boat ramp');
    await user.click(within(sheet).getByRole('checkbox', { name: 'Save where my phone is' }));
    await user.click(within(sheet).getByRole('button', { name: 'Clear the time' }));
    expect(within(sheet).getByText('No time: we won’t check on you.')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(sent.map((s) => s.route)).toEqual(['POST check-in', 'DELETE check-in 31']);
    });
    expect(sent[0]?.body).toMatchObject({ where: { item_id: 12 }, vehicle: { elsewhere: 'The boat ramp' } });
    expect(sent[0]?.body).not.toHaveProperty('back_by');
    expect(locate).not.toHaveBeenCalled();
  });

  it('somewhere else is said in words, and asked for when left empty', async () => {
    useTripServer(() => onTrip());
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    // The first check-in on a trip says what the site can't do.
    expect(within(sheet).getByText(/can’t call for help/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('radio', { name: 'Another pin, or somewhere else' }));
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    expect(await within(sheet).findByText('Pick a pin, or say where')).toBeInTheDocument();
    expect(sent).toEqual([]);
    await user.type(within(sheet).getByRole('textbox', { name: 'Or say where' }), 'The church on 253');
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ what: 'leaving', where: { words: 'The church on 253' } });
    });
  });

  it('with the location refused, the check-in goes and says what is missing', async () => {
    locate.mockImplementation((_found, failed) => {
      failed?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    });
    useTripServer(() => onTrip());
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText(/^Checked in, without where your phone is/)).toBeInTheDocument();
    expect(sent.map((s) => s.route)).toEqual(['POST check-in']);
  });

  it('one that gets no answer waits on the phone, and goes by itself with the time of the tap', async () => {
    let fails = true;
    useTripServer(() => onTrip(), {
      answer: (route) =>
        route === 'POST check-in' && fails
          ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 })
          : undefined,
    });
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('checkbox', { name: 'Save where my phone is' }));
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    // The sheet closes: the check-in is safe, and never called sent.
    const waiting = await screen.findByRole('region', { name: 'Waiting for signal' });
    expect(waiting).toHaveTextContent('Heading to Food plot stand, tapped 2:00 PM');
    expect(waiting).toHaveTextContent('It goes only while this site is open');
    expect(screen.queryByRole('dialog', { name: 'Check in' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Checked in\./)).not.toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Sam Hunter' })).toHaveTextContent('Waiting for signal');

    fails = false;
    vi.setSystemTime(new Date('2026-12-27T19:03:00Z'));
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByText('Your check-in went out')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Waiting for signal' })).not.toBeInTheDocument();
    });
    const tries = sent.filter((s) => s.route === 'POST check-in');
    // Only when it was sent differs: by that the server puts a phone's wrong clock right.
    expect(tries[0]?.body).toMatchObject({ at: '2026-12-27T19:00:00.000Z', sent_at: '2026-12-27T19:00:00.000Z' });
    expect(tries.at(-1)?.body).toEqual({ ...(tries[0]?.body as object), sent_at: '2026-12-27T19:03:00.000Z' });
  });

  it('one the site refuses is not kept, and the sheet stays open', async () => {
    useTripServer(() => onTrip(), {
      answer: (route) =>
        route === 'POST check-in'
          ? HttpResponse.json({ error: { code: 'VALIDATION', message: 'That time has passed.' } }, { status: 400 })
          : undefined,
    });
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('That time has passed.')).toBeInTheDocument();
    expect(sheet).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Waiting for signal' })).not.toBeInTheDocument();
    expect(sent.filter((s) => s.route === 'POST check-in')).toHaveLength(1);
  });

  it('left open past the time it shows, it asks again instead of meaning tomorrow', async () => {
    useTripServer(() => onTrip());
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    const time = within(sheet).getByLabelText(/^Back at camp by/);
    expect(time).toHaveValue('18:45');
    vi.setSystemTime(new Date('2026-12-27T23:46:00Z'));
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    expect(await within(sheet).findByText(/That time passed while this was open/)).toBeInTheDocument();
    expect(sent).toEqual([]);
    // Another likely time is shown, and goes with the next tap.
    expect(time).toHaveValue('20:00');
    await user.click(within(sheet).getByRole('button', { name: 'Check in' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ back_by: '2026-12-28T01:00:00.000Z' });
    });
  });

  it('shows the note with the sentence, and says who reads it', async () => {
    useTripServer(() => onTrip());
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('button', { name: 'Add a note' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Note' }), 'By the old barn');
    expect(within(sheet).getByText(/Everyone on the trip reads it/)).toBeInTheDocument();
    expect(within(sheet).getByRole('region', { name: 'What the others will see' })).toHaveTextContent(
      '“By the old barn”',
    );
  });

  it('home safe asks for nothing but the tap', async () => {
    useTripServer(() => onTrip({ now: [status(SAM)] }));
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await openSheet(user);
    await user.click(within(sheet).getByRole('radio', { name: 'Home safe' }));
    expect(within(sheet).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'I’m home safe' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ what: 'home' });
    });
    expect(sent[0]?.body).not.toHaveProperty('where');
    expect(locate).not.toHaveBeenCalled();
  });
});

describe('the strip', () => {
  it('stands on every page while a trip is on, and checks in from there', async () => {
    useTripServer(() => onTrip({ now: [status(SAM, { place: place('Food plot stand', 12) })] }));
    const user = userEvent.setup();
    renderAt('/trips');
    const strip = await screen.findByRole('region', { name: 'Your trip now' });
    expect(strip).toHaveTextContent('Day 2 of 5 · at Food plot stand');
    expect(within(strip).getByRole('link', { name: 'Seminole and Silver Lake' })).toHaveAttribute('href', '/trips/5');
    const sheet = await openSheet(user);
    await user.click(await within(sheet).findByRole('button', { name: 'Check in' }));
    await waitFor(() => {
      expect(sent[0]?.route).toBe('POST check-in');
    });
  });

  it('closes the first user’s sheet once someone else on the same trip is signed in', async () => {
    useTripServer(() => onTrip());
    // A public page, which doesn't start afresh for the next user by itself.
    const queryClient = renderAt('/ai-assistant');
    await openSheet(userEvent.setup());
    const dale = {
      config: INVITE_CONFIG,
      user: meUser({ id: DALE.id, role: 'user', staff: false, name: DALE.name, trip_now: ON }),
    };
    server.use(meHandler(dale));
    act(() => {
      queryClient.setQueryData(['me'], dale);
    });
    // Long enough for the trip to come again, as the next user has it.
    await act(() => new Promise((done) => setTimeout(done, 300)));
    expect(screen.queryByRole('dialog', { name: 'Check in' })).not.toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Your trip now' })).toBeInTheDocument();
  });

  it('has the question instead of Check in while the site asks', async () => {
    const at = '2026-12-27T18:00:00.000Z';
    useTripServer(() => onTrip(), {}, { ...ON, back_by: at, question: { what: 'back', at, place: 'Camp', step: 1 } });
    renderAt('/trips');
    const strip = await screen.findByRole('region', { name: 'Your trip now' });
    expect(strip).toHaveTextContent('Are you back? You said 1:00 PM');
    expect(within(strip).getByRole('link', { name: 'Answer' })).toHaveAttribute('href', '/trips/5');
    expect(within(strip).queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
  });

  it('isn’t there without one', async () => {
    useTripServer(() => onTrip(), {}, null);
    renderAt('/trips');
    expect(await screen.findByText('No trips yet')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your trip now' })).not.toBeInTheDocument();
  });
});

describe('the trip’s page while it is on', () => {
  it('opens on today, with Right now first', async () => {
    useTripServer(() => onTrip({ now: [status(DALE, { place: place('Camp, site 14', 10) })] }));
    renderAt('/trips/5');
    const now = await screen.findByRole('region', { name: 'Right now' });
    expect(within(now).getByRole('listitem', { name: 'Sam Hunter' })).toHaveTextContent('You · Hasn’t checked in yet');
    expect(within(now).getByRole('listitem', { name: 'Dale Hughes' })).toHaveTextContent('At Camp, site 14');
    expect(screen.getByRole('button', { name: /^Today 27,/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(now).queryByRole('button', { name: /home safe/ })).not.toBeInTheDocument();
  });

  it('on the last evening asks who is home; someone past their time isn’t in the button for all', async () => {
    vi.setSystemTime(new Date(LAST_EVENING));
    const kim = { id: 'u5', name: 'Kim Lott', image: null };
    useTripServer(() =>
      onTrip({
        people: [samTrip().me, person(DALE), person(MARCUS), person(kim)],
        now: [status(SAM, { state: 'home' }), status(MARCUS, { back_by: '2026-12-30T22:00:00.000Z' })],
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips/5');
    expect(await screen.findByText('You’re home safe')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark Dale and Kim home safe' }));
    let asked = await screen.findByRole('dialog', { name: 'Are Dale and Kim home safe?' });
    await user.click(within(asked).getByRole('button', { name: 'Yes, home safe' }));
    expect(await screen.findByText('Dale and Kim are marked home safe.')).toBeInTheDocument();
    expect(sent.map((s) => s.route)).toEqual(['POST heard u2', 'POST heard u5']);
    expect(sent[0]?.body).toMatchObject({ how: 'home' });
    await user.click(screen.getByRole('button', { name: 'Mark home safe: Marcus Reed' }));
    asked = await screen.findByRole('dialog', { name: 'Is Marcus home safe?' });
    expect(asked).toHaveTextContent('Marcus was due back by 5:00 PM.');
  });

  it('marking several home: one that fails is tried again alone, with the same id', async () => {
    vi.setSystemTime(new Date(LAST_EVENING));
    let fails = true;
    useTripServer(() => onTrip({ people: [samTrip().me, person(DALE), person(MARCUS)], now: [] }), {
      answer: (route) => {
        if (route !== `POST heard ${MARCUS.id}` || !fails) return undefined;
        fails = false;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 });
      },
    });
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'Mark them all home safe' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, home safe' }));
    expect(await screen.findByText('Dale is marked home safe.')).toBeInTheDocument();
    const again = await screen.findByRole('dialog', { name: 'Is Marcus home safe?' });
    await user.click(within(again).getByRole('button', { name: 'Yes, home safe' }));
    expect(await screen.findByText('Marcus is marked home safe.')).toBeInTheDocument();
    const heard = (id: string) => sent.filter((s) => s.route === `POST heard ${id}`);
    expect(heard(DALE.id)).toHaveLength(1);
    const [first, second] = heard(MARCUS.id);
    expect(second?.body).toEqual(first?.body);
  });

  it('the Messages tab has the log by day', async () => {
    useTripServer(() => onTrip({ now: [status(SAM)] }), {
      log: () => [
        logLine(2, 'Dale says Sam is OK.', { kind: 'out', by: DALE, at: '2026-12-27T21:00:00.000Z' }),
        logLine(1, 'Sam has arrived at Food plot stand.', { note: 'Wind is good.' }),
        logLine(3, '', { kind: 'later-kind' }),
      ],
    });
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('tab', { name: 'Messages' }));
    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(within(log).getByText('Sunday, Dec 27')).toBeInTheDocument();
    expect(within(log).getByText('Sam has arrived at Food plot stand.')).toBeInTheDocument();
    expect(within(log).getByText('“Wind is good.”')).toBeInTheDocument();
    expect(within(log).getByText('Dale says Sam is OK.')).toBeInTheDocument();
    // Else it can arrive during the next test, among what that one sent.
    await waitFor(() => {
      expect(sent.map((s) => s.route)).toEqual(['PUT seen']);
    });
  });

  it('a new pin can be “My vehicle”: where it is, who sees it, and nothing about days', async () => {
    useTripServer(() => onTrip());
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'Add a pin' }));
    await user.click(await screen.findByRole('button', { name: 'Put it here' }));
    const sheet = await screen.findByRole('dialog', { name: 'New pin' });
    await user.click(within(sheet).getByRole('radio', { name: 'My vehicle' }));
    expect(within(sheet).queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('group', { name: 'Days' })).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    await waitFor(() => {
      expect(sent).toEqual([
        { route: 'PUT vehicle', body: { spot: { lat: 30.75, lon: -84.85 }, seen_by: 'trip', note: '' } },
      ]);
    });
  });

  it('someone who is out can’t leave the trip, and it can’t be deleted', async () => {
    useTripServer(() => onTrip({ now: [status(SAM)] }));
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'More for this trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave this trip', hidden: true }));
    const leave = await screen.findByRole('dialog', { name: 'Leave this trip?' });
    expect(within(leave).queryByRole('button', { name: 'Leave trip' })).not.toBeInTheDocument();
    await user.click(within(leave).getByRole('button', { name: 'I’m home safe' }));
    const sheet = await screen.findByRole('dialog', { name: 'Check in' });
    expect(within(sheet).getByRole('radio', { name: 'Home safe' })).toBeChecked();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'More for this trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete trip', hidden: true }));
    expect(await screen.findByRole('dialog', { name: 'This trip is on' })).toBeInTheDocument();
  });
});

describe('others’ changes', () => {
  /** What the page does every 30 seconds. */
  const poll = (client: ReturnType<typeof createQueryClient>): Promise<void> =>
    client.refetchQueries({ queryKey: ['trip', 5, 'live'] });

  it('come in by themselves', async () => {
    let trip = onTrip();
    useTripServer(() => trip);
    const client = renderAt('/trips/5');
    const now = await screen.findByRole('region', { name: 'Right now' });
    trip = onTrip({ rev: 4, now: [status(DALE, { place: place('Camp, site 14', 10) })] });
    await poll(client);
    await waitFor(() => {
      expect(within(now).getByRole('listitem', { name: 'Dale Hughes' })).toHaveTextContent('At Camp, site 14');
    });
  });

  it('never slip under a form that is open: it saves on the rev it opened on, then on the one it was told of', async () => {
    let trip = onTrip();
    useTripServer(() => trip, {
      answer: (route, body) =>
        route === 'PATCH /:id' && (body as { rev: number }).rev !== trip.rev
          ? HttpResponse.json(
              { error: { code: 'STALE', message: 'The trip changed', requestId: 'r1' }, trip },
              { status: 409 },
            )
          : undefined,
    });
    const user = userEvent.setup();
    const client = renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'More for this trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Change name or dates', hidden: true }));
    const sheet = await screen.findByRole('dialog', { name: 'Change name or dates' });
    const name = within(sheet).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Deer week');
    trip = onTrip({ rev: 4, to: '2026-12-31' });
    await poll(client);
    expect(await screen.findByText('Sat, Dec 26 – Thu, Dec 31, 2026 · 6 days')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone changed this a moment ago/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent.map((s) => s.body)).toEqual([
        { rev: 3, name: 'Deer week' },
        { rev: 4, name: 'Deer week' },
      ]);
    });
  });
});

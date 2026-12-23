import type { PublicLandDto, TripDto } from '@ga-hunts/api/rpc';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import type { PlacedSpot } from '../../src/components/trips/PinPlacer';
import {
  freeDaysHandlers,
  friendsHandler,
  huntMark,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, NO_TRIPS, person, SAM, samTrip, tripHandlers, type Sent } from '../msw/trips';

// MapLibre needs WebGL, which jsdom lacks: the trip map and the pin placer are covered by e2e. The placer's stand-in
// puts the pin straight away.
vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));
vi.mock('../../src/components/trips/PinPlacer', () => ({
  default: ({ onPlace, onCancel }: { readonly onPlace: (spot: PlacedSpot) => void; readonly onCancel: () => void }) => (
    <div role="dialog" aria-label="Where is it?">
      <button
        type="button"
        onClick={() => {
          onPlace({ lat: 30.75, lon: -84.85, radius_m: null });
        }}
      >
        Put it here
      </button>
      <button type="button" onClick={onCancel}>
        Cancel placing
      </button>
    </div>
  ),
}));

const sam = meUser({ id: SAM.id, role: 'user', staff: false, email: 'sam@example.org', name: SAM.name });

function land(id: number): PublicLandDto {
  return {
    id,
    name: id === 7 ? 'Lake Seminole WMA' : 'Silver Lake WMA',
    locationType: 'WMA',
    counties: ['Decatur'],
    zones: [],
    point: { lat: 30.75, lon: -84.85 },
    outline: [],
    rut: null,
    notices: [],
    nearbyHarvest: { bear: null, turkey: null },
    trophy: {
      antlers: null,
      place: null,
      scored_areas: 0,
      county_records: [],
      publishers: { list: 'Georgia Outdoor News', registry: 'Georgia DNR' },
    },
    dnrInfo: null,
    mast: null,
    feralHogs: { status: 'unknown', animal: 'Feral Hog', sections_without: [] },
    corps: null,
    outlineSource: null,
    areas: [],
    changes: [],
    access: null,
  };
}

const MARKS = [
  huntMark({
    hunt_id: 101,
    public_land_id: 7,
    location_name: 'Lake Seminole WMA',
    weapon_type: 'Firearms',
    start_date: '2026-12-01',
    end_date: '2027-01-15',
    days: [{ from: '2026-12-26', to: '2026-12-28' }],
  }),
  huntMark({
    hunt_id: 102,
    public_land_id: 8,
    location_name: 'Silver Lake WMA',
    weapon_type: 'Firearms',
    start_date: '2026-12-01',
    end_date: '2027-01-15',
    days: [{ from: '2026-12-29', to: '2026-12-29' }],
  }),
];

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T10:00:00'));
});
afterEach(() => {
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

/** Signed in as Sam, with this trip (as it is at each request) and the list. */
function useTripServer(trip: () => TripDto, options: Parameters<typeof tripHandlers>[2] = {}): void {
  server.use(
    meHandler({ config: INVITE_CONFIG, user: sam }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', ({ params }) => HttpResponse.json(land(Number(params.id)))),
    ...marksHandlers(MARKS).handlers,
    ...freeDaysHandlers([{ from: '2026-12-30', to: '2027-01-02' }]).handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
}

function renderAt(url: string): void {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

/** Opens the pin placer from `button`, puts the pin, and answers with the sheet that opens. */
async function placePin(user: ReturnType<typeof userEvent.setup>, button: HTMLElement): Promise<HTMLElement> {
  await user.click(button);
  await user.click(await screen.findByRole('button', { name: 'Put it here' }));
  return screen.findByRole('dialog', { name: 'New pin' });
}

describe('Trips page', () => {
  it('with no trips, offers a new one', async () => {
    useTripServer(samTrip);
    renderAt('/trips');
    expect(await screen.findByText('No trips yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New trip' })).toHaveAttribute('href', '/trips/new');
  });

  it('lists coming trips, each card opening its trip', async () => {
    useTripServer(samTrip, {
      list: {
        ...NO_TRIPS,
        coming: [
          {
            id: 5,
            name: 'Seminole and Silver Lake',
            from: '2026-12-26',
            to: '2026-12-30',
            role: 'maker',
            status: 'going',
            invited_by: null,
            areas: ['Lake Seminole WMA', 'Silver Lake WMA'],
            people: [SAM],
          },
        ],
      },
    });
    renderAt('/trips');
    const card = await screen.findByRole('article', { name: 'Seminole and Silver Lake' });
    expect(within(card).getByText('Sat, Dec 26 – Wed, Dec 30 · 5 days')).toBeInTheDocument();
    expect(within(card).getByText('Starts in 6 days')).toBeInTheDocument();
    expect(within(card).getByRole('link')).toHaveAttribute('href', '/trips/5');
    expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument();
  });

  it('the account menu has Trips', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips');
    await user.click(await screen.findByRole('button', { name: 'Account menu' }));
    expect(await screen.findByRole('menuitem', { name: 'Trips', hidden: true })).toHaveAttribute('href', '/trips');
  });
});

describe('New trip', () => {
  it('the name and dates follow the ticked hunts, and Create makes the trip', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/new?hunt=101');
    const seminole = await screen.findByRole('checkbox', { name: /Lake Seminole WMA/ });
    expect(seminole).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Lake Seminole WMA');
    await user.click(screen.getByRole('checkbox', { name: /Silver Lake WMA/ }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Lake Seminole WMA and Silver Lake WMA');
    await user.click(screen.getByRole('button', { name: 'Create trip' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Seminole and Silver Lake' })).toBeInTheDocument();
    expect(sent).toEqual([
      {
        route: 'POST /',
        body: {
          name: 'Lake Seminole WMA and Silver Lake WMA',
          from: '2026-12-26',
          to: '2026-12-29',
          hunts: [{ hunt_id: 101 }, { hunt_id: 102 }],
        },
      },
    ]);
  });

  it('with nothing ticked, says what to tick', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/new');
    await user.click(await screen.findByRole('button', { name: 'Create trip' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick a hunt, some free days, or a place.');
    expect(sent).toEqual([]);
  });

  it('free days and somewhere else: the trip opens with the pin placer', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/new');
    const free = await screen.findByRole('group', { name: 'Your free days' });
    await user.click(within(free).getByRole('checkbox'));
    await user.click(screen.getByRole('checkbox', { name: /Add a place/ }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('New trip');
    await user.clear(name);
    await user.type(name, 'New Year at the river');
    await user.click(screen.getByRole('button', { name: 'Create trip' }));
    expect(await screen.findByRole('dialog', { name: 'Where is it?' })).toBeInTheDocument();
    expect(sent[0]?.body).toEqual({ name: 'New Year at the river', from: '2026-12-30', to: '2027-01-02', hunts: [] });
  });
});

describe('Trip page', () => {
  it('shows the plan in stops, with a place to stay and an open day still to plan', async () => {
    useTripServer(samTrip);
    renderAt('/trips/5');
    const first = await screen.findByRole('region', { name: 'Sat, Dec 26 – Mon, Dec 28' });
    expect(within(first).getByRole('link', { name: 'Lake Seminole WMA' })).toHaveAttribute(
      'href',
      '/hunt/georgia/area/7-lake-seminole-wma',
    );
    expect(within(first).getByText('No place to stay yet')).toBeInTheDocument();
    expect(within(first).getByText('3 nights')).toBeInTheDocument();
    const last = screen.getByRole('region', { name: 'Wed, Dec 30' });
    expect(within(last).getByText('Open day')).toBeInTheDocument();
    expect(within(last).getByRole('link', { name: 'Find hunts for this day' })).toBeInTheDocument();
    // Alone on the trip: no Everyone / Own plans headings.
    expect(screen.queryByText('Everyone')).not.toBeInTheDocument();
    expect(screen.getByText('Sat, Dec 26 – Wed, Dec 30, 2026 · 5 days')).toBeInTheDocument();
  });

  it('a day picked shows only that day', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: /^Sun 27,/ }));
    expect(screen.getByRole('region', { name: 'Sun, Dec 27' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Wed, Dec 30' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Sun 27,/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('“Pin where you’re staying” makes a tent for everyone on those nights', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/5');
    const first = await screen.findByRole('region', { name: 'Sat, Dec 26 – Mon, Dec 28' });
    const sheet = await placePin(user, within(first).getByRole('button', { name: 'Pin where you’re staying' }));
    expect(within(sheet).getByRole('radio', { name: 'Tent' })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: 'Everyone' })).toBeChecked();
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Camp, site 14');
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New pin' })).not.toBeInTheDocument();
    });
    expect(sent).toEqual([
      {
        route: 'POST items',
        body: {
          kind: 'tent',
          spot: { lat: 30.75, lon: -84.85 },
          days: [{ from: '2026-12-26', to: '2026-12-28' }],
          audience: 'everyone',
          people: [],
          seen_by: 'trip',
          note: '',
          name: 'Camp, site 14',
        },
      },
    ]);
  });

  it('a hunting spot starts as just mine; alone, “Some of us” is off', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await placePin(user, await screen.findByRole('button', { name: 'Add a pin' }));
    expect(within(sheet).getByRole('radio', { name: 'Hunt' })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: 'Just me' })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: 'Some of us' })).toBeDisabled();
    expect(within(sheet).getByText('Outside your hunting areas')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /^Sun 27,/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.body).toEqual({
      kind: 'spot',
      spot: { lat: 30.75, lon: -84.85 },
      days: [{ from: '2026-12-27', to: '2026-12-27' }],
      audience: 'one',
      people: [],
      seen_by: 'trip',
      note: '',
      name: '',
    });
  });

  it('a pin for some of us names who, and who can see it', async () => {
    useTripServer(() => samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] }));
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await placePin(user, await screen.findByRole('button', { name: 'Add a pin' }));
    await user.click(within(sheet).getByRole('radio', { name: 'Some of us' }));
    expect(within(sheet).getByRole('button', { name: 'You' })).toBeDisabled();
    await user.click(within(sheet).getByRole('button', { name: 'Dale Hughes' }));
    await user.click(within(sheet).getByRole('combobox', { name: 'Who can see it?' }));
    await user.click(await screen.findByRole('option', { name: 'Only the ones going', hidden: true }));
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.body).toMatchObject({ kind: 'spot', audience: 'some', people: ['u1', 'u2'], seen_by: 'me' });
  });

  it('with two going, the plan has Everyone and Own plans', async () => {
    const trip = samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] });
    useTripServer(() => ({
      ...trip,
      plans: [
        ...trip.plans,
        {
          ...trip.plans[0],
          id: 9,
          kind: 'spot',
          audience: 'one',
          hunt: null,
          spot: { lat: 30.75, lon: -84.85, radius_m: null },
          name: 'Food plot stand',
          days: [{ from: '2026-12-27', to: '2026-12-27' }],
          hunt_days: [],
        } as TripDto['plans'][number],
      ],
    }));
    renderAt('/trips/5');
    const day = await screen.findByRole('region', { name: 'Sun, Dec 27' });
    expect(within(day).getByText('Everyone')).toBeInTheDocument();
    expect(within(day).getByText('Own plans')).toBeInTheDocument();
    expect(within(day).getByText('You · Hunting spot')).toBeInTheDocument();
  });

  it('a change someone else beat shows their change and says so', async () => {
    useTripServer(samTrip, {
      answer: (route) =>
        route === 'POST items'
          ? HttpResponse.json(
              {
                error: { code: 'STALE', message: 'The trip changed', requestId: 'r1' },
                trip: samTrip({ name: 'Seminole, changed by Dale', rev: 4 }),
              },
              { status: 409 },
            )
          : undefined,
    });
    const user = userEvent.setup();
    renderAt('/trips/5');
    const sheet = await placePin(user, await screen.findByRole('button', { name: 'Add a pin' }));
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    expect(await screen.findByText(/Someone changed this a moment ago/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Seminole, changed by Dale' })).toBeInTheDocument();
    // The sheet stays open, so nothing typed is lost.
    expect(screen.getByRole('dialog', { name: 'New pin' })).toBeInTheDocument();
  });

  it('“Take off the trip” sends the hunt’s rev', async () => {
    useTripServer(samTrip);
    const user = userEvent.setup();
    renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'More for the hunt at Silver Lake WMA' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take off the trip', hidden: true }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'DELETE item', body: { rev: 1 } }]);
    });
  });

  it('a trip the user is not on says so', async () => {
    useTripServer(samTrip);
    server.use(http.get('*/api/trips/:id', () => HttpResponse.json({ trip: null })));
    renderAt('/trips/9');
    expect(await screen.findByText('You’re not on this trip')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Your trips' })).toHaveAttribute('href', '/trips');
  });
});

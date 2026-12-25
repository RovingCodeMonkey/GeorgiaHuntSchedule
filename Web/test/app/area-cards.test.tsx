/** Public land with no animal picked: one card per area, opened in place. An animal, and the wide table, show hunts. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AreaCardDto, FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { INVITE_CONFIG, marksHandlers, meHandler, meUser } from '../msw/auth';
import { animalGroupsOf, areaCard, huntDto, huntPage } from '../msw/hunts';
import { quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const ANIMALS = ['Deer', 'Squirrel', 'Rabbit', 'Quail', 'Fox'];
const OPTIONS: FilterOptions = {
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ANIMALS,
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: [],
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(ANIMALS),
};

const HUNTS = [
  huntDto({ id: 1 }),
  huntDto({ id: 2, animal: 'Squirrel', location_name: 'Allatoona WMA— Lakeside', weapon_type: 'Not Specified' }),
];
const ALLATOONA = areaCard(HUNTS, {
  distance_miles: 24.3,
  lines: [
    {
      key: 'Deer',
      label: 'Deer',
      icon: 'deer',
      named: 'weapons',
      names: ['Archery'],
      days: { first_open: '2026-09-12', last_open: '2026-09-12', first_close: '2027-01-10', last_close: '2027-01-10' },
    },
    {
      key: 'small-game',
      label: 'Small game',
      icon: 'squirrel',
      named: 'animals',
      names: ['Squirrel', 'Rabbit', 'Quail', 'Fox'],
      days: { first_open: '2026-08-15', last_open: '2026-11-14', first_close: '2026-12-25', last_close: '2027-02-28' },
    },
  ],
});
const LAKES = areaCard([huntDto({ id: 3, public_land_id: null, location_name: 'Corps lakes' })]);

/** Bodies of the searches for areas and for hunts, newest last. */
const areaBodies: Record<string, unknown>[] = [];
const huntBodies: Record<string, unknown>[] = [];
let areas: AreaCardDto[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(OPTIONS)),
  http.post('*/api/hunts/areas/search', async ({ request }) => {
    areaBodies.push((await request.json()) as Record<string, unknown>);
    return HttpResponse.json({
      total: 152,
      hunt_total: 1864,
      limit: 25,
      offset: 0,
      hidden_specialty: 0,
      areas,
    });
  }),
  http.post('*/api/hunts/search', async ({ request }) => {
    huntBodies.push((await request.json()) as Record<string, unknown>);
    return HttpResponse.json(huntPage(HUNTS, { limit: 25 }));
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  areas = [ALLATOONA, LAKES];
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T10:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  areaBodies.length = 0;
  huntBodies.length = 0;
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}
const setup = () => userEvent.setup({ advanceTimers: () => undefined });

/** The card holding this area's "2 hunts" button. */
async function card(name: string): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: new RegExp(`hunts? at ${name}$`) });
  const found = button.closest<HTMLElement>('.mantine-Card-root');
  if (!found) throw new Error('no card');
  return found;
}

describe('with no animal picked', () => {
  it('shows a card per area with a line per animal, and asks for no hunts', async () => {
    renderAt('/hunt/georgia');
    expect(await screen.findByText('152 areas · 1,864 hunts')).toHaveTextContent('in 2026–2027');
    const allatoona = await card('Allatoona WMA');
    expect(within(allatoona).getByRole('link', { name: 'Allatoona WMA' })).toHaveAttribute(
      'href',
      expect.stringContaining('/area/1'),
    );
    expect(allatoona).toHaveTextContent('Deer · Archery · until Jan 10');
    expect(allatoona).toHaveTextContent('Small game · Squirrel, Rabbit, Quail +1 more · until Dec 25 – Feb 28');
    expect(within(allatoona).getByText('24 mi')).toBeInTheDocument();
    // A listing over several places has no page of its own.
    const lakes = await card('Corps lakes');
    expect(within(lakes).queryByRole('link', { name: 'Area page' })).not.toBeInTheDocument();
    expect(huntBodies).toEqual([]);
    // Pages count areas.
    expect(screen.getByRole('button', { name: '7' })).toBeInTheDocument();
  });

  it('opens an area’s hunts by keyboard, and marks one there', async () => {
    const user = setup();
    const { state, handlers } = marksHandlers([]);
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }), ...handlers);
    renderAt('/hunt/georgia?page=2');
    const button = await screen.findByRole('button', { name: '2 hunts at Allatoona WMA' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await user.keyboard('{Enter}');
    const hunts = await screen.findByRole('region', { name: 'Hunts at Allatoona WMA' });
    const rows = await within(hunts).findAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Deer · Archery');
    // The booklet's own name for a part of the area.
    expect(rows[1]).toHaveTextContent('Allatoona WMA— Lakeside');
    expect(huntBodies.at(-1)).toEqual({ ...areaBodies.at(-1), public_land: ['1'], offset: 0 });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', hunts.id);

    await user.click(await within(hunts).findByRole('button', { name: /^Interested: Allatoona WMA, Deer/ }));
    await waitFor(() => {
      expect(state.marks.map((m) => [m.hunt_id, m.status])).toEqual([[1, 'interested']]);
    });
    expect(within(hunts).getByRole('button', { name: /^Plan Allatoona WMA, Deer/ })).toBeInTheDocument();

    await user.click(button);
    expect(screen.queryByRole('region', { name: 'Hunts at Allatoona WMA' })).not.toBeInTheDocument();
  });

  it('says so when an area’s hunts can’t be loaded', async () => {
    server.use(http.post('*/api/hunts/search', () => HttpResponse.json({ error: {} }, { status: 500 })));
    renderAt('/hunt/georgia');
    await setup().click(await screen.findByRole('button', { name: '2 hunts at Allatoona WMA' }));
    expect(await screen.findByText('Could not load these hunts')).toBeInTheDocument();
  });

  it('counts every hunt on the drawer’s button', async () => {
    renderAt('/hunt/georgia');
    await screen.findByText('152 areas · 1,864 hunts');
    await setup().click(screen.getByRole('button', { name: 'Filters' }));
    expect(await screen.findByRole('button', { name: 'Show 1,864 hunts' })).toBeInTheDocument();
  });
});

it('shows a card per hunt once an animal is picked', async () => {
  renderAt('/hunt/georgia?animal=Deer');
  expect(await screen.findByText('2 hunts')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Details' })).toHaveLength(2);
  expect(areaBodies).toEqual([]);
});

describe('the wide List', () => {
  const phone = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('min-width'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });
  afterEach(() => {
    if (phone) Object.defineProperty(window, 'matchMedia', phone);
  });

  it('keeps a row per hunt, and says when small game fills the page', async () => {
    const page = ['Squirrel', 'Rabbit', 'Quail', 'Fox', 'Squirrel', 'Deer'].map((animal) => huntDto({ animal }));
    server.use(http.post('*/api/hunts/search', () => HttpResponse.json(huntPage(page))));
    const router = renderAt('/hunt/georgia?view=list');
    const note = await screen.findByText(
      'Small game seasons fill most of this page. Pick an animal, or see what opens when in the Calendar.',
    );
    expect(note.closest('[role="note"]')).not.toBeNull();
    expect(screen.getByText('6 hunts')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(areaBodies).toEqual([]);
    server.use(http.post('*/api/hunts/calendar/search', () => new Promise<never>(() => undefined)));
    await setup().click(screen.getByRole('button', { name: 'Open the Calendar' }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ view: 'calendar' });
    });
  });
});

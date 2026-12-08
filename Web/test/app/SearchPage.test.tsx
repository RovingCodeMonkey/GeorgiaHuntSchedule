import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, HuntDto, HuntSearchResponse } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { dateWindow, todayIso } from '../../src/search/when';
import { useUiStore } from '../../src/state/ui';
import { meHandler } from '../msw/auth';
import { calendarEvent, calendarHandler } from '../msw/calendar';
import { animalGroupsOf, huntPage } from '../msw/hunts';

const options = (season: number | null): FilterOptions => ({
  seasons: [2024, 2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA', 'Paulding Forest WMA'],
  locationGroups: [{ locationType: 'WMA', names: ['Allatoona WMA', 'Paulding Forest WMA'] }],
  animals: season === 2024 ? ['Deer'] : ['Bear', 'Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: ['Bonus', 'Dog Hunting', 'Quota', 'Youth'],
  dateRange: { min: `${String(season ?? 2026)}-08-15`, max: `${String((season ?? 2026) + 1)}-06-30` },
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(season === 2024 ? ['Deer'] : ['Bear', 'Deer']),
});

const hunt = (id: number, animal: string): HuntDto => ({
  id,
  season_start_year: 2026,
  import_id: 1,
  public_land_id: 1,
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow'],
  animal,
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: ['Quota'],
  specifications_text: 'Quota; Quota: 30',
  bag_limit_notes: '',
  source_page: 34,
  source_text: '» Q30 Sept. 12-Oct. 16',
  distance_miles: null,
  last_season: null,
  last_hunters: null,
  last_harvest: null,
  last_success: null,
  avg_success: null,
  avg_seasons: null,
  avg_first_season: null,
  rut: null,
  notices: [],
  nearby_harvest: null,
  acorns: null,
});

/** Search request bodies the page sent, newest last. */
const searches: Record<string, unknown>[] = [];

const server = setupServer(
  meHandler(),
  http.get('*/api/hunts/filters', ({ request }) => {
    const season = new URL(request.url).searchParams.get('season');
    return HttpResponse.json(options(season ? Number(season) : null));
  }),
  http.post('*/api/hunts/search', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    searches.push(body);
    const animals = (body.animal as string[] | undefined) ?? ['Deer', 'Bear', 'Deer'];
    const response: HuntSearchResponse = huntPage(
      animals.map((a, i) => hunt(i + 1, a)),
      { limit: 25 },
    );
    return HttpResponse.json(response);
  }),
  http.post('*/api/hunts/locations/search', () =>
    HttpResponse.json({ type: 'FeatureCollection', features: [], unmapped: 0 }),
  ),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' }); // any request without a handler fails the test
});
afterEach(() => {
  server.resetHandlers();
  searches.length = 0;
  useUiStore.setState({ userLocation: null, removedOnSeasonChange: [] });
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

describe('SearchPage (phone layout)', () => {
  it('defaults to the latest hunt year and shows results', async () => {
    renderAt('/');
    expect(await screen.findByText('3 hunts')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27'); // compact label on phones
    // The latest hunt year opens on hunts open today.
    expect(searches.at(-1)).toMatchObject({
      season: ['2026'],
      start_date: todayIso(),
      end_date: todayIso(),
      limit: 25,
      offset: 0,
    });
    expect(screen.getByText('Open now')).toBeInTheDocument();
    expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
  });

  it('switches to a quick date choice, or to any date, from the filters', async () => {
    const user = userEvent.setup();
    const router = renderAt('/');
    await screen.findByText('3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).getByRole('radio', { name: 'Open now' })).toBeChecked();

    await user.click(within(drawer).getByRole('radio', { name: 'This weekend' }));
    const weekend = dateWindow('weekend', todayIso());
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ start_date: weekend.start, end_date: weekend.end });
    });
    expect(router.state.location.search).toMatchObject({ when: 'weekend' });

    await user.click(within(drawer).getByRole('radio', { name: 'Any time' }));
    await waitFor(() => {
      expect(searches.at(-1)?.start_date).toBeUndefined();
    });
    expect(searches.at(-1)?.end_date).toBeUndefined();
  });

  it('searches from a start date with no end date', async () => {
    renderAt('/?when=dates&start_date=2026-10-01');
    expect(await screen.findByText('Open from Oct 1, 2026')).toBeInTheDocument();
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ start_date: '2026-10-01' });
    });
    expect(searches.at(-1)?.end_date).toBeUndefined();
  });

  it('older hunt years default to any date', async () => {
    renderAt('/?season=2025');
    await screen.findByText('3 hunts');
    expect(searches.at(-1)).toMatchObject({ season: ['2025'] });
    expect(searches.at(-1)?.start_date).toBeUndefined();
  });

  it('filters by animal from the filters drawer and keeps it in the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/');
    await screen.findByText('3 hunts');

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('combobox', { name: 'Animal' }));
    await user.click(await screen.findByRole('option', { name: 'Bear', hidden: true }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ animal: ['Bear'], season: ['2026'] });
    });
    expect(router.state.location.search).toMatchObject({ animal: ['Bear'] });
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
  });

  it('picks a whole animal group, which counts Deer for the rut filter', async () => {
    const user = userEvent.setup();
    const router = renderAt('/');
    await screen.findByText('3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).queryByRole('group', { name: 'Deer rut' })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('combobox', { name: 'Animal' }));
    await user.click(await screen.findByRole('option', { name: 'Big game (all)', hidden: true }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ animal_group: ['big-game'] });
    });
    expect(router.state.location.search).toMatchObject({ animal_group: ['big-game'] });
    expect(router.state.location.search).not.toHaveProperty('animal');
    expect(within(drawer).getByRole('group', { name: 'Deer rut' })).toBeInTheDocument();
    // The picker's pill and the active-filter chip (behind the drawer) name the group.
    expect(screen.getAllByText('Big game', { selector: '.mantine-Pill-label' })).toHaveLength(2);
  });

  it('hides specialty hunts unless picked, and adds the picked ones', async () => {
    const user = userEvent.setup();
    const router = renderAt('/');
    await screen.findByText('3 hunts');
    expect(searches.at(-1)).toMatchObject({ hide_specialty: true });
    expect(searches.at(-1)).not.toHaveProperty('specialty');

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    const specialty = within(drawer).getByRole('group', { name: 'Specialty' });
    await user.click(within(specialty).getByRole('checkbox', { name: 'Quota' }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ hide_specialty: true, specialty: ['Quota'] });
    });
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota'] });
    expect(screen.getByText('Also: Quota')).toBeInTheDocument();
  });

  it('offers the hidden specialty hunts when nothing else matches', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/hunts/search', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        searches.push(body);
        return HttpResponse.json(
          body.specialty ? huntPage([hunt(1, 'Deer')]) : huntPage([], { total: 0, hunt_total: 0, hidden_specialty: 4 }),
        );
      }),
    );
    const router = renderAt('/');
    expect(await screen.findByText(/4 quota, youth or other specialty hunts would match/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Include specialty hunts (4)' }));
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    // Every Specialty choice the year has, so nothing is reported as removed.
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota', 'Youth'] });
    expect(screen.queryByText(/so removed from your filters/)).not.toBeInTheDocument();
  });

  it('offers deer-only hunt specifics with Deer only', async () => {
    const user = userEvent.setup();
    renderAt('/?animal=%5B%22Bear%22%5D');
    await screen.findByText('1 hunt');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    const specifics = within(drawer).getByRole('group', { name: 'Hunt specifics' });
    expect(within(specifics).queryByRole('checkbox', { name: 'Bonus' })).not.toBeInTheDocument();
    expect(within(specifics).getByRole('checkbox', { name: 'Dog hunting' })).toBeInTheDocument();
  });

  it('drops deer-only specifics from a link without Deer', async () => {
    const router = renderAt('/?animal=%5B%22Bear%22%5D&specification=%5B%22Bonus%22%2C%22Dog%20Hunting%22%5D');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ specification: ['Dog Hunting'] });
    });
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ specification: ['Dog Hunting'] });
    });
  });

  it('opens an old link’s specialty tag as a Specialty pick', async () => {
    const router = renderAt('/?specification=%5B%22Quota%22%5D');
    await screen.findByText('Also: Quota');
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota'] });
    expect(router.state.location.search).not.toHaveProperty('specification');
  });

  it('switches between public land and statewide, keeping only the shared filters', async () => {
    const user = userEvent.setup();
    const router = renderAt(
      '/?animal=%5B%22Deer%22%5D&location_name=%5B%22Allatoona%20WMA%22%5D&county=%5B%22Bartow%22%5D',
    );
    await screen.findByText('1 hunt');
    expect(searches.at(-1)).toMatchObject({ scope: 'public', location_name: ['Allatoona WMA'], county: ['Bartow'] });
    expect(screen.getByText('Bartow County')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Public land' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Statewide' }));
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ scope: 'statewide', animal: ['Deer'] });
    });
    expect(searches.at(-1)?.location_name).toBeUndefined();
    expect(searches.at(-1)?.county).toBeUndefined();
    expect(router.state.location.search).toMatchObject({ scope: 'statewide', animal: ['Deer'] });
    expect(router.state.location.search).not.toHaveProperty('location_name');
    expect(router.state.location.search).not.toHaveProperty('county');

    // The statewide side has no distance filter (its hunts have no place to measure from).
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).getByRole('combobox', { name: 'Animal' })).toBeInTheDocument();
    expect(within(drawer).queryByText(/distance/i)).not.toBeInTheDocument();
  });

  it('opens a shared link with its filters, and drops values the year does not have', async () => {
    const router = renderAt('/?season=2024&animal=%5B%22Bear%22%2C%22Deer%22%5D');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ season: 2024, animal: ['Deer'] });
    });
    expect(await screen.findByText(/Not among 2024–2025 public land hunts/)).toHaveTextContent('Bear');
    expect(searches.at(-1)).toMatchObject({ season: ['2024'], animal: ['Deer'] });
  });

  it('shows the server message when the search fails', async () => {
    server.use(
      http.post('*/api/hunts/search', () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_FAILED',
              message: 'end_date must be on or after start_date',
              requestId: 'req-42',
            },
          },
          { status: 400 },
        ),
      ),
    );
    renderAt('/');
    expect(await screen.findByText('end_date must be on or after start_date')).toBeInTheDocument();
    expect(screen.getByText('Reference: req-42')).toBeInTheDocument();
  });
});

describe('SearchPage calendar', () => {
  const asked: Record<string, unknown>[] = [];
  const septemberEvents = [
    calendarEvent(),
    calendarEvent({ kind: 'close', animal: 'Bear', weapon_type: 'Firearms', areas: 2, names: ['A WMA', 'B WMA'] }),
    calendarEvent({ date: '2026-09-19', animal: 'Bear', areas: 2, names: ['Allatoona WMA', 'Paulding Forest WMA'] }),
  ];
  afterEach(() => {
    asked.length = 0;
  });

  it("lists a week's openings and closings by day, and links a group to its hunts", async () => {
    server.use(calendarHandler(septemberEvents, { undated: 4 }, asked));
    const user = userEvent.setup();
    const router = renderAt('/?view=calendar&on=2026-09-10&animal=%5B%22Deer%22%5D');
    const day = await screen.findByRole('region', { name: 'Sat, Sep 12' });
    expect(screen.getByRole('heading', { name: 'Sep 6 – 12, 2026' })).toBeInTheDocument();
    expect(within(day).getByText('Opens')).toBeInTheDocument();
    expect(within(day).getByText('Deer · Archery')).toBeInTheDocument();
    expect(within(day).getByText('at 138 areas')).toBeInTheDocument();
    expect(within(day).getByText('A WMA, B WMA')).toBeInTheDocument();
    expect(screen.getByText(/4 matching hunts without published dates are not on the calendar/)).toBeInTheDocument();
    // The calendar's days replace the search's dates; no list search runs.
    expect(asked.at(-1)).toMatchObject({ season: ['2026'], animal: ['Deer'], from: '2026-09-06', to: '2026-09-12' });
    expect(asked.at(-1)).not.toHaveProperty('start_date');
    expect(searches).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(await screen.findByRole('region', { name: 'Sat, Sep 19' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ on: '2026-09-17' });

    await user.click(screen.getByRole('link', { name: /Bear · Archery/ }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({
        view: 'list',
        when: 'dates',
        start_date: '2026-09-19',
        end_date: '2026-09-19',
        animal: ['Bear'],
        weapon: ['Archery'],
        location_name: ['Allatoona WMA', 'Paulding Forest WMA'],
      });
    });
  });

  it('shows only openings when asked, and offers the next opening when the week is empty', async () => {
    server.use(calendarHandler(septemberEvents, { next_open: '2026-09-12' }, asked));
    const user = userEvent.setup();
    const router = renderAt('/?view=calendar&on=2026-09-01');
    expect(await screen.findByText('Nothing opens or closes this week')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next opening: Sat, Sep 12' }));
    const day = await screen.findByRole('region', { name: 'Sat, Sep 12' });
    expect(within(day).getByText('Closes')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Opens' }));
    await waitFor(() => {
      expect(within(screen.getByRole('region', { name: 'Sat, Sep 12' })).queryByText('Closes')).not.toBeInTheDocument();
    });
    expect(router.state.location.search).toMatchObject({ on: '2026-09-12', events: 'open' });
  });

  describe('desktop', () => {
    const phone = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    beforeEach(() => {
      // Wide screen: min-width queries match (setup.ts matches max-width ones, a phone).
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

    it('shows a month grid, with "+N more" for a busy day', async () => {
      const busy = ['Duck', 'Coot', 'Merganser', 'Goose', 'Deer'].map((animal) =>
        calendarEvent({ date: '2026-11-21', animal, weapon_type: 'Shotgun', areas: 121 }),
      );
      server.use(calendarHandler(busy, {}, asked));
      const user = userEvent.setup();
      renderAt('/?view=calendar&on=2026-11-10');
      expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeInTheDocument();
      const cell = await screen.findByRole('cell', { name: 'Sat, Nov 21' });
      expect(asked.at(-1)).toMatchObject({ from: '2026-11-01', to: '2026-12-12' });
      expect(within(cell).getAllByRole('link')).toHaveLength(3);
      // The Date filter gives way to the calendar's own days.
      expect(screen.queryByRole('radio', { name: 'Open now' })).not.toBeInTheDocument();
      await user.click(within(cell).getByRole('button', { name: '2 more on Sat, Nov 21' }));
      const more = await screen.findByRole('region', { name: 'Sat, Nov 21', hidden: true });
      expect(within(more).getAllByRole('link', { hidden: true })).toHaveLength(5);
    });
  });
});

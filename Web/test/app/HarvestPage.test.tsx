import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, HuntSearchResponse } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useUiStore } from '../../src/state/ui';
import { meHandler } from '../msw/auth';
import { quickFiltersHandler } from '../msw/quickFilters';
import { harvestStat, harvestStatsHandler } from '../msw/harvest';
import { animalGroupsOf, huntPage } from '../msw/hunts';
import { IN_SEASON } from '../msw/season';

const bigTract = { publicLandId: null, publicLandName: null, locationType: null, locationName: 'Big Tract' };

const ROWS = [
  harvestStat({ id: 1, hunterNumber: 50, harvestedTotal: 10, huntIds: [11] }),
  harvestStat({
    id: 2,
    weaponType: 'Firearms',
    startDate: null,
    endDate: null,
    hunterNumber: 100,
    harvestedMale: 20,
    harvestedFemale: 10,
    harvestedTotal: 30,
    sourceHunt: 'Deer Firearms Either Sex',
    huntIds: [12],
  }),
  harvestStat({ id: 3, ...bigTract, hunterNumber: 0, harvestedMale: 0, harvestedFemale: 0, harvestedTotal: 0 }),
  harvestStat({
    id: 4,
    animal: 'Bear',
    harvestedMale: null,
    harvestedFemale: null,
    hunterNumber: 20,
    harvestedTotal: 2,
    sourceHunt: 'Bear Archery',
  }),
  harvestStat({ id: 5, seasonStartYear: 2024, hunterNumber: 40, harvestedTotal: 4 }),
  harvestStat({
    id: 6,
    seasonStartYear: 2024,
    weaponType: 'Firearms',
    startDate: null,
    endDate: null,
    hunterNumber: 100,
    harvestedTotal: 20,
  }),
  harvestStat({ id: 7, seasonStartYear: 2019, hunterNumber: 30, harvestedTotal: 3 }),
];

const options: FilterOptions = {
  seasons: [2024, 2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: ['Quota'],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: [],
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

const asked: (number | null)[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  harvestStatsHandler(ROWS, asked),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.post('*/api/hunts/search', () => {
    const response: HuntSearchResponse = huntPage([], { limit: 25 });
    return HttpResponse.json(response);
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  asked.length = 0;
  useUiStore.setState({ filtersHidden: false });
  localStorage.removeItem('ga-hunts-ui');
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

const cardOrder = (): string[] => screen.getAllByText(/^DNR: /).map((el) => el.textContent.replace('DNR: ', ''));

it.each(['/harvest?season=2019&animal=Bear', '/hunt/Georgia/harvest?season=2019&animal=Bear'])(
  'opens from %s',
  async (url) => {
    const router = renderAt(url);
    await waitFor(() => {
      expect(router.state.location.href).toBe('/hunt/georgia/harvest?season=2019&animal=Bear');
    });
  },
);

describe('HarvestPage (phone layout)', () => {
  it('opens on the latest season, deer, best success first, as reported', async () => {
    renderAt('/hunt/georgia/harvest');
    expect(await screen.findByText('3 results')).toBeInTheDocument();
    expect(asked).toEqual([null]);
    expect(screen.getByRole('combobox', { name: 'Harvest season' })).toHaveValue('2025–26');
    expect(cardOrder()).toEqual(['Deer Firearms Either Sex', 'Deer Archery Either Sex', 'Deer Archery Either Sex']);

    // Pooled totals: 40 deer by 150 check-ins.
    const totals = screen.getByLabelText('Totals');
    expect(within(totals).getByText('150')).toBeInTheDocument();
    expect(within(totals).getByText('40 deer')).toBeInTheDocument();
    expect(within(totals).getByText('27%')).toBeInTheDocument();

    expect(screen.getByText('Whole season')).toBeInTheDocument();
    expect(screen.getByText('Big Tract')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument(); // nobody hunted Big Tract
    expect(screen.getByText(/^0 hunters/)).toBeInTheDocument();
    // Public land rows lead to the area page's harvest; a place without one to its hunts in the search.
    expect(screen.getAllByRole('link', { name: 'Area page' })[0]).toHaveAttribute(
      'href',
      '/hunt/georgia/area/1-allatoona-wma?tab=harvest',
    );
    expect(screen.getByRole('link', { name: 'Hunts here this year' })).toHaveAttribute(
      'href',
      expect.stringContaining('location_name=%5B%22Big+Tract%22%5D'),
    );
  });

  it('marks statistics with no hunts only in seasons we have a booklet for', async () => {
    renderAt('/hunt/georgia/harvest');
    await screen.findByText('3 results');
    expect(screen.getAllByText('Not in our booklet')).toHaveLength(1); // Big Tract

    renderAt('/hunt/georgia/harvest?season=2019');
    expect(await screen.findByText('1 result')).toBeInTheDocument();
  });

  it('names the tab, and offers Try again with the reference when results fail to load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(
        '*/api/harvest-stats',
        () =>
          HttpResponse.json(
            { error: { code: 'INTERNAL', message: 'Something went wrong', requestId: 'req-42' } },
            { status: 500 },
          ),
        { once: true },
      ),
    );
    renderAt('/hunt/georgia/harvest');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not load harvest results')).toBeInTheDocument();
    expect(within(alert).getByText('Reference: req-42')).toBeInTheDocument();
    expect(document.title).toBe('Georgia WMA Harvest Results');

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('3 results')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('switches to bears, and says when a season has none', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/harvest?weapon=%5B%22Firearms%22%5D');
    await screen.findByText('1 result');

    await user.click(screen.getByRole('radio', { name: 'Bear' }));
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ animal: 'Bear' }); // deer filters dropped
    expect(within(screen.getByLabelText('Totals')).getByText('2 bears')).toBeInTheDocument();
    expect(screen.queryByText(/bucks/)).not.toBeInTheDocument();

    renderAt('/hunt/georgia/harvest?season=2019&animal=Bear');
    expect(await screen.findByText('No bear figures for 2019–2020')).toBeInTheDocument();
  });

  it('offers the latest season when one has no results yet', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/harvest?season=2026&compare=2024');
    expect(await screen.findByText('No results for 2026–2027 yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show 2025–2026' }));
    expect(await screen.findByText('3 results')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({});
  });

  it('compares totals over the areas both seasons report', async () => {
    renderAt('/hunt/georgia/harvest?compare=2024');
    await screen.findByText('3 results');
    const totals = screen.getByLabelText('Totals');
    // Allatoona only (Big Tract isn't in 2024): 150 check-ins and 40 deer against 140 and 24.
    expect(await within(totals).findByText('▲ 67%')).toBeInTheDocument();
    expect(within(totals).getByText('▲ 7%')).toBeInTheDocument();
    expect(within(totals).getByText('▲ 10 pts')).toBeInTheDocument();
    expect(within(totals).getByText('Changes compare the same 1 areas in 2024–25.')).toBeInTheDocument();
    expect(screen.getByText('Compared with 2024–25')).toBeInTheDocument();
  });

  it('sorts from the results header and filters from the drawer', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/harvest');
    await screen.findByText('3 results');

    await user.click(screen.getByRole('combobox', { name: 'Sort by' }));
    await user.click(await screen.findByRole('option', { name: 'Area A–Z', hidden: true }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'area' });
    });
    expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('combobox', { name: 'Weapon' }));
    await user.click(await screen.findByRole('option', { name: 'Archery', hidden: true }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'area', weapon: ['Archery'] });
    });
    expect(within(drawer).getByRole('button', { name: 'Show 2 results' })).toBeInTheDocument();
  });
});

describe('moving between the search and harvest results', () => {
  it('opens the season before the hunt year with the same animal and weapons, and goes back', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?animal=%5B%22Bear%22%5D&weapon=%5B%22Archery%22%5D&when=any');
    await screen.findByText('0 hunts');

    await user.click(screen.getByRole('radio', { name: 'Harvest' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/hunt/georgia/harvest');
    });
    expect(router.state.location.search).toEqual({ season: 2025, animal: 'Bear', weapon: ['Archery'] });
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Harvest' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Statewide' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/hunt/georgia');
    });
    expect(router.state.location.search).toEqual({ scope: 'statewide', animal: ['Bear'], weapon: ['Archery'] });
  });
});

describe('HarvestPage (desktop layout)', () => {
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

  it('shows a sortable table: bucks and does for deer, one total for bears', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/harvest');
    const table = await screen.findByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Area', 'Hunt', 'Dates', 'Hunters', 'Bucks', 'Does', 'Total', 'Success']);
    expect(within(table).getByRole('columnheader', { name: 'Success' })).toHaveAttribute('aria-sort', 'descending');

    await user.click(within(table).getByRole('button', { name: 'Hunters' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: '-hunters' });
    });
    await user.click(within(table).getByRole('button', { name: 'Hunters' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'hunters' });
    });

    await user.click(screen.getByRole('radio', { name: 'Bear' }));
    await waitFor(() => {
      expect(within(screen.getByRole('table')).queryByRole('columnheader', { name: 'Bucks' })).not.toBeInTheDocument();
    });
    expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'Bears' })).toBeInTheDocument();
  });

  it('surfaces compareStats errors with Try again while keeping the primary season visible', async () => {
    const user = userEvent.setup();
    let failCompare = true;
    server.use(
      http.get('*/api/harvest-stats', ({ request }) => {
        const season = new URL(request.url).searchParams.get('season');
        if (season === '2024' && failCompare) {
          failCompare = false;
          return HttpResponse.json({ error: { code: 'INTERNAL', message: 'Compare failed' } }, { status: 500 });
        }
        const num = season === '2024' ? 2024 : 2025;
        return HttpResponse.json({
          season: num,
          seasons: [2024, 2025],
          stats: ROWS.filter((r) => r.seasonStartYear === num),
        });
      }),
    );
    renderAt('/hunt/georgia/harvest?compare=2024');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not load comparison season')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('hides and restores the desktop filters sidebar and remembers it', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia/harvest');

    expect(await screen.findByRole('navigation', { name: 'Filters' })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'filters-panel');

    await user.click(toggle);
    await waitFor(() => {
      expect(screen.queryByRole('navigation', { name: 'Filters' })).not.toBeInTheDocument();
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(useUiStore.getState().filtersHidden).toBe(true);
    expect(localStorage.getItem('ga-hunts-ui')).toContain('"filtersHidden":true');

    await user.click(toggle);
    expect(await screen.findByRole('navigation', { name: 'Filters' })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});

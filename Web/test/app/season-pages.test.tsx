/** The season pages in the app: `/hunt/georgia/seasons` and one animal's. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, SeasonArea, SeasonDays, SeasonPageDto } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { nextCountyMapChoice } from '../../src/state/countyMap';
import { meHandler } from '../msw/auth';
import { animalGroupsOf, ANY_SEARCH, huntPage, searchAnswer } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { SEASON_2026 } from '../msw/season';

const OPTIONS: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: [],
  animals: ['Deer', 'Turkey'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-14', max: '2027-05-31' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...SEASON_2026,
  quickFilters: QUICK_FILTERS,
  publicLands: [],
  animalGroups: animalGroupsOf(['Deer', 'Turkey']),
};

const days = (from: string, to: string, more: Partial<SeasonDays> = {}): SeasonDays => ({
  from,
  to,
  undated: null,
  rules: [],
  varies: false,
  ...more,
});

const area = (id: number, name: string, areaDays: SeasonDays[]): SeasonArea => ({
  id,
  name,
  counties: ['Bartow'],
  lines: [{ animal: 'Deer', weapon: 'Archery', place: '', days: areaDays, notes: [] }],
});

const DEER: SeasonPageDto = {
  key: 'deer',
  season: 2026,
  summary: {
    current: [
      { text: 'Deer season runs ', strong: false },
      { text: 'September 12, 2026 to January 10, 2027', strong: true },
    ],
    ended: [{ text: 'Deer season ran September 12, 2026 to January 10, 2027', strong: false }],
  },
  zones: {
    weapons: ['Archery', 'Firearms'],
    rows: [
      {
        zone: 'Magenta',
        cells: [
          [days('2026-09-12', '2027-01-10')],
          [days('2026-10-17', '2027-01-10', { varies: true }), days('2027-01-11', '2027-01-15', { rules: ['Quota'] })],
        ],
        notes: [],
      },
    ],
    notes: ['See the county list'],
  },
  statewide: [],
  areas: [
    area(7, 'Allatoona WMA', [days('2026-09-12', '2026-10-01', { varies: true })]),
    ...Array.from({ length: 24 }, (_, i) =>
      area(100 + i, `Area ${String(i + 1)}`, [days('2026-11-01', '2026-11-05', { rules: ['Buck Only'] })]),
    ),
  ],
};

/** Hunt years the page asked for. */
const asked: (string | null)[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(OPTIONS)),
  http.get('*/api/seasons', () => HttpResponse.json({ areas: [{ id: 7, name: 'Allatoona WMA' }] })),
  http.get('*/api/seasons/:animal', ({ request }) => {
    const season = new URL(request.url).searchParams.get('season');
    asked.push(season);
    return HttpResponse.json({ page: { ...DEER, season: season === null ? 2026 : Number(season) } });
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-20T10:00:00'));
});
afterEach(() => {
  server.resetHandlers();
  asked.length = 0;
  vi.useRealTimers();
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

const heading = (name: string): Promise<HTMLElement> => screen.findByRole('heading', { name });

/** What a link's address searches for. */
const searchOf = (link: HTMLElement): URLSearchParams =>
  new URL(link.getAttribute('href') ?? '', 'http://x').searchParams;

describe('an animal’s season page', () => {
  it('answers when the season is, and names the page', async () => {
    renderAt('/hunt/georgia/seasons/deer');
    await heading('Georgia deer season 2026–27');
    expect(screen.getByText('September 12, 2026 to January 10, 2027')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.title).toBe('Georgia Deer Season 2026–27: Dates by WMA');
    expect(screen.queryByText('The 2026–27 season has ended')).not.toBeInTheDocument();
    expect(asked).toEqual([null]);
  });

  it('opens the search with the animal set', async () => {
    renderAt('/hunt/georgia/seasons/deer');
    const map = searchOf(await screen.findByRole('link', { name: 'See deer hunts on the map' }));
    expect(map.get('animal')).toBe('["Deer"]');
    expect(map.get('when')).toBe('any');
    expect(searchOf(screen.getByRole('link', { name: 'Hunts near me' })).get('animal')).toBe('["Deer"]');
  });

  it('says why "Hunts near me" found no place, though the search has taken this page’s place by then', async () => {
    server.use(
      http.post(ANY_SEARCH, ({ request }) => HttpResponse.json(searchAnswer(request, huntPage([], { limit: 25 })))),
    );
    let refuse = (): void => undefined;
    const geolocation = {
      getCurrentPosition: (_found: unknown, failed: (error: unknown) => void) => {
        refuse = () => {
          failed({ code: 1, PERMISSION_DENIED: 1, TIMEOUT: 3 });
        };
      },
    };
    Object.defineProperty(navigator, 'geolocation', { value: geolocation, configurable: true });
    try {
      const router = renderAt('/hunt/georgia/seasons/deer');
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
      await user.click(await screen.findByRole('link', { name: 'Hunts near me' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/hunt/georgia');
      });
      await waitFor(() => {
        expect(screen.queryByRole('link', { name: 'Hunts near me' })).not.toBeInTheDocument();
      });
      act(refuse);
      expect(await screen.findByText(/^Location permission was denied/)).toBeInTheDocument();
      // Never in the address, whatever the phone says.
      expect(router.state.location.href).not.toMatch(/near|lat/);
    } finally {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
  });

  it('names a tract once over its weapons, and not at all when it is the area itself', async () => {
    const line = (weapon: string, place: string): SeasonArea['lines'][number] => ({
      animal: 'Deer',
      weapon,
      place,
      days: [days('2026-11-01', '2026-11-05')],
      notes: [],
    });
    const swamp = 'Buffalo Swamp Tract';
    server.use(
      http.get('*/api/seasons/:animal', () =>
        HttpResponse.json({
          page: {
            ...DEER,
            areas: [
              {
                ...area(9, 'Altamaha WMA', []),
                lines: [line('Archery', 'Altamaha WMA'), line('Archery', swamp), line('Firearms', swamp)],
              },
            ],
          },
        }),
      ),
    );
    renderAt('/hunt/georgia/seasons/deer');
    const areas = within(await screen.findByRole('region', { name: 'Dates by area' }));
    expect(areas.getAllByText(swamp)).toHaveLength(1);
    expect(areas.getAllByText('Altamaha WMA')).toHaveLength(1);
    expect(areas.getAllByText(/Archery/)).toHaveLength(2);
    expect(areas.getAllByText(/Firearms/)).toHaveLength(1);
  });

  it('opens the county map on the rut', async () => {
    renderAt('/hunt/georgia/seasons/deer');
    const rut = await screen.findByRole('link', { name: 'Rut dates by county' });
    expect(searchOf(rut).get('scope')).toBe('statewide');
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) }).click(rut);
    expect(nextCountyMapChoice()).toBe('rut');
  });

  it('gives each zone its days, and says where rules differ instead of merging them', async () => {
    renderAt('/hunt/georgia/seasons/deer');
    const zones = within(await screen.findByRole('region', { name: 'Dates by zone' }));
    expect(zones.getByText('Magenta Zone')).toBeInTheDocument();
    expect(zones.getByText('rules differ')).toBeInTheDocument();
    expect(zones.getByText('Quota')).toBeInTheDocument();
    expect(zones.getByText('See the county list')).toBeInTheDocument();
  });

  it('lists the areas, the first ones until asked for all, and links rules that differ to the hunts', async () => {
    renderAt('/hunt/georgia/seasons/deer');
    const areas = within(await screen.findByRole('region', { name: 'Dates by area' }));
    expect(areas.getByRole('link', { name: 'Allatoona WMA' })).toHaveAttribute(
      'href',
      '/hunt/georgia/area/7-allatoona-wma',
    );
    const differ = searchOf(areas.getByRole('link', { name: 'rules differ at Allatoona WMA: see the hunts' }));
    expect(differ.get('animal')).toBe('["Deer"]');
    expect(areas.queryByRole('link', { name: 'Area 24' })).not.toBeInTheDocument();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await user.click(areas.getByRole('button', { name: 'Show all 25 areas' }));
    expect(areas.getByRole('link', { name: 'Area 24' })).toBeInTheDocument();
  });

  it('says a season that is over has ended', async () => {
    vi.setSystemTime(new Date('2027-07-15T10:00:00'));
    renderAt('/hunt/georgia/seasons/deer');
    expect(await screen.findByText('The 2026–27 season has ended')).toBeInTheDocument();
    expect(screen.getByText(/^Deer season ran/)).toBeInTheDocument();
  });

  it('keeps an older hunt year in its links', async () => {
    renderAt('/hunt/georgia/seasons/deer?season=2025');
    await heading('Georgia deer season 2025–26');
    expect(asked).toEqual(['2025']);
    expect(screen.getByText(/^Deer season ran/)).toBeInTheDocument();
    expect(searchOf(screen.getByRole('link', { name: 'See deer hunts on the map' })).get('season')).toBe('2025');
    expect(searchOf(screen.getByRole('link', { name: 'Allatoona WMA' })).get('season')).toBe('2025');
  });

  it('says when an animal has no page', async () => {
    renderAt('/hunt/georgia/seasons/unicorn');
    expect(await screen.findByText('We have no season page for that animal')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Seasons by animal' })).toHaveAttribute('href', '/hunt/georgia/seasons');
    expect(asked).toEqual([]);
  });
});

describe('the list of seasons', () => {
  it('links to every animal and every area', async () => {
    renderAt('/hunt/georgia/seasons');
    await heading('Georgia hunting seasons by animal 2026–27');
    const animals = within(screen.getByRole('list', { name: 'Animals' })).getAllByRole('link');
    expect(animals.map((a) => a.textContent)).toEqual([
      'Deer',
      'Turkey',
      'Bear',
      'Dove',
      'Ducks',
      'Quail',
      'Rabbit',
      'Squirrel',
      'Feral hog',
    ]);
    expect(animals[8]).toHaveAttribute('href', '/hunt/georgia/seasons/feral-hog');
    expect(await screen.findByRole('link', { name: 'Allatoona WMA' })).toBeInTheDocument();
  });
});

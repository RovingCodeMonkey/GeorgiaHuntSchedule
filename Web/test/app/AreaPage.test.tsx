import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, HarvestStatsResponse, HuntSearchResponse, PublicLandDto } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { captureDownloads, icsEvents } from '../download';
import { INVITE_CONFIG, meHandler } from '../msw/auth';
import { bookletHandlers, LISTING } from '../msw/booklet';
import { areaPageLink } from '../../src/app/addresses';
import type AreaMap from '../../src/components/area/AreaMap';
import { harvestStat } from '../msw/harvest';
import { animalGroupsOf, huntDto, huntPage } from '../msw/hunts';
import { IN_SEASON } from '../msw/season';

// MapLibre needs WebGL, which jsdom lacks; the map itself is covered by e2e. Expose expand toggle for dialog/scroll-lock tests.
vi.mock('../../src/components/area/AreaMap', () => ({
  default: ({ expanded, onToggleExpand }: Pick<ComponentProps<typeof AreaMap>, 'expanded' | 'onToggleExpand'>) => (
    <div>
      Area map
      {onToggleExpand && (
        <button type="button" onClick={onToggleExpand}>
          {expanded ? 'Exit full-screen map' : 'Expand map'}
        </button>
      )}
    </div>
  ),
}));

const LAND: PublicLandDto = {
  id: 1,
  name: 'Cedar Creek WMA',
  locationType: 'WMA',
  counties: ['Jasper', 'Jones', 'Putnam'],
  zones: [],
  point: { lat: 33.2, lon: -83.5 },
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
  access: { lat: 33.2, lon: -83.5 },
};

const HUNTS = [
  huntDto({
    id: 1,
    location_name: 'Cedar Creek WMA',
    weapon_type: 'Firearms',
    start_date: '2026-11-30',
    end_date: '2026-12-13',
    specifications: ['Buck Only'],
    bag_limit_notes: 'Bucks must have 4 points on one side.',
    source_page: 37,
  }),
  huntDto({
    id: 2,
    location_name: 'Cedar Creek WMA',
    start_date: '2026-12-14',
    end_date: '2027-01-01',
    source_page: 37,
  }),
  huntDto({
    id: 3,
    location_name: 'Cedar Creek WMA (Sub-area)',
    animal: 'Squirrel',
    weapon_type: 'All Legal Weapons',
    start_date: null,
    end_date: null,
    source_page: 38,
  }),
];

const STATS = [
  harvestStat({
    seasonStartYear: 2025,
    publicLandName: 'Cedar Creek WMA',
    hunterNumber: 412,
    harvestedMale: 58,
    harvestedFemale: 0,
    harvestedTotal: 58,
  }),
  harvestStat({
    seasonStartYear: 2023,
    publicLandName: 'Cedar Creek WMA',
    hunterNumber: 300,
    harvestedMale: 20,
    harvestedFemale: 10,
    harvestedTotal: 30,
  }),
];

const options: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Cedar Creek WMA'],
  animals: ['Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: ['Buck Only'],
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
  publicLands: [{ id: 1, name: 'Cedar Creek WMA' }],
  animalGroups: animalGroupsOf(['Deer']),
};

/** Search bodies and harvest queries the page sent. */
const searches: Record<string, unknown>[] = [];
const harvestQueries: URLSearchParams[] = [];

const server = setupServer(
  meHandler(),
  ...bookletHandlers(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.get('*/api/public-lands/:id', ({ params }) =>
    params.id === '1'
      ? HttpResponse.json(LAND)
      : HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'No public land', requestId: 'r1' } },
          { status: 404 },
        ),
  ),
  http.post('*/api/hunts/search', async ({ request }) => {
    const sent = (await request.json()) as Record<string, unknown>;
    searches.push(sent);
    // The feral hog section's own search (animal set) finds none unless a test says otherwise.
    const body: HuntSearchResponse = huntPage('animal' in sent ? [] : HUNTS, { limit: 1000 });
    return HttpResponse.json(body);
  }),
  http.get('*/api/harvest-stats', ({ request }) => {
    const params = new URL(request.url).searchParams;
    harvestQueries.push(params);
    const body: HarvestStatsResponse = {
      season: 2025,
      seasons: [2023, 2024, 2025],
      stats: params.has('public_land') ? STATS : [],
    };
    return HttpResponse.json(body);
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T10:00:00'));
});
afterEach(() => {
  server.resetHandlers();
  searches.length = 0;
  harvestQueries.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

/** Holds an answer back until the test opens it. */
function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    opened,
    open: () => {
      open();
    },
  };
}

describe('AreaPage (phone layout)', () => {
  it("shows the land and this year's seasons around today", async () => {
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' })).toBeInTheDocument();
    expect(screen.getByText('Jasper, Jones and Putnam counties')).toBeInTheDocument();
    expect(await screen.findByText('3 seasons in 2026–2027 · Booklet pages 37–38')).toBeInTheDocument();
    expect(searches.find((s) => !('animal' in s))).toEqual({
      season: ['2026'],
      public_land: ['1'],
      sort: ['start_date'],
      limit: 1000,
      offset: 0,
    });

    expect(screen.getByRole('link', { name: 'Directions' })).toHaveAttribute(
      'href',
      'https://www.google.com/maps/dir/?api=1&destination=33.20000,-83.50000',
    );
    expect(screen.getByRole('link', { name: 'Hunts in the search' })).toHaveAttribute(
      'href',
      expect.stringContaining('public_land=%5B1%5D'),
    );
    expect(screen.queryByRole('group', { name: 'Georgia DNR lists:' })).not.toBeInTheDocument();

    const open = screen.getByRole('region', { name: 'Open now · Fri Dec 4' });
    expect(within(open).getByText('Deer · Firearms')).toBeInTheDocument(); // a hunt card
    expect(within(open).queryByRole('link', { name: 'Area page' })).not.toBeInTheDocument(); // not to itself
    const coming = screen.getByRole('region', { name: 'Coming up' });
    expect(within(coming).getByText('Deer · Archery')).toBeInTheDocument();
    const undated = screen.getByRole('region', { name: 'Dates not published' });
    expect(within(undated).getByText(/Squirrel · All Legal Weapons/)).toBeInTheDocument();
    expect(within(undated).getByText(/Cedar Creek WMA \(Sub-area\)/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All 3 seasons in 2026–27 in the search' })).toBeInTheDocument();
    // The timeline shows on phones too, each row's name above its bar (few rows: none folded away).
    expect(screen.getByRole('heading', { name: /^Seasons, / })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Show all \d+ rows$/ })).not.toBeInTheDocument();
  });

  it('shows the deer rut per part of the area, only for a land with rut data', async () => {
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          rut: {
            parts: [
              { peak_start: '10-27', counties: ['Jasper', 'Putnam'], low_sample: false },
              { peak_start: '11-03', counties: ['Jones'], low_sample: true },
            ],
          },
        } satisfies PublicLandDto),
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const panel = await screen.findByRole('region', { name: 'Deer rut' });
    const table = within(panel).getByRole('table', { name: 'Stage dates' });
    expect(within(table).getByRole('columnheader', { name: 'Jasper, Putnam Co.' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: /^Jones Co\.\s*Less certain$/ })).toBeInTheDocument();
    const peak = within(table).getByRole('row', { name: /Peak breeding/ });
    expect(
      within(peak)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Peak breeding', 'Oct 27 – Nov 9', 'Nov 3–16']);
    // Each band says its part, stage and dates.
    expect(within(panel).getByRole('button', { name: 'Jones Co., Post-rut: Nov 17–30' })).toBeInTheDocument();
    expect(within(panel).getByText(/Peak breeding starts between Oct 27 and Nov 3\./)).toBeInTheDocument();
  });

  it("lists DNR's facilities and links for the property, and nothing without them", async () => {
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          dnrInfo: {
            camping: true,
            ada: false,
            boat_ramp: true,
            dnr_url: 'https://georgiawildlife.com/cedar-creek-wma',
            lodging_url: null,
            source_names: ['CEDAR CREEK WMA'],
          },
        } satisfies PublicLandDto),
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const dnr = await screen.findByRole('group', { name: 'Georgia DNR lists:' });
    expect(within(dnr).getByText('Camping')).toBeInTheDocument();
    expect(within(dnr).getByText('Boat ramp')).toBeInTheDocument();
    expect(within(dnr).queryByText('ADA access')).not.toBeInTheDocument();
    expect(within(dnr).getByRole('link', { name: 'DNR page' })).toHaveAttribute(
      'href',
      'https://georgiawildlife.com/cedar-creek-wma',
    );
    expect(within(dnr).queryByRole('link', { name: 'Nearby lodging' })).not.toBeInTheDocument();
  });

  it('gives a Corps lake’s permit, the hunts its rules allow and its rules, and nothing elsewhere', async () => {
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          name: 'Allatoona Lake (USACE)',
          locationType: 'Federal Land',
          corps: {
            key: 'allatoona',
            name: 'Allatoona Lake',
            phone: '678-721-6700',
            url: 'https://www.sam.usace.army.mil/allatoona',
            permit: { needed: 'yes', text: '$25 a season.', url: 'https://www.recreation.gov/permits/5161616' },
            rules: ['Only in the designated hunting areas.'],
            as_of: '2026-12-15',
            hunts: [{ animal: 'Feral Hog', weapon: 'Archery', during: 'Deer', note: 'With a deer permit' }],
          },
        } satisfies PublicLandDto),
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const panel = await screen.findByRole('region', { name: 'Allatoona Lake: US Army Corps of Engineers' });
    expect(within(panel).getByText('You need the project’s hunting permit. $25 a season.')).toBeInTheDocument();
    expect(within(panel).getByText(/Feral Hog: archery only, during deer season/)).toBeInTheDocument();
    expect(within(panel).getByText('Only in the designated hunting areas.')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: '678-721-6700' })).toHaveAttribute('href', 'tel:678-721-6700');
    expect(within(panel).getByText('Rules as of Dec 15, 2026')).toBeInTheDocument();
  });

  it('has no Corps panel away from a Corps lake', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' });
    expect(screen.queryByRole('region', { name: /US Army Corps of Engineers/ })).not.toBeInTheDocument();
  });

  it("names DNR's marked areas on the map by kind, and says the booklet's rules apply", async () => {
    const square = {
      type: 'MultiPolygon' as const,
      coordinates: [
        [
          [
            [-83.5, 33.2],
            [-83.4, 33.2],
            [-83.4, 33.3],
            [-83.5, 33.2],
          ],
        ],
      ],
    };
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          areas: [
            { name: 'Lake', designation: 'No Hunting Zone', kind: 'no-hunting', geometry: square },
            { name: null, designation: 'Archery Deer', kind: 'archery', geometry: square },
            { name: 'Range', designation: 'Out Area', kind: 'no-hunting', geometry: square },
          ],
        } satisfies PublicLandDto),
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const legend = await screen.findByRole('region', { name: 'Marked areas on the map' });
    expect(within(legend).getByText(': No Hunting Zone, Out Area')).toBeInTheDocument();
    expect(within(legend).getByText('Archery only')).toBeInTheDocument();
    expect(within(legend).getByText(/booklet’s rules for this area apply/)).toBeInTheDocument();
  });

  it('shows no area legend without marked areas', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByText(/Jasper, Jones/);
    expect(screen.queryByRole('region', { name: 'Marked areas on the map' })).not.toBeInTheDocument();
  });

  it('warns of the CWD Management Area at a land with deer hunts there', async () => {
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({ ...LAND, notices: [{ kind: 'cwd', counties: ['Jones'] }] } satisfies PublicLandDto),
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('CWD area')).toBeInTheDocument();
    expect(
      within(alert).getByText(
        /^Part of this area is in Georgia's Chronic Wasting Disease Management Area \(Jones County\)/,
      ),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: /DNR's CWD rules/ })).toHaveAttribute(
      'href',
      'https://georgiawildlife.com/CWD',
    );
  });

  it('marks a land with feral hogs and lists its hog hunts in their own collapsed section', async () => {
    const hog = huntDto({
      id: 40,
      location_name: 'Cedar Creek WMA',
      animal: 'Feral Hog',
      weapon_type: 'Archery',
      start_date: '2026-09-12',
      end_date: '2026-10-09',
      specifications: [],
      hog_rule: {
        seasons: [{ animal: 'Deer', weapon_type: 'Archery', start_date: '2026-09-12', end_date: '2026-10-09' }],
      },
    });
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          feralHogs: { status: 'yes', animal: 'Feral Hog', sections_without: ['Cedar Creek WMA (Sub-area)'] },
        } satisfies PublicLandDto),
      ),
      http.post('*/api/hunts/search', async ({ request }) => {
        const sent = (await request.json()) as Record<string, unknown>;
        searches.push(sent);
        return HttpResponse.json(huntPage('animal' in sent ? [hog] : HUNTS, { limit: 1000 }));
      }),
    );
    const user = userEvent.setup();
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByText('Feral hogs', { selector: '.mantine-Badge-label' })).toBeInTheDocument();
    const section = await screen.findByRole('region', { name: 'Feral hogs · 1 hunt' });
    expect(searches.find((s) => 'animal' in s)).toEqual({
      season: ['2026'],
      public_land: ['1'],
      animal: ['Feral Hog'],
      sort: ['start_date'],
      limit: 1000,
      offset: 0,
    });
    // Collapsed until asked.
    const toggle = within(section).getByRole('button', { name: 'Feral hogs · 1 hunt' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => {
      expect(within(section).getByText('During deer archery season')).toBeVisible();
      expect(within(section).getByText('Not in Cedar Creek WMA (Sub-area).')).toBeVisible();
    });
    expect(within(section).getByRole('link', { name: 'Feral hog hunts here in the search' })).toHaveAttribute(
      'href',
      expect.stringContaining('animal=%5B%22Feral+Hog%22%5D'),
    );
  });

  it('adds the seasons’ openings to a calendar file, leaving out undated seasons and rule-made hog hunts', async () => {
    const saved = captureDownloads();
    const hog = huntDto({
      id: 40,
      location_name: 'Cedar Creek WMA',
      animal: 'Feral Hog',
      start_date: '2026-09-12',
      end_date: '2026-10-09',
      hog_rule: {
        seasons: [{ animal: 'Deer', weapon_type: 'Archery', start_date: '2026-09-12', end_date: '2026-10-09' }],
      },
    });
    server.use(
      http.post('*/api/hunts/search', async ({ request }) => {
        const sent = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(huntPage('animal' in sent ? [hog] : HUNTS, { limit: 1000 }));
      }),
    );
    const user = userEvent.setup();
    renderAt('/hunt/georgia/area/1');
    const button = await screen.findByRole('button', { name: 'Add to my calendar' });
    expect(screen.getByText('2 openings · 1 season without published dates left out')).toBeInTheDocument();
    await user.click(button);

    expect(saved.map((f) => [f.name, f.type])).toEqual([
      ['cedar-creek-wma-2026-27.ics', 'text/calendar;charset=utf-8'],
    ]);
    const events = icsEvents(await (saved[0]?.text() ?? Promise.resolve('')));
    expect(events.map((e) => [e.SUMMARY, e['DTSTART;VALUE=DATE'], e['DTEND;VALUE=DATE'], e.UID])).toEqual([
      ['Deer · Firearms opens: Cedar Creek WMA', '20261130', '20261201', 'hunt-1-opens@calendar.ga-hunts'],
      ['Deer · Archery opens: Cedar Creek WMA', '20261214', '20261215', 'hunt-2-opens@calendar.ga-hunts'],
    ]);
    expect(events[0]?.DESCRIPTION).toContain('Bucks must have 4 points on one side.');
    expect(events[0]?.DESCRIPTION).toContain('Georgia DNR regulations booklet\\, PDF page 37');
    vi.restoreAllMocks();
  });

  it('says when the land is an archery-only area', async () => {
    const archery = HUNTS.map((h) => ({ ...h, weapon_type: 'Archery', specifications: ['Archery Only Area'] }));
    server.use(
      http.post('*/api/hunts/search', async ({ request }) => {
        const sent = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(huntPage('animal' in sent ? [] : archery, { limit: 1000 }));
      }),
    );
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByText('Archery equipment only for its seasons marked "Archery only area".')).toBeVisible();
    expect(screen.getAllByText('Archery only area', { selector: '.mantine-Badge-label' }).length).toBeGreaterThan(0);
  });

  it('says nothing about archery at a land without archery-only hunts', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByText(/^3 seasons in/);
    expect(screen.queryByText(/^Archery equipment only/)).not.toBeInTheDocument();
  });

  it('has no feral hog section at a land without hogs or hog hunts', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByText(/^3 seasons in/);
    await waitFor(() => {
      expect(searches.some((s) => 'animal' in s)).toBe(true);
    });
    expect(screen.queryByRole('region', { name: /^Feral hogs/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Feral hogs')).not.toBeInTheDocument();
  });

  it('has no rut panel without rut data', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByRole('tab', { name: 'Seasons', selected: true });
    await screen.findByText(/^3 seasons in/);
    expect(screen.queryByRole('region', { name: 'Deer rut' })).not.toBeInTheDocument();
  });

  it('shows the harvest by season, loading it only on its tab', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/area/1');
    await screen.findByText('3 seasons in 2026–2027 · Booklet pages 37–38');
    expect(harvestQueries).toHaveLength(0);

    await user.click(screen.getByRole('tab', { name: 'Harvest' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'harvest' });
    });
    const trend = await screen.findByRole('region', { name: 'Deer harvest by season' });
    const rows = within(trend).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      'SeasonCheck-insDeerBucks · doesSuccess',
      '2025–264125858 bucks · 0 does14%',
      '2024–25No figures',
      '2023–243003020 bucks · 10 does10%',
    ]);
    expect(harvestQueries.at(-1)?.getAll('season')).toEqual(['2023', '2024', '2025']);
    expect(harvestQueries.at(-1)?.get('public_land')).toBe('1');

    const latest = screen.getByRole('region', { name: '2025–26 hunts' });
    expect(within(latest).getByText('DNR: Deer Archery Either Sex')).toBeInTheDocument();
    expect(within(latest).getByRole('link', { name: 'In harvest results' })).toHaveAttribute(
      'href',
      '/hunt/georgia/harvest?season=2025&public_land=%5B1%5D',
    );
  });

  it("lists the booklet's notes once each", async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia/area/1?tab=notes');
    expect(await screen.findByText('Bucks must have 4 points on one side.')).toBeInTheDocument();
    expect(screen.getByText('Deer · Firearms')).toBeInTheDocument();
    expect(screen.getByText(/booklet pages 37–38/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Seasons' }));
    expect(await screen.findByRole('region', { name: 'Coming up' })).toBeInTheDocument();
  });

  it("shows the booklet's own listings when the year has them", async () => {
    server.use(...bookletHandlers({}, { 1: { season: 2026, file: 'booklet.pdf', excerpts: [LISTING] } }));
    renderAt('/hunt/georgia/area/1?tab=notes');
    expect(await screen.findByText('ALLATOONA WMA')).toBeInTheDocument();
    expect(
      screen.getByText(/As printed in the 2026–2027 booklet of hunting regulations, pages 30–31/),
    ).toBeInTheDocument();
    // Directions show in place on the area page, and the notes list gives way to the listing.
    expect(screen.getByText(/From Cartersville/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Directions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Bucks must have 4 points on one side.')).not.toBeInTheDocument();
  });

  it('opens the latest hunt year for a year without a booklet', async () => {
    renderAt('/hunt/georgia/area/1?season=1999');
    expect(await screen.findByText('3 seasons in 2026–2027 · Booklet pages 37–38')).toBeInTheDocument();
    expect(new Set(searches.map((s) => String(s.season)))).toEqual(new Set(['2026'])); // never asked for 1999
    expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27');
  });

  it.each([
    ['from before /hunt/georgia', '/area/1?season=2025&tab=notes#top'],
    ['without a name', '/hunt/georgia/area/1?season=2025&tab=notes#top'],
    ['with an outdated name', '/hunt/georgia/area/1-old-creek-wma?season=2025&tab=notes#top'],
  ])('corrects an address %s, keeping its query and hash', async (_, url) => {
    const router = renderAt(url);
    await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' });
    await waitFor(() => {
      expect(router.state.location.href).toBe('/hunt/georgia/area/1-cedar-creek-wma?season=2025&tab=notes#top');
    });
    expect(router.history.length).toBe(1); // replaced, so Back doesn't land on it again
  });

  it('does not pull someone back who left before the area loaded', async () => {
    const land = gate();
    const me = gate();
    server.use(
      http.get('*/api/public-lands/:id', async () => {
        await land.opened;
        return HttpResponse.json(LAND);
      }),
      http.get('*/api/me', async () => {
        await me.opened;
        return HttpResponse.json({ config: INVITE_CONFIG, user: null });
      }),
    );
    const router = renderAt('/hunt/georgia/area/1');
    await screen.findByRole('tab', { name: 'Seasons' });
    // The account page waits for the sign-in check, so the area page is still up when its land arrives.
    void router.navigate({ to: '/account' });
    land.open();
    await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' });
    me.open();
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ redirect: '/account' });
  });

  it('names the tab after the area', async () => {
    renderAt('/hunt/georgia/area/1');
    await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' });
    await waitFor(() => {
      expect(document.title).toBe('Cedar Creek WMA Hunting Seasons 2026–27');
    });
  });

  it('changes the hunt year from the header', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/area/1');
    await screen.findByText('3 seasons in 2026–2027 · Booklet pages 37–38');
    await user.click(screen.getByRole('combobox', { name: 'Hunt year' }));
    await user.click(screen.getByRole('option', { name: '2025–26', hidden: true }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ season: 2025 });
    });
    await waitFor(() => {
      expect(searches.at(-1)?.season).toEqual(['2025']);
    });
  });

  it('goes Back to the page before, or to the search when opened directly', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia/area/1');
    await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' });
    await router.navigate({ ...areaPageLink(1, 'Cedar Creek WMA'), search: { tab: 'notes' } });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    expect(router.state.location.pathname).toBe('/hunt/georgia/area/1-cedar-creek-wma');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/hunt/georgia');
    });
  });

  it('offers Try again when the area fails to load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(
        '*/api/public-lands/:id',
        () =>
          HttpResponse.json(
            { error: { code: 'INTERNAL', message: 'Something went wrong', requestId: 'req-7' } },
            { status: 500 },
          ),
        { once: true },
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not load this area')).toBeInTheDocument();
    expect(within(alert).getByText('Reference: req-7')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Cedar Creek WMA' })).toBeInTheDocument();
  });

  it('offers Try again when the harvest figures fail to load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(
        '*/api/harvest-stats',
        () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Something went wrong' } }, { status: 500 }),
        { once: true },
      ),
    );
    renderAt('/hunt/georgia/area/1?tab=harvest');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Could not load the harvest figures')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Deer harvest by season' })).toBeInTheDocument();
  });

  it('says so for an unknown area', async () => {
    renderAt('/hunt/georgia/area/99');
    expect(await screen.findByText("We don't know this area")).toBeInTheDocument();
    renderAt('/hunt/georgia/area/abc');
    await waitFor(() => {
      expect(screen.getAllByText("We don't know this area")).toHaveLength(2);
    });
  });

  it('surfaces booklet and feral hog query errors with Try again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/public-lands/:id', () =>
        HttpResponse.json({
          ...LAND,
          feralHogs: { status: 'yes', animal: 'Feral Hog', sections_without: [] },
        } satisfies PublicLandDto),
      ),
      http.post('*/api/hunts/search', async ({ request }) => {
        const sent = (await request.json()) as Record<string, unknown>;
        if ('animal' in sent) {
          return HttpResponse.json({ error: { code: 'INTERNAL', message: 'Hog fetch failed' } }, { status: 500 });
        }
        return HttpResponse.json(huntPage(HUNTS, { limit: 1000 }));
      }),
      http.get(
        '*/api/public-lands/:id/booklet',
        () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Booklet fetch failed' } }, { status: 500 }),
        { once: true },
      ),
    );
    renderAt('/hunt/georgia/area/1');
    const hogAlert = await screen.findByRole('alert');
    expect(within(hogAlert).getByText('Could not load feral hog seasons')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Notes' }));
    const bookletAlert = await screen.findByRole('alert');
    expect(within(bookletAlert).getByText('Could not load booklet excerpt')).toBeInTheDocument();
    await user.click(within(bookletAlert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Bucks must have 4 points on one side.')).toBeInTheDocument();
    expect(screen.queryByText('Could not load booklet excerpt')).not.toBeInTheDocument();
  });

  it('toggles all upcoming seasons beyond the first six and renders the full area name in summary', async () => {
    const user = userEvent.setup();
    const longName = 'Redlands WMA— Oconee National Forest Extended Tract';
    const manyUpcoming = Array.from({ length: 8 }, (_, idx) =>
      huntDto({
        id: 100 + idx,
        location_name: longName,
        animal: `Species ${String(idx + 1)}`,
        start_date: '2026-12-20',
        end_date: '2026-12-28',
      }),
    );
    server.use(
      http.get('*/api/public-lands/:id', () => HttpResponse.json({ ...LAND, name: longName } satisfies PublicLandDto)),
      http.post('*/api/hunts/search', () => HttpResponse.json(huntPage(manyUpcoming, { limit: 1000 }))),
    );
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByRole('heading', { level: 2, name: longName })).toBeInTheDocument();
    const toggle = await screen.findByRole('button', { name: 'Show all 8 upcoming seasons' });
    const coming = screen.getByRole('region', { name: 'Coming up' });
    expect(within(coming).queryByText(/^Species 8/)).not.toBeInTheDocument();
    await user.click(toggle);
    expect(await within(coming).findByText(/^Species 8/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show fewer upcoming seasons' })).toBeInTheDocument();
  });

  it('locks body scroll and sets dialog accessibility attributes while expanded', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia/area/1');
    const expandBtn = await screen.findByRole('button', { name: 'Expand map' });
    expect(document.body.style.overflow).toBe('');

    await user.click(expandBtn);
    const dialog = screen.getByRole('dialog', { name: 'Cedar Creek WMA map' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Cedar Creek WMA map' })).not.toBeInTheDocument();
    });
    expect(document.body.style.overflow).toBe('');
  });
});

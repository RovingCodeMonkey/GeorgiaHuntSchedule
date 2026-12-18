import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { NearbyBearHarvest, NearbyTurkeyHarvest } from '../../src/api/client';
import { AreaHarvest } from '../../src/components/area/AreaHarvest';
import { HuntCard } from '../../src/components/results/HuntCard';
import { HuntsTable } from '../../src/components/results/HuntsTable';
import {
  aboutCount,
  broodLine,
  levelRangeLabel,
  nearbyColumn,
  nearbyLine,
  seasonsSpan,
  springsSpan,
} from '../../src/nearby/nearby';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

const SOURCE = { name: 'Georgia DNR North Georgia Black Bear Harvest Summary', url: 'https://georgiawildlife.com/' };

const county = (name: string, level: 'high' | 'moderate' | 'low' | 'rare', per: number) => ({
  name,
  level,
  per_year: per,
  per_100_sq_mi: per,
  seasons: [
    { season: 2025, harvested: per },
    { season: 2024, harvested: per },
  ],
});

const COUNTIES_ONLY: NearbyBearHarvest = {
  animal: 'Bear',
  level_range: ['moderate', 'high'],
  counties: [county('Lumpkin', 'high', 17.5), county('Union', 'moderate', 7.3)],
  land: null,
  zone: null,
  source: SOURCE,
};

const ON_WMA: NearbyBearHarvest = {
  ...COUNTIES_ONLY,
  land: {
    per_year: 23.5,
    seasons: [
      { season: 2025, harvested: 25 },
      { season: 2020, harvested: 22 },
    ],
    source_names: ['Chestatee'],
  },
};

const ZONE_ONLY: NearbyBearHarvest = {
  animal: 'Bear',
  level_range: null,
  counties: [{ name: 'Ware', level: null, per_year: null, per_100_sq_mi: null, seasons: [] }],
  land: null,
  zone: {
    region: 'south',
    per_year: 147.2,
    seasons: [
      { season: 2025, harvested: 157 },
      { season: 2021, harvested: 136 },
    ],
  },
  source: SOURCE,
};

describe('nearby harvest wording', () => {
  it('leads with bears on the WMA, else the county level range, else the zone total', () => {
    expect(nearbyLine(ON_WMA)).toEqual({
      lead: 'Bears taken on this WMA:',
      value: 'about 24 a year (2020–25)',
      scope: 'land',
    });
    expect(nearbyLine(COUNTIES_ONLY)).toEqual({
      lead: 'Bears taken nearby:',
      value: 'Moderate – High',
      scope: 'county',
    });
    expect(nearbyLine(ZONE_ONLY)).toEqual({
      lead: 'Southern Zone:',
      value: 'about 147 bears a year (2021–25)',
      scope: 'zone',
    });
  });

  it('formats ranges, spans and counts', () => {
    expect(levelRangeLabel(['low', 'low'])).toBe('Low');
    expect(levelRangeLabel(['rare', 'high'])).toBe('Rare – High');
    expect(seasonsSpan([{ season: 2025, harvested: 1 }])).toBe('2025');
    expect(seasonsSpan([])).toBe('');
    expect(aboutCount(0.4)).toBe('fewer than 1');
    expect(aboutCount(0)).toBe('about 0');
  });
});

describe('bear line on cards and the table', () => {
  it('shows on a Bear hunt’s card with a visible County-wide label that opens the detail', async () => {
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Bear', nearby_harvest: COUNTIES_ONLY })} />
      </InRouter>,
    );
    expect(await screen.findByText('Bears taken nearby:')).toBeInTheDocument();
    expect(screen.getByText('Moderate – High')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'County-wide: bear harvest details' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText('Lumpkin County')).toBeInTheDocument();
    expect(within(dialog).getByText(/17\.5 bears per 100 sq mi per year · 2025: 17\.5/)).toBeInTheDocument();
    expect(within(dialog).getByText(/private land included/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /North Georgia Black Bear/, hidden: true })).toHaveAttribute(
      'href',
      SOURCE.url,
    );
  });

  it('says "on this WMA" without a County-wide label when DNR lists the WMA', async () => {
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Bear', nearby_harvest: ON_WMA })} />
      </InRouter>,
    );
    expect(await screen.findByText('about 24 a year (2020–25)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^County-wide/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More: bear harvest details' })).toBeInTheDocument();
  });

  it('has a Bears nearby column only when asked, sortable', async () => {
    const onSort = vi.fn();
    render(
      <InRouter>
        <HuntsTable
          hunts={[huntDto({ animal: 'Bear', nearby_harvest: ZONE_ONLY }), huntDto({ id: 2, animal: 'Deer' })]}
          sort={[]}
          showDistance={false}
          showRut={false}
          nearby={nearbyColumn(['Bear'], true)}
          dates={{}}
          onSort={onSort}
        />
      </InRouter>,
    );
    await userEvent.setup().click(await screen.findByRole('button', { name: /Bears nearby/ }));
    expect(onSort).toHaveBeenCalledWith('nearby_harvest');
    expect(screen.getByText('about 147 bears a year (2021–25)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zone-wide: bear harvest details' })).toBeInTheDocument();
  });
});

describe('area page Harvest tab', () => {
  it('offers Bear for the bear panel even without bear check-ins', async () => {
    const onAnimalChange = vi.fn();
    render(
      <InRouter>
        <AreaHarvest
          landId={1}
          stats={[]}
          seasons={[2025]}
          loading={false}
          animal="Bear"
          onAnimalChange={onAnimalChange}
          bear={ON_WMA}
        />
      </InRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Bear harvest around this area' })).toBeInTheDocument();
    expect(screen.getByText('On this WMA: about 24 bears a year')).toBeInTheDocument();
    expect(screen.getByText(/no check-in results for bears/)).toBeInTheDocument();
  });
});

const TURKEY_SOURCE = { name: 'Georgia DNR Turkey Harvest Map (Game Check)', url: 'https://example.test/turkey' };
const springs = (n: number) => [2026, 2025, 2024, 2023, 2022].map((spring) => ({ spring, harvested: n }));

const BLUE_RIDGE: NearbyTurkeyHarvest['brood'][number] = {
  region: '2',
  region_name: 'Blue Ridge',
  survey_year: 2026,
  poults_per_hen: 1.7,
  average_per_hen: 2.1,
  average_years: 5,
};

const TURKEY_COUNTIES: NearbyTurkeyHarvest = {
  animal: 'Turkey',
  level_range: ['low', 'moderate'],
  counties: [
    { name: 'Gilmer', level: 'moderate', per_year: 80, per_sq_mi: 0.19, springs: springs(80) },
    { name: 'Murray', level: 'low', per_year: 30, per_sq_mi: 0.09, springs: springs(30) },
  ],
  land: null,
  brood: [BLUE_RIDGE],
  source: TURKEY_SOURCE,
};

const TURKEY_ON_WMA: NearbyTurkeyHarvest = {
  ...TURKEY_COUNTIES,
  land: { kind: 'count', per_year: 18.6, per_sq_mi: 0.13, springs: springs(19), source_names: ['Cohutta WMA'] },
};

const FEW_LAND = {
  kind: 'few',
  per_year: 2.4,
  per_sq_mi: null,
  springs: springs(2),
  source_names: ['Broad River WMA'],
} as const;
const TURKEY_FEW: NearbyTurkeyHarvest = { ...TURKEY_COUNTIES, land: FEW_LAND };

describe('turkey wording', () => {
  it('gives a number only for five or more gobblers a spring on the WMA, else the county level', () => {
    expect(nearbyLine(TURKEY_ON_WMA)).toEqual({
      lead: 'Gobblers reported on this WMA:',
      value: 'about 19 a spring (springs 2022–26)',
      scope: 'land',
    });
    expect(nearbyLine(TURKEY_FEW)).toEqual({
      lead: 'A few gobblers reported on this WMA; nearby:',
      value: 'Low – Moderate',
      scope: 'county',
    });
    expect(nearbyLine(TURKEY_COUNTIES)).toEqual({
      lead: 'Gobblers taken nearby:',
      value: 'Low – Moderate',
      scope: 'county',
    });
    // None reported on the WMA: the county level alone.
    expect(nearbyLine({ ...TURKEY_FEW, land: { ...FEW_LAND, kind: 'none', per_year: 0 } })?.lead).toBe(
      'Gobblers taken nearby:',
    );
    expect(nearbyLine({ ...TURKEY_FEW, level_range: null })).toEqual({
      lead: 'A few gobblers reported on this WMA',
      value: '',
      scope: 'land',
    });
    expect(nearbyLine({ ...TURKEY_COUNTIES, level_range: null })).toBeNull();
  });

  it('words springs and the brood survey', () => {
    expect(springsSpan([{ spring: 2026, harvested: 3 }])).toBe('spring 2026');
    expect(broodLine(BLUE_RIDGE)).toBe('Blue Ridge, 2026: 1.7 poults per hen (5-year average 2.1)');
    expect(broodLine({ ...BLUE_RIDGE, average_per_hen: null })).toBe('Blue Ridge, 2026: 1.7 poults per hen');
  });

  it('names the table column after the animals picked, on the public-land side only', () => {
    expect(nearbyColumn(['Bear'], true)?.label).toBe('Bears nearby');
    expect(nearbyColumn(['Turkey', 'Deer'], true)?.label).toBe('Gobblers nearby');
    expect(nearbyColumn(['Turkey', 'Bear'], true)?.label).toBe('Harvest nearby');
    expect(nearbyColumn(['Deer'], true)).toBeNull();
    expect(nearbyColumn(undefined, true)).toBeNull();
    expect(nearbyColumn(['Bear'], false)).toBeNull();
  });
});

describe('turkey line and panel', () => {
  it('shows gobblers on the WMA on a Turkey hunt’s card, with the counties and brood survey behind More', async () => {
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Turkey', nearby_harvest: TURKEY_ON_WMA })} />
      </InRouter>,
    );
    expect(await screen.findByText('Gobblers reported on this WMA:')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Turkey harvest around this area' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'More: turkey harvest details' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText('On this WMA: about 19 gobblers a spring')).toBeInTheDocument();
    expect(within(dialog).getByText(/0\.13 gobblers per sq mi per spring · 2026: 19/)).toBeInTheDocument();
    expect(within(dialog).getByText(/0\.19 gobblers per sq mi per spring · 2026: 80/)).toBeInTheDocument();
    expect(within(dialog).getByText('Region-wide')).toBeInTheDocument();
    expect(within(dialog).getByText(/Blue Ridge, 2026: 1\.7 poults per hen/)).toBeInTheDocument();
  });

  it('says “a few” and labels the county level County-wide', async () => {
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Turkey', nearby_harvest: TURKEY_FEW })} />
      </InRouter>,
    );
    expect(await screen.findByText('A few gobblers reported on this WMA; nearby:')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'County-wide: turkey harvest details' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText('On this WMA: a few gobblers a spring')).toBeInTheDocument();
    // Too few birds for a rate per sq mi.
    expect(within(dialog).queryByText(/gobblers per sq mi per spring · 2026: 2\b/)).not.toBeInTheDocument();
  });

  it('offers Turkey on the area page’s Harvest tab, with no check-in tables', async () => {
    const onAnimalChange = vi.fn();
    render(
      <InRouter>
        <AreaHarvest
          landId={1}
          stats={[]}
          seasons={[2025]}
          loading={false}
          animal="Turkey"
          onAnimalChange={onAnimalChange}
          bear={ON_WMA}
          turkey={TURKEY_ON_WMA}
        />
      </InRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Turkey harvest around this area' })).toBeInTheDocument();
    expect(screen.queryByText(/no check-in results/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Bear' }));
    expect(onAnimalChange).toHaveBeenCalledWith('Bear');
  });
});

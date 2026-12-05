import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { NearbyHarvest } from '../../src/api/client';
import { AreaHarvest } from '../../src/components/area/AreaHarvest';
import { HuntCard } from '../../src/components/results/HuntCard';
import { HuntsTable } from '../../src/components/results/HuntsTable';
import { aboutCount, levelRangeLabel, nearbyLine, seasonsSpan } from '../../src/nearby/nearby';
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

const COUNTIES_ONLY: NearbyHarvest = {
  animal: 'Bear',
  level_range: ['moderate', 'high'],
  counties: [county('Lumpkin', 'high', 17.5), county('Union', 'moderate', 7.3)],
  land: null,
  zone: null,
  source: SOURCE,
};

const ON_WMA: NearbyHarvest = {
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

const ZONE_ONLY: NearbyHarvest = {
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
    expect(within(dialog).getByText(/17\.5 bears per 100 sq mi a year · 2025: 17\.5/)).toBeInTheDocument();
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
          showBear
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

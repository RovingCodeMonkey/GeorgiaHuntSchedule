import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { HuntAcornsDto, LandMastDto, MastRating, MastRatings } from '../../src/api/client';
import { AreaAcorns } from '../../src/components/mast/Acorns';
import { HuntCard } from '../../src/components/results/HuntCard';
import { acornsValue, routeName, showsMast, surveyMonth } from '../../src/mast/mast';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

const r = (
  white_oak: MastRating | null,
  red_oak: MastRating | null,
  chestnut_oak: MastRating | null,
  total_oak: MastRating | null,
  hickory: MastRating | null,
): MastRatings => ({ white_oak, red_oak, chestnut_oak, total_oak, hickory });

const PDF = 'https://georgiawildlife.com/mast-2026.pdf';

const COHUTTA: HuntAcornsDto = {
  season: 2026,
  surveyed_on: '2026-09-08',
  pdf: PDF,
  routes: [
    { route: 'Cohutta, Watson Gap', relation: 'own', total_oak: 'Poor' },
    { route: 'Cohutta, West Cowpen', relation: 'own', total_oak: 'Good' },
    { route: 'Blue Ridge Lake', relation: 'nearby', total_oak: 'Poor' },
  ],
  region: { ecoregion: 'blue_ridge', name: 'Blue Ridge ("Mountain Region")', total_oak: 'Good' },
  north_georgia: 'Good',
};

/** A Bear hunt at an area without a route: its ecoregion's rating only. */
const REGION_ONLY: HuntAcornsDto = {
  ...COHUTTA,
  routes: [],
  region: { ecoregion: 'upper_piedmont', name: 'Upper Piedmont', total_oak: 'Fair' },
};

const UPPER_PIEDMONT = {
  ecoregion: 'upper_piedmont' as const,
  name: 'Upper Piedmont',
  ratings: r('Good', 'Good', 'Fair', 'Good', 'Poor'),
};

const LAND: LandMastDto = {
  season: 2026,
  surveyed_on: '2026-09-08',
  pdf: PDF,
  routes: [
    { route: 'Allatoona', relation: 'own', ratings: r('Poor', 'Poor', 'Poor', 'Poor', null) },
    { route: 'Blue Ridge Lake', relation: 'nearby', ratings: r('Poor', 'Fair', 'Poor', 'Poor', 'Poor') },
  ],
  previous: {
    season: 2025,
    routes: [{ route: 'Allatoona', relation: 'own', ratings: r('Good', null, null, 'Fair', null) }],
  },
  region: null,
  ecoregions: [
    {
      ecoregion: 'blue_ridge',
      name: 'Blue Ridge ("Mountain Region")',
      ratings: r('Good', 'Fair', 'Fair', 'Good', 'Fair'),
    },
    UPPER_PIEDMONT,
  ],
  north_georgia: r('Good', 'Fair', 'Fair', 'Good', 'Fair'),
  source: { name: 'Georgia DNR acorn survey', url: 'https://georgiawildlife.com/bear-info' },
};

/** An area without a route in the Upper Piedmont. */
const LAND_REGION_ONLY: LandMastDto = { ...LAND, routes: [], previous: null, region: UPPER_PIEDMONT };

describe('acorn survey wording', () => {
  it('names the month and marks region routes', () => {
    expect(surveyMonth('2026-09-08')).toBe('Sep 2026');
    expect(routeName({ route: 'Blue Ridge Lake', relation: 'nearby' })).toBe('Blue Ridge Lake (nearby route)');
    expect(routeName({ route: 'Allatoona', relation: 'own' })).toBe('Allatoona');
  });

  it("shows a land's own routes' totals once each, else its nearby routes', else its ecoregion's", () => {
    expect(acornsValue(COHUTTA)).toEqual({ ratings: ['Poor', 'Good'], scope: 'own' });
    const nearbyOnly = {
      ...COHUTTA,
      routes: [{ route: 'Blue Ridge Lake', relation: 'nearby' as const, total_oak: 'Fair' as const }],
    };
    expect(acornsValue(nearbyOnly)).toEqual({ ratings: ['Fair'], scope: 'nearby' });
    expect(acornsValue(REGION_ONLY)).toEqual({ ratings: ['Fair'], scope: 'region' });
    const unrated = { ...COHUTTA, routes: [{ route: 'X', relation: 'own' as const, total_oak: null }] };
    expect(acornsValue(unrated)).toEqual({ ratings: ['Good'], scope: 'region' });
    expect(acornsValue({ ...unrated, region: null })).toBeNull();
  });

  it('shows the survey only in its own hunt year', () => {
    expect(showsMast(LAND, 2026)).toBe(true);
    expect(showsMast(LAND, 2025)).toBe(false);
    expect(showsMast(null, 2026)).toBe(false);
  });
});

describe('acorn survey on a bear hunt card', () => {
  it('gives the rating line and the routes in a popover', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Bear', acorns: COHUTTA })} />
      </InRouter>,
    );
    const line = await screen.findByRole('group', { name: 'Acorns this fall' });
    expect(line).toHaveTextContent('Acorns this fall');
    expect(within(line).getByText('Poor')).toBeInTheDocument();
    expect(within(line).getByText('Good')).toBeInTheDocument();
    await user.click(within(line).getByRole('button', { name: 'Survey: acorn survey details' }));
    expect(await screen.findByText('Acorn survey, Sep 2026 (total oak)')).toBeInTheDocument();
    expect(screen.getByText('Blue Ridge Lake (nearby route)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "DNR's survey (PDF)", hidden: true })).toHaveAttribute('href', PDF);
  });

  it("gives an area without a route its ecoregion's rating, labelled region-wide", async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ animal: 'Bear', acorns: REGION_ONLY })} />
      </InRouter>,
    );
    const line = await screen.findByRole('group', { name: 'Acorns in this region' });
    expect(within(line).getByText('Fair')).toBeInTheDocument();
    await user.click(within(line).getByRole('button', { name: 'Region-wide: acorn survey details' }));
    expect(
      await screen.findByText("No DNR survey route on this area: DNR's rating for its ecoregion."),
    ).toBeInTheDocument();
    expect(screen.getByText('Upper Piedmont')).toBeInTheDocument();
  });
});

describe('acorn survey on the area page', () => {
  it('lists every rating per route, region-wide rows, and last year', () => {
    render(
      <InRouter>
        <AreaAcorns mast={LAND} />
      </InRouter>,
    );
    return screen.findByRole('table', { name: 'Acorns this fall' }).then((table) => {
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((c) => c.textContent),
      ).toEqual(['Survey route', 'Total oak', 'White oak', 'Red oak', 'Chestnut oak', 'Hickory']);
      const lake = within(table).getByRole('row', { name: /^Blue Ridge Lake/ });
      expect(
        within(lake)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ).toEqual(['Poor', 'Poor', 'Fair', 'Poor', 'Poor']);
      const allatoona = within(table).getByRole('row', { name: /^Allatoona/ });
      expect(
        within(allatoona)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ).toEqual(['Poor', 'Poor', 'Poor', 'Poor', '–']); // total oak first, then DNR's order
      expect(within(table).getByRole('rowheader', { name: /Blue Ridge Lake\s*Nearby route/ })).toBeInTheDocument();
      expect(within(table).getByRole('rowheader', { name: /Mountain Region.*Region-wide/ })).toBeInTheDocument();
      expect(within(table).getByRole('rowheader', { name: 'North Georgia' })).toBeInTheDocument();
      expect(screen.getByText('2025 survey, total oak: Allatoona Fair')).toBeInTheDocument();
      expect(screen.queryByText(/No DNR survey route/)).not.toBeInTheDocument();
    });
  });

  it("shows an area without a route its ecoregion first, marked as the area's region", async () => {
    render(
      <InRouter>
        <AreaAcorns mast={LAND_REGION_ONLY} />
      </InRouter>,
    );
    const table = await screen.findByRole('table', { name: 'Acorns this fall' });
    expect(screen.getByText("No DNR survey route on this area: DNR's rating for its ecoregion.")).toBeInTheDocument();
    const heads = within(table)
      .getAllByRole('rowheader')
      .map((c) => c.textContent);
    expect(heads).toEqual([
      "Upper PiedmontThis area's region",
      'Blue Ridge ("Mountain Region")Region-wide',
      'North Georgia',
    ]);
  });
});

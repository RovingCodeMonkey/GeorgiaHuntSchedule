import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { badgeLabel, bestAttendedHunt, ordinal, spokenLabel, tableLabel } from '../../src/antlers/antlers';
import type { HuntDto, PublicLandDto } from '../../src/api/client';
import { AreaTrophy } from '../../src/components/area/AreaTrophy';
import { HuntCard } from '../../src/components/results/HuntCard';
import { effectiveSort } from '../../src/search/request';
import { trophyAvailable, type RecommendOptions } from '../../src/search/sort';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

type Antlers = NonNullable<HuntDto['antlers']>;

const scored: Antlers = {
  score_eighths: 1300,
  kind: 'scored',
  non_typical: true,
  method: 'Firearms',
  county: { county: 'Pulaski', score_eighths: 189 * 8, non_typical: false, method: null, source: 'list' },
};
const estimate: Antlers = { ...scored, score_eighths: 123 * 8, kind: 'estimate', non_typical: false, county: null };
const bucks = { last_season: 2025, last_hunters: 417, last_harvest: 105, avg_success: 0.26, avg_seasons: 6 };

describe('antler words', () => {
  it('rounds card figures down and marks estimates', () => {
    expect(badgeLabel(scored)).toBe('162″');
    expect(badgeLabel(estimate)).toBe('~123″');
    expect(tableLabel(scored)).toBe('162 4/8″ NT');
    expect(spokenLabel(scored)).toBe('Best buck on record 162 4/8 inches, non-typical');
    expect(spokenLabel(estimate)).toBe('Estimated best buck about 123 inches');
    expect([1, 2, 5, 11, 103].map(ordinal)).toEqual(['1st', '2nd', '5th', '11th', '103rd']);
  });
});

describe('the antler sorts', () => {
  const options: RecommendOptions = { animals: ['Deer', 'Bear'], groups: [], trophyAnimals: ['Deer'] };

  it('apply only to deer alone on public land, and a link falls back otherwise', () => {
    expect(trophyAvailable({ animal: ['Deer'], animal_group: undefined, scope: undefined }, options)).toBe(true);
    expect(trophyAvailable({ animal: ['Deer', 'Bear'], animal_group: undefined, scope: undefined }, options)).toBe(
      false,
    );
    expect(trophyAvailable({ animal: ['Deer'], animal_group: undefined, scope: 'statewide' }, options)).toBe(false);
    const keys = (animal: string[]): string[] =>
      effectiveSort({ animal, sort: ['-trophy'] }, false, options).map((r) => r.key);
    expect(keys(['Deer'])).toEqual(['trophy']);
    expect(keys(['Bear'])).toEqual(['recommended', 'start_date']);
  });
});

describe('HuntCard antlers', () => {
  const hunt = huntDto({ animal: 'Deer', antlers: scored, buck_history: bucks });

  it('shows the badge with its meaning as its name, and says it again in Details', async () => {
    render(<InRouter>{<HuntCard hunt={hunt} areaLink={false} />}</InRouter>);
    expect(
      await screen.findByRole('img', { name: 'Best buck on record 162 4/8 inches, non-typical' }),
    ).toHaveTextContent('162″');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText(/County-wide record: Pulaski 189″/)).toBeInTheDocument();
  });

  it('counts bucks on the harvest line while “Trophy bucks + success” is on', async () => {
    render(<InRouter>{<HuntCard hunt={hunt} areaLink={false} bucks />}</InRouter>);
    expect(
      await screen.findByText('2025: 105 bucks by 417 hunters (25%) · avg 26% over 6 seasons'),
    ).toBeInTheDocument();
  });
});

const makeAntlerless = (): HuntDto =>
  huntDto({ id: 3, specifications: ['Antlerless Only'], buck_history: { ...bucks, last_hunters: 900 } });

describe('AreaTrophy', () => {
  const trophy: PublicLandDto['trophy'] = {
    antlers: { ...scored, source: 'list' },
    place: 5,
    scored_areas: 91,
    county_records: [{ county: 'Twiggs', score_eighths: 182 * 8 + 3, non_typical: true, method: null, source: 'list' }],
    publishers: { list: 'Georgia Outdoor News', registry: 'Georgia DNR' },
  };

  it('names the score’s place, the best-attended hunt and every county record', async () => {
    const hunts = [
      huntDto({ id: 1, buck_history: { ...bucks, last_hunters: 20, avg_success: 0.5 } }),
      huntDto({ id: 2, start_date: '2026-11-19', end_date: '2026-11-21', buck_history: bucks }),
    ];
    const antlerless = makeAntlerless();
    expect(bestAttendedHunt([...hunts, antlerless])?.id).toBe(2);
    render(<InRouter>{<AreaTrophy trophy={trophy} hunts={hunts} />}</InRouter>);
    const panel = await screen.findByRole('region', { name: 'Trophy bucks' });
    expect(panel).toHaveTextContent('Firearms · 5th of 91 areas with a scored buck');
    expect(panel).toHaveTextContent('26%');
    expect(panel).toHaveTextContent('Nov 19–21 hunt, average of 6 seasons');
    const table = within(panel).getByRole('table', { name: 'County records' });
    expect(table).toHaveTextContent('182 3/8″ non-typical');
    expect(table).toHaveTextContent('County-wide');
  });

  it('still shows the counties where the area has no score', async () => {
    render(<InRouter>{<AreaTrophy trophy={{ ...trophy, antlers: null, place: null }} hunts={[]} />}</InRouter>);
    expect(await screen.findByText('No scored buck on record here')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'County records' })).toBeInTheDocument();
  });
});

/** The latest season at a glance, on the committed 2026 hunts. */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { SeasonOverview, SeasonOverviewRow } from '../../src/domain/season-overview.js';
import type { Stores } from '../../src/domain/stores.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { rebuildAllHogHunts } from '../../src/services/feral-hogs.js';
import { latestSeasonOverview } from '../../src/services/season-overview.js';
import { memoryStores } from '../helpers/stores.js';

const SEED = resolve(import.meta.dirname, '../../seed');

interface SeedLand {
  readonly name: string;
  readonly type: 'WMA';
  readonly counties: string[];
  readonly zones: string[];
}

describe('the season overview', () => {
  let stores: Stores;
  let overview: SeasonOverview;

  beforeAll(async () => {
    stores = memoryStores();
    const file = await readFile(join(SEED, 'public-lands.json'), 'utf8');
    const { lands } = JSON.parse(file) as { lands: SeedLand[] };
    await stores.publicLands.upsertLands(
      lands.map((l) => ({
        name: l.name,
        locationType: l.type,
        zones: l.zones,
        counties: l.counties,
        position: null,
      })),
    );
    await stores.hunts.importSeason(await seedFiles(SEED).read(2026));
    await rebuildAllHogHunts(stores, georgiaProfile.feralHogs);
    const found = await latestSeasonOverview(stores, georgiaProfile);
    if (!found) throw new Error('no overview');
    overview = found;
    // A whole year's file: about 5 s, more on a busy computer.
  }, 60_000);
  afterAll(() => stores.close());

  const row = (key: string): SeasonOverviewRow => {
    const found = overview.rows.find((r) => r.entry.key === key);
    if (!found) throw new Error(`no ${key}`);
    return found;
  };

  it('knows the first opening and the last closing, specialty hunts included', () => {
    expect(overview.dates).toEqual({ season: 2026, opens: '2026-08-14', closes: '2027-05-31' });
    expect(overview.first).toEqual({
      date: '2026-08-14',
      animals: ['Alligator'],
      areas: 1,
      area: 'Altamaha WMA',
    });
  });

  it('has a row for each header button, in order', () => {
    expect(overview.rows.map((r) => [r.entry.key, r.from, r.to])).toEqual([
      ['deer', '2026-09-12', '2027-01-31'],
      ['bear', '2026-09-12', '2027-01-10'],
      ['feral-hog', '2026-08-15', '2027-05-31'],
      ['turkey', '2027-04-03', '2027-05-15'],
      ['migratory-birds', '2026-09-05', '2027-01-31'],
      ['small-game', '2026-08-15', '2027-02-28'],
    ]);
  });

  it('counts areas, and says what opens first: weapons for one animal, animals for a group', () => {
    // Without the hunts the Corps rule makes at start-up: with them the site says 151 and 142 (e2e/between-seasons.spec.ts).
    expect(row('deer')).toMatchObject({ areas: 146, opening: { names: ['Archery'], areas: 137 } });
    expect(row('small-game')).toMatchObject({
      areas: 143,
      opening: { names: ['Squirrel', 'Opossum', 'Raccoon'], areas: 134 },
    });
    expect(row('migratory-birds').opening.names).toEqual(['Canada Goose', 'Dove']);
    // Most areas name no weapon for turkey, and few open hogs to more than small game weapons.
    expect(row('turkey')).toMatchObject({ areas: 118, opening: { names: [], areas: 89 } });
    expect(row('feral-hog').opening.names).toEqual(['Small Game Weapons']);
  });

  it('draws every run, but leaves those at under 5% of the areas out of the words', () => {
    expect(row('turkey').runs.map((r) => [r.from, r.to])).toEqual([
      ['2026-11-18', '2026-11-21'],
      ['2026-12-09', '2026-12-12'],
      ['2027-04-03', '2027-05-15'],
    ]);
    expect(row('migratory-birds').runs.map((r) => [r.from, r.to])).toEqual([
      ['2026-09-05', '2026-10-25'],
      ['2026-11-21', '2026-11-29'],
      ['2026-12-12', '2027-01-31'],
    ]);
  });

  it('is nothing without a hunt', async () => {
    const empty = memoryStores();
    expect(await latestSeasonOverview(empty, georgiaProfile)).toBeNull();
    await empty.close();
  });
});

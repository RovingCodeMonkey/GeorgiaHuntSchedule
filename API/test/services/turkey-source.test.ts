import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TURKEY_BROOD_URL, TURKEY_HARVEST_URL } from '../../src/config/defaults.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { TurkeySpring } from '../../src/domain/county-harvest.js';
import type { GroupFigures, SourceProbes } from '../../src/domain/data-checks.js';
import { ValidationError } from '../../src/domain/errors.js';
import type { Stores } from '../../src/domain/stores.js';
import { turkeySpringText } from '../../src/infra/data/turkey-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import {
  applyLoad,
  listSources,
  seedFileOf,
  stageFetch,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const COUNTIES = ['Gilmer', 'Murray', 'Polk'];
/** Dec 5, 2026, 3 AM in Georgia: spring 2026 is over, spring 2027 hasn't started. */
const NOW = new Date('2026-12-05T08:00:00.000Z');

function spring(year: number, gobblers = 40, hens = 173): TurkeySpring {
  return {
    format: 'ga-hunts/turkey-harvest/v1',
    source: { key: 'ga-gamecheck-turkey', name: 'Turkey Harvest Map', url: 'https://example.org/turkey' },
    spring: year,
    season: year - 1,
    fetched_at: `${String(year)}-07-01T00:00:00Z`,
    counties: [
      { county: 'Gilmer', gobblers, physio_region: '2' },
      { county: 'Polk', gobblers: 242, physio_region: '1' },
    ],
    wmas: [
      { name: 'Coosawattee WMA', tract: null, gobblers: 5, area_sq_mi: 4.24 },
      { name: 'Nowhere WMA', tract: null, gobblers: 3, area_sq_mi: 2 },
    ],
    brood: [
      { region: '1', hens, poults: 346 },
      { region: '2', hens: 90, poults: 148 },
    ],
  };
}

/** The live layers' grouped figures for these springs (what the check compares). */
function liveFigures(
  springs: readonly TurkeySpring[],
): Record<'counties' | 'wmas' | 'brood', Map<string, GroupFigures>> {
  const by = (f: (s: TurkeySpring) => GroupFigures) => new Map(springs.map((s) => [String(s.spring), f(s)]));
  return {
    counties: by((s) => ({
      count: s.counties.length,
      sums: { Gobblers: s.counties.reduce((n, c) => n + c.gobblers, 0) },
    })),
    wmas: by((s) => ({ count: s.wmas.length, sums: { Gobblers: s.wmas.reduce((n, w) => n + w.gobblers, 0) } })),
    brood: by((s) => ({
      count: s.brood.length,
      sums: {
        SUM_hen_total: s.brood.reduce((n, b) => n + b.hens, 0),
        SUM_NumPoults: s.brood.reduce((n, b) => n + b.poults, 0),
      },
    })),
  };
}

describe('turkey harvest as a data source', () => {
  let stores: Stores;
  let deps: DataSourceDeps;
  /** What DNR's layers say now, by spring. */
  let live: Map<number, TurkeySpring>;
  let fetched: number[];
  let seeds: TurkeySpring[];
  let edited: number;
  let probeCalls: string[];

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Coosawattee WMA', locationType: 'WMA', zones: [], counties: ['Gilmer', 'Murray'], position: null },
    ]);
    live = new Map([2025, 2026].map((y) => [y, spring(y)]));
    fetched = [];
    seeds = [];
    edited = 1000;
    probeCalls = [];
    const probes: SourceProbes = {
      layerEdited: (url) => {
        probeCalls.push(url === TURKEY_BROOD_URL ? 'edited brood' : `edited ${url.slice(-1)}`);
        return Promise.resolve(edited);
      },
      groupFigures: (url) => {
        probeCalls.push('figures');
        const figures = liveFigures([...live.values()]);
        if (url === `${TURKEY_HARVEST_URL}/0`) return Promise.resolve(figures.counties);
        if (url === `${TURKEY_HARVEST_URL}/1`) return Promise.resolve(figures.wmas);
        return Promise.resolve(figures.brood);
      },
      page: () => Promise.reject(new Error('no pages here')),
      file: () => Promise.reject(new Error('no files here')),
    };
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: null,
      harvestSourceUrl: null,
      harvestSeeds: null,
      turkeySource: {
        fetchSpring: (year) => {
          fetched.push(year);
          const found = live.get(year) ?? spring(year);
          return Promise.resolve(found);
        },
      },
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: null,
      landShapeSeeds: null,
      landAreaSeeds: null,
      rutSeeds: null,
      turkeySeeds: {
        springs: () => Promise.resolve(seeds.map((s) => s.spring)),
        read: (year) => {
          const found = seeds.find((s) => s.spring === year);
          return found ? Promise.resolve(found) : Promise.reject(new Error('no such file'));
        },
        write: () => Promise.reject(new Error('read-only')),
        text: (s) => ({ name: `turkey-spring-${String(s.spring)}.json`, text: turkeySpringText(s) }),
      },
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: null,
      countyNames: () => Promise.resolve(COUNTIES),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  it('fetches a spring into its hunt year, previews it, applies it and writes its seed file', async () => {
    const load = await stageFetch('turkey', 2025, deps, STAFF);
    expect(fetched).toEqual([2026]);
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.counts).toEqual({ added: 6, changed: 0, removed: 0, unchanged: 0 });
    expect(load.preview.facts).toEqual(
      expect.arrayContaining([
        { label: 'Spring', value: 2026 },
        { label: 'Gobblers reported', value: 282 },
        { label: 'WMA names matched to our places', value: 1 },
      ]),
    );
    expect(load.preview.notMatched).toEqual(['Nowhere WMA']);
    expect(load.preview.warnings).toEqual([expect.stringMatching(/1 WMA names matched none/)]);

    await applyLoad(load.id, deps, STAFF);
    expect(await stores.areaHarvest.turkeySeasons()).toEqual([2025]);
    const file = await seedFileOf(load.id, deps);
    expect(file.name).toBe('turkey-spring-2026.json');
    expect(JSON.parse(file.text)).toEqual(spring(2026));

    const [, summary] = await listSources(deps, NOW);
    expect(summary).toMatchObject({ key: 'turkey', seasonUnit: 'spring', seasons: [2025], ways: ['fetch', 'check'] });

    // A re-fetch compares with the applied spring, row by row.
    live.set(2026, spring(2026, 55));
    const again = await stageFetch('turkey', 2025, deps, STAFF);
    expect(again.preview.counts).toEqual({ added: 0, changed: 1, removed: 0, unchanged: 5 });
    expect(again.preview.changes[0]).toMatchObject({ key: 'county:gilmer', label: 'Gilmer County' });
  });

  it('previews a spring still running but won’t apply it', async () => {
    const load = await stageFetch('turkey', 2026, deps, STAFF);
    expect(fetched).toEqual([2027]);
    expect(load.preview.errors).toEqual([expect.stringMatching(/Spring 2027 is still running/)]);
    await expect(applyLoad(load.id, deps, STAFF)).rejects.toThrow(ValidationError);
    expect(await stores.areaHarvest.turkeySeasons()).toEqual([]);
  });

  it('warns about a county far off last spring and refuses a county that isn’t Georgia’s', async () => {
    await applyLoad((await stageFetch('turkey', 2024, deps, STAFF)).id, deps, STAFF);
    live.set(2026, {
      ...spring(2026, 400),
      counties: [...spring(2026, 400).counties, { county: 'Narnia', gobblers: 1, physio_region: null }],
    });
    const load = await stageFetch('turkey', 2025, deps, STAFF);
    expect(load.preview.errors).toEqual(["Narnia isn't one of our Georgia counties"]);
    expect(load.preview.warnings).toContain('Gilmer: 400 gobblers, 40 last spring');
  });

  it('applies committed springs through the seed rule, and stages a changed one staff had applied', async () => {
    seeds = [spring(2025), spring(2026)];
    expect(await syncSeedLoads(deps, ['turkey'])).toEqual({
      applied: ['turkey 2024', 'turkey 2025'],
      staged: [],
      adopted: [],
    });
    expect(await syncSeedLoads(deps, ['turkey'])).toEqual({ applied: [], staged: [], adopted: [] });
    expect(await stores.areaHarvest.turkeySeasons()).toEqual([2024, 2025]);

    // Staff apply a fresh fetch of 2026; a different committed file then waits for review.
    live.set(2026, spring(2026, 41));
    await applyLoad((await stageFetch('turkey', 2025, deps, STAFF)).id, deps, STAFF);
    seeds = [spring(2025), spring(2026, 42)];
    expect(await syncSeedLoads(deps, ['turkey'])).toEqual({ applied: [], staged: ['turkey 2025'], adopted: [] });
  });

  describe('the daily check', () => {
    const check = () => runChecks(deps, { keys: ['turkey'], force: true, maxRequests: 40, now: () => NOW });

    beforeEach(async () => {
      seeds = [spring(2026)];
      await syncSeedLoads(deps, ['turkey']);
      fetched = [];
    });

    it('downloads only a finished spring whose figures moved, never older history or a running spring', async () => {
      // Spring 2025 isn't held and is older than 2026: never fetched. 2026 matches the applied load.
      const [first] = await check();
      expect(first).toMatchObject({ outcome: 'changed', staged: [] });
      expect(fetched).toEqual([]);

      // Same edit dates: only the three layer probes.
      probeCalls = [];
      expect((await check())[0]?.outcome).toBe('unchanged');
      expect(probeCalls).toEqual(['edited 0', 'edited 1', 'edited brood']);

      // The brood survey came in for 2026, and spring 2027 is being reported: only 2026 is fetched.
      edited = 2000;
      live.set(2026, spring(2026, 40, 200));
      live.set(2027, spring(2027));
      const [staged] = await check();
      expect(staged).toMatchObject({ outcome: 'staged', staged: [expect.any(Number)] });
      expect(fetched).toEqual([2026]);
      const load = await stores.dataLoads.get(staged?.staged[0] ?? 0);
      expect(load).toMatchObject({ origin: 'auto', status: 'staged', seasonStartYear: 2025 });
      expect(load?.preview.counts.changed).toBe(1);
    });

    it('says when a spring is overdue', async () => {
      // Spring 2026 is held; spring 2027's figures are due next August.
      expect((await listSources(deps, NOW))[1]?.badge.kind).not.toBe('expected');
      const badge = (await listSources(deps, new Date('2027-08-15T12:00:00Z')))[1]?.badge;
      expect(badge?.kind).toBe('expected');
      expect(badge?.detail).toMatch(/Spring 2027/);
    });
  });
});

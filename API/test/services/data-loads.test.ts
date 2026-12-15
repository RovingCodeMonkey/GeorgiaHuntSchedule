import { beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HarvestSourceRow } from '../../src/domain/harvest.js';
import type { HarvestSeed, HarvestSeedFiles } from '../../src/domain/seed.js';
import type { Stores } from '../../src/domain/stores.js';
import { harvestSeedText } from '../../src/infra/data/harvest-seed-files.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  applyLoad,
  pruneLoads,
  restoreLoad,
  stageFetch,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { importHarvestStats } from '../../src/services/harvest-stats.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: null, label: 'staff@example.org', requestId: null };

const row = (hunters: number): HarvestSourceRow => ({
  objectId: 1,
  wmaName: 'Near WMA',
  hunt: 'Deer Archery Either Sex',
  numHunters: hunters,
  numBucks: 4,
  numDoes: 6,
  totalDeer: 10,
  totalBears: 0,
});

/** Seed files held in memory: tests change them between start-ups. */
function memorySeeds(): HarvestSeedFiles & { put(year: number, hunters: number): void } {
  const files = new Map<number, HarvestSeed>();
  return {
    put(year, hunters) {
      files.set(year, {
        seasonStartYear: year,
        source: 'https://example.org/layer',
        fetchedAt: '2026-06-01T00:00:00.000Z',
        rows: [row(hunters)],
      });
    },
    seasons: () => Promise.resolve([...files.keys()].sort((a, b) => a - b)),
    read: (year) => {
      const seed = files.get(year);
      return seed ? Promise.resolve(seed) : Promise.reject(new Error('no file'));
    },
    write: () => Promise.resolve(''),
    text: harvestSeedText,
  };
}

describe('seed files as data loads', () => {
  let stores: Stores;
  let seeds: ReturnType<typeof memorySeeds>;
  let deps: DataSourceDeps;
  let fetched: number;

  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
    seeds = memorySeeds();
    fetched = 70;
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: { fetchSeason: () => Promise.resolve([row(fetched)]) },
      harvestSourceUrl: 'https://example.org/layer',
      harvestSeeds: seeds,
      turkeySource: null,
      turkeySeeds: null,
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: null,
      landShapeSeeds: null,
      landAreaSeeds: null,
      rutSeeds: null,
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: null,
      countyNames: () => Promise.resolve([]),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes: null,
    };
  });

  const hunters = async (): Promise<number[]> =>
    (await stores.harvestStats.list({ seasonStartYears: [2025] })).map((s) => s.hunterNumber);

  it('applies a fresh file, skips an unchanged one, and applies a changed one while seeds own the data', async () => {
    seeds.put(2025, 50);
    expect(await syncSeedLoads(deps)).toEqual({ applied: ['wma-summaries 2025'], staged: [], adopted: [] });
    expect(await hunters()).toEqual([50]);
    expect(await syncSeedLoads(deps)).toEqual({ applied: [], staged: [], adopted: [] });

    seeds.put(2025, 55);
    expect((await syncSeedLoads(deps)).applied).toEqual(['wma-summaries 2025']);
    expect(await hunters()).toEqual([55]);
    const loads = await stores.dataLoads.list('wma-summaries', { limit: 10 });
    expect(loads.map((l) => [l.origin, l.status])).toEqual([
      ['seed', 'applied'],
      ['seed', 'superseded'],
    ]);
  });

  it("stages a changed file for review once staff applied a load, and never overwrites staff's data", async () => {
    seeds.put(2025, 50);
    await syncSeedLoads(deps);
    const staff = await stageFetch('wma-summaries', 2025, deps, STAFF);
    await applyLoad(staff.id, deps, STAFF);
    expect(await hunters()).toEqual([70]);

    seeds.put(2025, 55);
    expect(await syncSeedLoads(deps)).toEqual({ applied: [], staged: ['wma-summaries 2025'], adopted: [] });
    expect(await hunters()).toEqual([70]);
    // Once per file content: the next start-up doesn't stage it again.
    expect((await syncSeedLoads(deps)).staged).toEqual([]);
    const waiting = (await stores.dataLoads.list('wma-summaries', { limit: 10 }))[0];
    expect(waiting).toMatchObject({ origin: 'seed', status: 'staged', baseLoadId: staff.id });
  });

  it('records data loaded before loads existed as the applied seed load, without rewriting it', async () => {
    await importHarvestStats(
      2025,
      { ...deps, source: { fetchSeason: () => Promise.resolve([row(50)]) }, skipBackup: true },
      STAFF,
    );
    const before = await stores.harvestStats.list({ seasonStartYears: [2025] });
    seeds.put(2025, 50);
    expect((await syncSeedLoads(deps)).adopted).toEqual(['wma-summaries 2025']);
    expect((await stores.harvestStats.list({ seasonStartYears: [2025] })).map((s) => s.id)).toEqual(
      before.map((s) => s.id),
    );
  });

  it('restores an earlier load and prunes old staged loads but keeps applied ones', async () => {
    seeds.put(2025, 50);
    await syncSeedLoads(deps);
    const staff = await stageFetch('wma-summaries', 2025, deps, STAFF);
    await applyLoad(staff.id, deps, STAFF);
    const seedLoad = (await stores.dataLoads.list('wma-summaries', { limit: 10 })).find((l) => l.origin === 'seed');
    const restored = await restoreLoad(seedLoad?.id ?? 0, deps, STAFF);
    expect(restored.preview.counts.changed).toBe(1);

    expect(await pruneLoads(deps, new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect((await stores.dataLoads.list('wma-summaries', { limit: 10 })).map((l) => l.status)).toEqual([
      'applied',
      'superseded',
    ]);
  });
});

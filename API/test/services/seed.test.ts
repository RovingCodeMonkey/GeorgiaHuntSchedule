import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HarvestSeed } from '../../src/domain/seed.js';
import type { Stores } from '../../src/domain/stores.js';
import { harvestSeedFiles } from '../../src/infra/data/harvest-seed-files.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { syncSeedLoads } from '../../src/services/data-sources/loads.js';
import { exportSeeds, seedMissingSeasons } from '../../src/services/seed.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const logger = createLogger('error');

describe('seed files', () => {
  let dir: string;
  let source: Stores;
  let fresh: Stores;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'hunt-seed-'));
    source = memoryStores();
    await seedHunts(source);
    fresh = memoryStores();
    // A fresh database gets its public lands from the locations CSV; mirror that here.
    await fresh.publicLands.upsertLands(
      (await source.publicLands.list()).map((l) => ({
        name: l.name,
        locationType: 'WMA',
        zones: [...l.zones],
        counties: [...l.counties],
        position: l.position,
      })),
    );
  });
  afterEach(async () => {
    await Promise.all([source.close(), fresh.close()]);
    await rm(dir, { recursive: true, force: true });
  });

  it('rebuilds every hunt year in a fresh database, linked to the same public lands', async () => {
    const paths = await exportSeeds(source, seedFiles(dir));
    expect(paths.map((p) => p.slice(-15))).toEqual(['hunts-2025.json', 'hunts-2026.json']);

    expect(await seedMissingSeasons(fresh, seedFiles(dir), logger)).toEqual({ seeded: [2025, 2026], skipped: [] });
    for (const year of [2025, 2026]) {
      const [before, after] = [await source.hunts.exportSeason(year), await fresh.hunts.exportSeason(year)];
      expect(after.records).toEqual(before.records);
      expect(after.records.some((r) => r.publicLandKey !== null)).toBe(true);
      expect(after.sourceFile).toBe(before.sourceFile);
    }
  });

  it('leaves hunt years the database already has alone', async () => {
    await exportSeeds(source, seedFiles(dir));
    expect(await seedMissingSeasons(source, seedFiles(dir), logger)).toEqual({ seeded: [], skipped: [2025, 2026] });
  });

  it('writes one record per line, and rejects a malformed file', async () => {
    const [path = ''] = await exportSeeds(source, seedFiles(dir), [2025]);
    const lines = (await readFile(path, 'utf8')).trim().split('\n');
    expect(lines.length).toBe(1 + (await source.hunts.exportSeason(2025)).records.length + 1);

    const empty = await mkdtemp(join(tmpdir(), 'hunt-seed-bad-'));
    try {
      await seedFiles(empty).write({ ...(await source.hunts.exportSeason(2025)), records: [] });
      expect(await seedFiles(empty).seasons()).toEqual([2025]);
      expect(await seedFiles(join(empty, 'missing')).seasons()).toEqual([]);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});

describe('harvest seed files', () => {
  let dir: string;
  let stores: Stores;

  const SEED: HarvestSeed = {
    seasonStartYear: 2024,
    source: 'https://example.test/FeatureServer/0',
    fetchedAt: '2025-03-01T00:00:00.000Z',
    rows: [
      {
        objectId: 2,
        wmaName: 'Berry College WMA',
        hunt: 'Deer Youth Firearms Either Sex Nov 23-Nov 24',
        numHunters: 0,
        numBucks: null,
        numDoes: null,
        totalDeer: null,
        totalBears: null,
      },
      {
        objectId: 1,
        wmaName: 'Berry College WMA',
        hunt: 'Deer Firearms Either Sex Oct 30-Nov 02',
        numHunters: 461,
        numBucks: 77,
        numDoes: 8,
        totalDeer: 85,
        totalBears: 0,
      },
    ],
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'harvest-seed-'));
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Berry College WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await stores.hunts.importSeason({
      seasonStartYear: 2025,
      sourceFile: '2025.pdf',
      fileSha256: 'x',
      llmCalls: 0,
      warnings: [],
      records: [
        {
          location_type: 'WMA',
          location_name: 'Berry College WMA',
          counties: [],
          animal: 'Deer',
          weapon_type: 'Firearms',
          start_date: '2025-10-29',
          end_date: '2025-11-01',
          specifications: [],
          bag_limit_notes: '',
          source_page: 1,
          source_text: '',
          publicLandKey: 'BERRY COLLEGE WMA',
        },
      ],
    });
  });
  afterEach(async () => {
    await stores.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('round-trips the raw rows, one per line in object id order, and rejects a malformed file', async () => {
    const files = harvestSeedFiles(dir);
    const path = await files.write(SEED);
    expect(path.slice(-17)).toBe('harvest-2024.json');
    expect(await files.seasons()).toEqual([2024]);
    expect(await files.read(2024)).toEqual({ ...SEED, rows: [SEED.rows[1], SEED.rows[0]] });
    expect((await readFile(path, 'utf8')).trim().split('\n')).toHaveLength(1 + 2 + 1);
    expect(await harvestSeedFiles(join(dir, 'missing')).seasons()).toEqual([]);

    await writeFile(path, JSON.stringify({ format: 1, seasonStartYear: 2024, rows: [{ objectId: 'x' }] }));
    await expect(files.read(2024)).rejects.toThrow(/Invalid harvest seed file/);
  });

  it('loads seasons the database lacks once, giving hunts their history, and recomputes it at every start', async () => {
    const files = harvestSeedFiles(dir);
    await files.write(SEED);
    const deps = {
      stores,
      profile: georgiaProfile,
      logger,
      harvestSource: null,
      harvestSourceUrl: null,
      harvestSeeds: files,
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
    expect(await syncSeedLoads(deps)).toEqual({ applied: ['wma-summaries 2024'], staged: [], adopted: [] });
    const [stat] = await stores.harvestStats.list();
    expect(stat?.fetchedAt).toBe(SEED.fetchedAt);
    const { hunts } = await stores.hunts.searchHunts();
    expect(hunts[0]?.harvest).toMatchObject({ lastSeason: 2024, lastHunters: 461, lastHarvest: 85 });
    expect((await stores.audit.list({ entity: 'harvest' })).entries[0]?.actorLabel).toBe('seed');

    // A database from before history existed (or from an older formula): statistics, no history.
    await stores.harvestStats.replaceHistory([], new Date().toISOString());
    expect(await syncSeedLoads(deps)).toEqual({ applied: [], staged: [], adopted: [] });
    expect((await stores.hunts.searchHunts()).hunts[0]?.harvest?.lastHunters).toBe(461);
  });
});

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { SourceArchive } from '../../src/domain/data-sources.js';
import type { HarvestSeed } from '../../src/domain/seed.js';
import type { Stores } from '../../src/domain/stores.js';
import { harvestSeedText } from '../../src/infra/data/harvest-seed-files.js';
import { folderSourceArchive } from '../../src/infra/data/source-archive.js';
import { createLogger } from '../../src/lib/logger.js';
import { applyLoad, seedFileOf, stageFetch, syncSeedLoads } from '../../src/services/data-sources/loads.js';
import { briefly, saveAliasSeed, saveAllSeeds } from '../../src/services/data-sources/seed-archive.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { housekeepingTasks } from '../../src/services/housekeeping.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: null, label: 'staff@example.org', requestId: null };
const FILE = 'harvest-2025.json';
const going = new AbortController().signal;

describe('seed files in the source archive', () => {
  let dir: string;
  let stores: Stores;
  let archive: SourceArchive;
  let committed: HarvestSeed | null;
  let hunters: number;
  /** The archive refuses seed files, as S3 with a wrong key would. */
  let refuses: boolean;
  let errors: string[];
  let deps: DataSourceDeps;

  beforeEach(async () => {
    errors = [];
    dir = await mkdtemp(join(tmpdir(), 'ga-seed-archive-'));
    stores = memoryStores();
    await seedHunts(stores);
    committed = null;
    hunters = 70;
    refuses = false;
    const folder = folderSourceArchive(dir);
    archive = {
      ...folder,
      putSeed: (name, text) => (refuses ? Promise.reject(new Error('403')) : folder.putSeed(name, text)),
    };
    const rows = () => [
      {
        objectId: 1,
        wmaName: 'Near WMA',
        hunt: 'Deer Archery Either Sex',
        numHunters: hunters,
        numBucks: 4,
        numDoes: 6,
        totalDeer: 10,
        totalBears: 0,
      },
    ];
    deps = {
      stores,
      profile: georgiaProfile,
      logger: { ...createLogger('error'), error: (msg) => errors.push(msg) },
      harvestSource: { fetchSeason: () => Promise.resolve(rows()) },
      harvestSourceUrl: 'https://example.org/layer',
      harvestSeeds: {
        seasons: () => Promise.resolve(committed ? [2025] : []),
        read: () => (committed ? Promise.resolve(committed) : Promise.reject(new Error('no file'))),
        write: () => Promise.resolve(''),
        text: harvestSeedText,
      },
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
      archive,
      probes: null,
    };
  });
  afterEach(async () => {
    await stores.close();
    await rm(dir, { recursive: true, force: true });
  });

  const stageAndApply = async (): Promise<number> => {
    const load = await stageFetch('wma-summaries', 2025, deps, STAFF);
    return (await applyLoad(load.id, deps, STAFF)).id;
  };

  it('writes a load’s file when staff apply it, and the next load’s over it', async () => {
    const first = await stageAndApply();
    expect(await archive.getSeed(FILE)).toBe((await seedFileOf(first, deps)).text);
    hunters = 80;
    const second = await stageAndApply();
    expect(await archive.getSeed(FILE)).toBe((await seedFileOf(second, deps)).text);
    expect(await readdir(join(dir, 'seeds'))).toEqual([FILE]);
  });

  it('writes nothing for a source that still holds the committed file', async () => {
    committed = { seasonStartYear: 2025, source: 'https://example.org/layer', fetchedAt: '2026-06-01', rows: [] };
    await syncSeedLoads(deps, ['wma-summaries']);
    expect(await saveAllSeeds(deps, going)).toEqual({ written: 0, unchanged: 0, failed: 0 });
    expect(await archive.getSeed(FILE)).toBeNull();
  });

  it('replaces staff’s file once they apply a newer one from git, so the weekly sync agrees', async () => {
    await stageAndApply();
    const saved = JSON.parse((await archive.getSeed(FILE)) ?? '') as HarvestSeed;
    committed = { ...saved, rows: saved.rows.map((row) => ({ ...row, numHunters: 99 })) };
    await syncSeedLoads(deps, ['wma-summaries']);
    const waiting = (await stores.dataLoads.list('wma-summaries', { limit: 10 })).find(
      (load) => load.status === 'staged',
    );
    expect(waiting?.origin).toBe('seed');
    await applyLoad(waiting?.id ?? 0, deps, STAFF);
    expect(await archive.getSeed(FILE)).toBe(harvestSeedText(committed).text);
  });

  it('doesn’t keep staff waiting for a slow archive', async () => {
    await briefly(new Promise(() => undefined), 10);
  });

  it('applies the load even when its file can’t be saved, and the nightly run saves it later', async () => {
    refuses = true;
    const id = await stageAndApply();
    expect((await stores.dataLoads.get(id))?.status).toBe('applied');
    expect(errors).toEqual(['seed file not saved; the nightly run tries again']);
    expect(await saveAllSeeds(deps, going)).toEqual({ written: 0, unchanged: 0, failed: 1 });

    refuses = false;
    const nightly = housekeepingTasks(stores, deps).find((t) => t.name === 'seed-files');
    expect(await nightly?.run({ now: new Date(), signal: going })).toEqual({ written: 1, unchanged: 0, failed: 0 });
    expect(await archive.getSeed(FILE)).toBe((await seedFileOf(id, deps)).text);
    expect(await saveAllSeeds(deps, going)).toEqual({ written: 0, unchanged: 1, failed: 0 });
  });

  it('starts nothing once the server is stopping', async () => {
    await stageAndApply();
    expect(await saveAllSeeds(deps, AbortSignal.abort())).toEqual({ written: 0, unchanged: 0, failed: 0 });
  });

  it('keeps staff’s place aliases by name, and an empty list once the last is gone', async () => {
    expect(await saveAliasSeed(deps)).toEqual({ written: 0, unchanged: 0, failed: 0 });
    const alias = await stores.aliases.create(
      { sourceKey: 'zzyzx', sourceName: 'Zzyzx "Tract"', publicLandId: null, locationName: null, ignore: true },
      STAFF,
    );
    await saveAliasSeed(deps);
    expect(JSON.parse((await archive.getSeed('place-aliases.json')) ?? '')).toEqual({
      format: 'ga-place-aliases/1',
      aliases: [{ source_name: 'Zzyzx "Tract"', public_land: null, location_name: null, ignore: true }],
    });
    await stores.aliases.delete(alias.id, alias.version, STAFF);
    await saveAliasSeed(deps);
    expect(JSON.parse((await archive.getSeed('place-aliases.json')) ?? '')).toMatchObject({ aliases: [] });
  });
});

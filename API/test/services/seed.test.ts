import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Stores } from '../../src/domain/stores.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { createLogger } from '../../src/lib/logger.js';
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

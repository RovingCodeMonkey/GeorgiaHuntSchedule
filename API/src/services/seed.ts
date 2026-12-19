/**
 * Committed seed data (`SeedFiles`): loads verified hunt years into a database that doesn't
 * have them, imports a held year again when its file changed, and refreshes the seed from the
 * database after a booklet import.
 */
import type { RutSeedFiles, SeedFiles, ZoneMapSeedFiles } from '../domain/seed.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { heldBooklet } from './booklet.js';
import { relinkHarvestStats } from './harvest-stats.js';

export interface SeedResult {
  /** Years loaded from their file: missing ones, and held ones whose file changed (`reloaded`). */
  readonly seeded: readonly number[];
  /** Held years whose changed file was imported again. */
  readonly reloaded: readonly number[];
  /** Held years left alone: the file is the one loaded, or the year holds another booklet's hunts. */
  readonly skipped: readonly number[];
}

/**
 * Loads the committed hunt years. A year the database lacks is imported. A held year is imported again when its
 * file changed since it was last loaded (`seed_files` key `hunts-YYYY`; never recorded counts as changed, once)
 * **and** the year's latest import read the same booklet the file did (`heldBooklet`): a parser fix then reaches
 * every database, while a newer booklet staff uploaded is never overwritten by an older seed (a warning instead).
 * The import keeps ids, marks and staff rows (`importSeasonTx`); rows the file no longer has stay (merge).
 */
export async function seedMissingSeasons(stores: Stores, seeds: SeedFiles, logger: Logger): Promise<SeedResult> {
  const present = new Set(await stores.hunts.seasons());
  const seeded: number[] = [];
  const reloaded: number[] = [];
  const skipped: number[] = [];
  for (const year of await seeds.seasons()) {
    const sha256 = await seeds.sha256(year);
    if (present.has(year)) {
      if ((await stores.hunts.seasonSeedHash(year)) === sha256) {
        skipped.push(year);
        continue;
      }
      const seed = await seeds.read(year);
      const held = await heldBooklet(stores, year);
      if (held !== null && held.sha256 !== seed.fileSha256) {
        logger.warn('seed file changed but the hunt year holds another booklet; left alone', {
          season: year,
          held: held.file,
          seed: seed.sourceFile,
        });
        skipped.push(year);
        continue;
      }
      const summary = await stores.hunts.importSeason(seed);
      await stores.hunts.setSeasonSeedHash(year, sha256);
      await relinkHarvestStats(stores, year);
      logger.info('reloaded changed hunt year seed', {
        season: year,
        updated: summary.rowsUpdated,
        inserted: summary.rowsInserted,
        replaced: summary.rowsReplaced,
      });
      reloaded.push(year);
      seeded.push(year);
      continue;
    }
    const summary = await stores.hunts.importSeason(await seeds.read(year));
    await stores.hunts.setSeasonSeedHash(year, sha256);
    await relinkHarvestStats(stores, year); // statistics may have been imported before the hunts
    logger.info('seeded hunt year', { season: year, rows: summary.rowsInserted });
    seeded.push(year);
  }
  return { seeded, reloaded, skipped };
}

/** Writes the seed for the given hunt years (default: every year in the database). Returns the paths. */
export async function exportSeeds(stores: Stores, seeds: SeedFiles, years?: readonly number[]): Promise<string[]> {
  const paths: string[] = [];
  for (const year of years ?? (await stores.hunts.seasons())) {
    paths.push(await seeds.write(await stores.hunts.exportSeason(year)));
  }
  return paths;
}

/**
 * Loads each committed zone map (hunt year and layer) the database doesn't have yet. Like hunt
 * years, a stored one is left alone: re-run `extract-zones` to replace it.
 */
export async function seedMissingZoneMaps(
  stores: Stores,
  seeds: ZoneMapSeedFiles,
  layers: readonly string[],
  logger: Logger,
): Promise<number> {
  const present = new Set((await stores.zoneMaps.list()).map((m) => `${m.layer}:${String(m.seasonStartYear)}`));
  let seeded = 0;
  for (const layer of layers) {
    for (const [year, seed] of await seeds.read(layer)) {
      if (present.has(`${layer}:${String(year)}`)) continue;
      await stores.zoneMaps.replace(layer, seed);
      logger.info('seeded zone map', { season: year, layer, zones: seed.zones.length });
      seeded++;
    }
  }
  return seeded;
}

/** Writes the database's zone maps (default: every hunt year) to the seed files. Returns the paths. */
export async function exportZoneMapSeeds(
  stores: Stores,
  seeds: ZoneMapSeedFiles,
  years?: readonly number[],
): Promise<string[]> {
  const wanted = years ?? [...new Set((await stores.zoneMaps.list()).map((m) => m.seasonStartYear))];
  const paths: string[] = [];
  for (const year of wanted) {
    for (const { layer, seed } of await stores.zoneMaps.forSeason(year)) paths.push(await seeds.write(layer, seed));
  }
  return paths;
}

/** Writes the rut map in use to the seed file. Returns the path, or null when none is stored. */
export async function exportRutSeed(stores: Stores, seeds: RutSeedFiles): Promise<string | null> {
  const seed = await stores.rut.active();
  return seed ? seeds.write(seed) : null;
}

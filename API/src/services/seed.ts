/**
 * Committed seed data (`SeedFiles`): loads verified hunt years into a database that doesn't
 * have them, and refreshes the seed from the database after a booklet import.
 */
import type { RutSeedFiles, SeedFiles, ZoneMapSeedFiles } from '../domain/seed.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { relinkHarvestStats } from './harvest-stats.js';

export interface SeedResult {
  readonly seeded: readonly number[];
  /** Years already in the database (left alone: a booklet import there may be newer). */
  readonly skipped: readonly number[];
}

/** Imports each seeded hunt year the database doesn't have yet. */
export async function seedMissingSeasons(stores: Stores, seeds: SeedFiles, logger: Logger): Promise<SeedResult> {
  const present = new Set(await stores.hunts.seasons());
  const seeded: number[] = [];
  const skipped: number[] = [];
  for (const year of await seeds.seasons()) {
    if (present.has(year)) {
      skipped.push(year);
      continue;
    }
    const summary = await stores.hunts.importSeason(await seeds.read(year));
    await relinkHarvestStats(stores, year); // statistics may have been imported before the hunts
    logger.info('seeded hunt year', { season: year, rows: summary.rowsInserted });
    seeded.push(year);
  }
  return { seeded, skipped };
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

/**
 * Loads the committed rut map when the database has no map with its source key. A stored one is
 * left alone (staff may have corrected a county). Returns whether it was loaded.
 */
export async function seedMissingRut(stores: Stores, seeds: RutSeedFiles, logger: Logger): Promise<boolean> {
  const seed = await seeds.read();
  if (!seed || (await stores.rut.keys()).includes(seed.source.key)) return false;
  await stores.rut.replace(seed);
  logger.info('seeded rut map', { source: seed.source.key, counties: seed.counties.length });
  return true;
}

/** Writes the rut map in use to the seed file. Returns the path, or null when none is stored. */
export async function exportRutSeed(stores: Stores, seeds: RutSeedFiles): Promise<string | null> {
  const seed = await stores.rut.active();
  return seed ? seeds.write(seed) : null;
}

/**
 * What DNR says about each property (domain/wma-info.ts): matching its rows to public lands and
 * loading the committed seed.
 */
import type { BookletProfile } from '../config/profile.js';
import type { WmaInfoSeedFiles } from '../domain/seed.js';
import type { Stores } from '../domain/stores.js';
import { WmaInfoSeedSchema, type WmaInfoSeed } from '../domain/wma-info.js';
import type { Logger } from '../lib/logger.js';
import { matchWmaNames } from './area-harvest.js';

/**
 * Each row's public land (by row index): DNR's `Crosswalk` name (the booklet's spelling) first,
 * then its property name. Returns the rows that matched no land by name.
 */
export async function matchWmaInfo(
  stores: Stores,
  seed: WmaInfoSeed,
  profile: BookletProfile,
): Promise<{ lands: Map<number, number>; unmatched: string[] }> {
  const names = seed.rows.flatMap((r) => (r.crosswalk ? [r.crosswalk, r.name] : [r.name]));
  const { lands: byName } = await matchWmaNames(stores, names, profile);
  const lands = new Map<number, number>();
  const unmatched: string[] = [];
  seed.rows.forEach((row, index) => {
    const landId = (row.crosswalk ? byName.get(row.crosswalk) : undefined) ?? byName.get(row.name);
    if (landId === undefined) unmatched.push(row.crosswalk ?? row.name);
    else lands.set(index, landId);
  });
  return { lands, unmatched: unmatched.sort() };
}

/** Stores the property info, matched to public lands. */
export async function importWmaInfo(
  stores: Stores,
  seed: WmaInfoSeed,
  profile: BookletProfile,
): Promise<{ matched: number; unmatched: string[] }> {
  const { lands, unmatched } = await matchWmaInfo(stores, seed, profile);
  await stores.dnrInfo.replace(seed, lands);
  return { matched: new Set(lands.values()).size, unmatched };
}

/**
 * Loads the committed property info when the stored copy differs from the file (a re-fetch, new
 * public lands are matched at the next change). Run after public lands are seeded. Returns
 * whether it loaded.
 */
export async function seedWmaInfo(
  stores: Stores,
  files: WmaInfoSeedFiles,
  profile: BookletProfile,
  logger: Logger,
): Promise<boolean> {
  const read = await files.read();
  if (!read) return false;
  const seed = WmaInfoSeedSchema.parse(read);
  if ((await stores.areaHarvest.storedSeed(seed.source.key)) === JSON.stringify(seed)) return false;
  const { matched, unmatched } = await importWmaInfo(stores, seed, profile);
  logger.info('seeded DNR property info', { lands: matched, unmatched: unmatched.length });
  return true;
}

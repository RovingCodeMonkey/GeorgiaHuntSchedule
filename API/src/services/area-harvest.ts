/**
 * Harvest around an area (see domain/county-harvest.ts): loading DNR's bear summaries, with their
 * WMA names matched to public lands the way check-in statistics are (`createAreaResolver`).
 */
import type { BookletProfile } from '../config/profile.js';
import { BearHarvestSeedSchema, type BearHarvestSeed } from '../domain/county-harvest.js';
import type { BearHarvestSeedFiles } from '../domain/seed.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { createAreaResolver } from './harvest-names.js';

/** DNR's WMA names → public land ids; names without a land (or only a hunt name) are left out. */
export async function matchBearWmas(
  stores: Stores,
  seed: BearHarvestSeed,
  profile: BookletProfile,
): Promise<{ lands: Map<string, number>; unmatched: string[] }> {
  const [huntPlaces, lands] = await Promise.all([
    stores.harvestStats.historyCandidates(),
    stores.publicLands.listDetailed(),
  ]);
  const resolve = createAreaResolver({
    huntPlaces,
    lands: lands.map((l) => ({ id: l.id, name: l.name })),
    aliases: profile.harvest.areaAliases,
  });
  const names = [...new Set(seed.seasons.flatMap((s) => s.wmas.map((w) => w.wma)))].sort();
  const matched = new Map<string, number>();
  const unmatched: string[] = [];
  for (const name of names) {
    const landId = resolve(name)?.publicLandId ?? null;
    if (landId === null) unmatched.push(name);
    else matched.set(name, landId);
  }
  return { lands: matched, unmatched };
}

/**
 * Loads the committed bear summaries when the stored copy differs from the file (a new season, a
 * fix), matching WMA names to public lands. Run after hunts and public lands are seeded. Returns
 * whether it loaded.
 */
export async function seedBearHarvest(
  stores: Stores,
  files: BearHarvestSeedFiles,
  profile: BookletProfile,
  logger: Logger,
): Promise<boolean> {
  const read = await files.read();
  if (!read) return false;
  const seed = BearHarvestSeedSchema.parse(read); // the stored copy is the parsed one, keys in schema order
  if ((await stores.areaHarvest.storedSeed(seed.source.key)) === JSON.stringify(seed)) return false;
  const { lands, unmatched } = await matchBearWmas(stores, seed, profile);
  await stores.areaHarvest.replaceBear(seed, lands);
  logger.info('seeded bear harvest', {
    seasons: seed.seasons.length,
    wmasMatched: lands.size,
    wmasUnmatched: unmatched.join(', '),
  });
  return true;
}

/**
 * Harvest around an area (see domain/county-harvest.ts): loading DNR's bear summaries, with their
 * WMA names matched to public lands the way check-in statistics are (`createAreaResolver`).
 */
import type { MultiPolygon, Polygon } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import { countyKey } from '../domain/county-graph.js';
import {
  areaSqMi,
  BEAR_SOURCE_KEY,
  BearHarvestSeedSchema,
  toNearbyHarvest,
  type BearHarvestSeed,
  type NearbyHarvest,
} from '../domain/county-harvest.js';
import type { BearHarvestSeedFiles } from '../domain/seed.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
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

/** A county outline (`seed/ga-counties.geojson`). */
interface CountyOutline {
  readonly properties: { readonly name: string };
  readonly geometry: Polygon | MultiPolygon;
}

/**
 * Gives every stored county without an area its outline's (square miles). Runs at start-up after
 * the sources that create counties; a county added later gets its area at the next start.
 */
export async function seedCountyAreas(
  stores: Stores,
  outlines: { readonly features: readonly CountyOutline[] } | null,
  logger: Logger,
): Promise<number> {
  if (!outlines) return 0;
  const areas = new Map(outlines.features.map((f) => [countyKey(f.properties.name), areaSqMi(f.geometry)]));
  const set = await stores.areaHarvest.fillCountyAreas(areas);
  if (set > 0) logger.info('stored county areas', { counties: set });
  return set;
}

/** Bear harvest around an area is shown on Bear hunts at a public land only (never Deer at the same land). */
export function bearLandOf(hunt: Pick<StoredHunt, 'animal' | 'publicLandId'>): number | null {
  return hunt.animal.toLowerCase() === 'bear' ? hunt.publicLandId : null;
}

/** Bear harvest around each land (lands with nothing to show, or no stored bear source, are left out). */
export async function landsBearHarvest(stores: Stores, landIds: readonly number[]): Promise<Map<number, NearbyHarvest>> {
  if (landIds.length === 0) return new Map();
  const [areas, source] = await Promise.all([
    stores.areaHarvest.bearAreas(landIds),
    stores.areaHarvest.source(BEAR_SOURCE_KEY),
  ]);
  if (!source) return new Map();
  return new Map([...areas].map(([id, area]) => [id, toNearbyHarvest(area, source)]));
}

/** Each hunt's bear harvest around its land (null for other animals, or lands with nothing to show). */
export async function huntBearHarvest(
  stores: Stores,
  hunts: readonly StoredHunt[],
): Promise<Map<number, NearbyHarvest | null>> {
  const areas = await landsBearHarvest(
    stores,
    hunts.map(bearLandOf).filter((id): id is number => id !== null),
  );
  return new Map(
    hunts.map((h) => {
      const land = bearLandOf(h);
      return [h.id, land === null ? null : (areas.get(land) ?? null)];
    }),
  );
}

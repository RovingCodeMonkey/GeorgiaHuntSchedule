/**
 * Harvest around an area (see domain/county-harvest.ts): loading DNR's bear summaries and Game Check
 * turkey springs, with their WMA names matched to public lands the way check-in statistics are
 * (`createAreaResolver`).
 */
import type { MultiPolygon, Polygon } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import { countyKey } from '../domain/county-graph.js';
import {
  areaSqMi,
  BEAR_SOURCE_KEY,
  BearHarvestSeedSchema,
  toNearbyBearHarvest,
  toNearbyTurkeyHarvest,
  TURKEY_SOURCE_KEY,
  turkeyWmaName,
  type BearHarvestSeed,
  type NearbyBearHarvest,
  type NearbyHarvest,
  type NearbyTurkeyHarvest,
  type TurkeySpring,
} from '../domain/county-harvest.js';
import type { LooseMatch } from '../domain/data-sources.js';
import type { BearHarvestSeedFiles } from '../domain/seed.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { areaKey } from '../parser/text.js';
import { createAreaResolver } from './harvest-names.js';
import { areaAliasesOf, type AreaAliases } from './place-aliases.js';

/** What matching a source's WMA names found. */
export interface WmaNameMatches {
  readonly lands: Map<string, number>;
  readonly unmatched: string[];
  /** Names matched other than exactly (for a preview to show). */
  readonly loose: LooseMatch[];
  /** Names staff marked "not one of ours" (only with staff aliases). */
  readonly ignored: string[];
}

/**
 * DNR's WMA names → public land ids, matched the way check-in statistics are; names without a land
 * (or only a hunt name) are left out. `fallback` gives another name to try (a tract's WMA).
 * `aliases`: staff's on top of the profile's (`areaAliasesOf`); without them, the profile's only.
 */
export async function matchWmaNames(
  stores: Stores,
  names: readonly string[],
  profile: BookletProfile,
  fallback: (name: string) => string | null = () => null,
  aliases: AreaAliases | null = null,
): Promise<WmaNameMatches> {
  const [huntPlaces, lands] = await Promise.all([
    stores.harvestStats.historyCandidates(),
    stores.publicLands.listDetailed(),
  ]);
  const resolve = createAreaResolver({
    huntPlaces,
    lands: lands.map((l) => ({ id: l.id, name: l.name })),
    aliases: aliases?.aliases ?? profile.harvest.areaAliases,
  });
  const matched = new Map<string, number>();
  const unmatched: string[] = [];
  const loose: LooseMatch[] = [];
  const ignored: string[] = [];
  for (const name of [...new Set(names)].sort()) {
    if (aliases?.ignored.has(areaKey(name))) {
      ignored.push(name);
      continue;
    }
    const other = fallback(name);
    const own = resolve(name);
    const found = own?.publicLandId != null ? own : other === null ? null : resolve(other);
    if (found?.publicLandId == null) {
      unmatched.push(name);
      continue;
    }
    matched.set(name, found.publicLandId);
    if (found !== own || found.method !== 'exact') {
      loose.push({ sourceName: name, matchedName: found.matchedName, method: found === own ? found.method : 'parent' });
    }
  }
  return { lands: matched, unmatched, loose, ignored };
}

/** The bear summaries' WMA names → public land ids. */
export function matchBearWmas(
  stores: Stores,
  seed: BearHarvestSeed,
  profile: BookletProfile,
): Promise<{ lands: Map<string, number>; unmatched: string[] }> {
  return matchWmaNames(
    stores,
    seed.seasons.flatMap((s) => s.wmas.map((w) => w.wma)),
    profile,
  );
}

/**
 * A turkey spring's WMA rows (`turkeyWmaName`) → public land ids; a tract falls back to its WMA.
 * Staff's place aliases count (and their "not one of ours").
 */
export async function matchTurkeyWmas(
  stores: Stores,
  spring: TurkeySpring,
  profile: BookletProfile,
): Promise<WmaNameMatches> {
  const parents = new Map(spring.wmas.filter((w) => w.tract).map((w) => [turkeyWmaName(w), w.name]));
  return matchWmaNames(
    stores,
    spring.wmas.map(turkeyWmaName),
    profile,
    (name) => parents.get(name) ?? null,
    await areaAliasesOf(stores, profile),
  );
}

/**
 * Stores one turkey spring, its WMA rows matched to public lands. The `turkey` data source applies
 * it (services/data-sources/turkey.ts); nothing else should.
 */
export async function importTurkeySpring(
  stores: Stores,
  spring: TurkeySpring,
  profile: BookletProfile,
): Promise<{ matched: number; unmatched: string[] }> {
  const { lands, unmatched } = await matchTurkeyWmas(stores, spring, profile);
  await stores.areaHarvest.replaceTurkeySpring(spring, lands);
  return { matched: lands.size, unmatched };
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
export interface CountyOutline {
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

/** The animals harvest around an area is shown for. */
export type NearbyAnimal = 'bear' | 'turkey';

/**
 * Harvest around an area is shown on Bear and Turkey hunts at a public land only (never Deer at the
 * same land): the animal and land, or null.
 */
export function nearbyLandOf(
  hunt: Pick<StoredHunt, 'animal' | 'publicLandId'>,
): { animal: NearbyAnimal; landId: number } | null {
  const animal = hunt.animal.toLowerCase();
  if (hunt.publicLandId === null || (animal !== 'bear' && animal !== 'turkey')) return null;
  return { animal, landId: hunt.publicLandId };
}

/** Bear harvest around each land (lands with nothing to show, or no stored bear source, are left out). */
export async function landsBearHarvest(
  stores: Stores,
  landIds: readonly number[],
): Promise<Map<number, NearbyBearHarvest>> {
  if (landIds.length === 0) return new Map();
  const [areas, source] = await Promise.all([
    stores.areaHarvest.bearAreas(landIds),
    stores.areaHarvest.source(BEAR_SOURCE_KEY),
  ]);
  if (!source) return new Map();
  return new Map([...areas].map(([id, area]) => [id, toNearbyBearHarvest(area, source)]));
}

/** Turkey harvest around each land (lands with nothing to show, or no stored turkey source, are left out). */
export async function landsTurkeyHarvest(
  stores: Stores,
  landIds: readonly number[],
): Promise<Map<number, NearbyTurkeyHarvest>> {
  if (landIds.length === 0) return new Map();
  const [areas, source] = await Promise.all([
    stores.areaHarvest.turkeyAreas(landIds),
    stores.areaHarvest.source(TURKEY_SOURCE_KEY),
  ]);
  if (!source) return new Map();
  return new Map([...areas].map(([id, area]) => [id, toNearbyTurkeyHarvest(area, source)]));
}

/** Each hunt's harvest around its land (null for other animals, or lands with nothing to show). */
export async function huntNearbyHarvest(
  stores: Stores,
  hunts: readonly StoredHunt[],
): Promise<Map<number, NearbyHarvest | null>> {
  const lands = (animal: NearbyAnimal): number[] =>
    hunts.flatMap((h) => {
      const of = nearbyLandOf(h);
      return of?.animal === animal ? [of.landId] : [];
    });
  const [bear, turkey] = await Promise.all([
    landsBearHarvest(stores, lands('bear')),
    landsTurkeyHarvest(stores, lands('turkey')),
  ]);
  return new Map(
    hunts.map((h) => {
      const of = nearbyLandOf(h);
      if (!of) return [h.id, null];
      return [h.id, (of.animal === 'bear' ? bear.get(of.landId) : turkey.get(of.landId)) ?? null];
    }),
  );
}

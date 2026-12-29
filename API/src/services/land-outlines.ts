/**
 * Land outlines and DNR's designated areas, stored from a `land-outlines` load (services/data-sources/
 * land-outlines.ts): the committed files at start-up through the seed rule, a fetch staff applied, or
 * `npm run import-land-shapes`. Building them from the published layers is `land-outline-build.ts`.
 */
import type { BookletProfile } from '../config/profile.js';
import type { CorpsAreasSeed } from '../domain/corps-areas.js';
import { LAND_AREAS_SEED_KEY, type SeedLandArea } from '../domain/land-areas.js';
import type { LandOutlinesLoad } from '../domain/land-outline-load.js';
import {
  LAND_SHAPES_SEED_KEY,
  type LandOutlinesSeed,
  type PublishedLandShapes,
  type SeedLandOutline,
  type SeedOutlinesResult,
} from '../domain/land-outlines.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { areaKey } from '../parser/text.js';
import { buildLandOutlines, type OutlineBuild, type OutlineBuildInput } from './land-outline-build.js';

/** The file's outlines on our lands (by exact name key), and the names no land has. */
export async function seedOutlinesForLands(
  stores: Stores,
  seed: LandOutlinesSeed,
): Promise<{ outlines: SeedLandOutline[]; unknown: string[] }> {
  const byKey = new Map((await stores.publicLands.listDetailed()).map((l) => [l.nameKey, l.id]));
  const outlines: SeedLandOutline[] = [];
  const unknown: string[] = [];
  for (const f of seed.features) {
    const landId = byKey.get(areaKey(f.properties.land));
    if (landId === undefined) {
      unknown.push(f.properties.land);
      continue;
    }
    outlines.push({
      landId,
      source: f.properties.source,
      sourceName: f.properties.source_name,
      basis: f.properties.basis,
      parent: f.properties.parent,
      geometry: f.geometry,
    });
  }
  return { outlines, unknown };
}

/** `buildLandOutlines` for our profile, which the server runs in a thread (`StaffJobs.buildOutlines`). */
export type BuildOutlines = (input: Omit<OutlineBuildInput, 'profile'>) => Promise<OutlineBuild>;

/** The published layers (and the Corps' hunting areas read off its maps) matched to our lands as they are now. */
export async function outlineBuildOf(
  stores: Stores,
  profile: BookletProfile,
  published: PublishedLandShapes,
  corpsAreas: CorpsAreasSeed | null = null,
  build: BuildOutlines = (input) => Promise.resolve(buildLandOutlines({ ...input, profile })),
): Promise<OutlineBuild> {
  return build({
    lands: (await stores.publicLands.listDetailed()).map(({ id, name }) => ({ id, name })),
    huntPlaces: await stores.harvestStats.historyCandidates(),
    published: published.outlines,
    areas: published.areas,
    corps: published.corps ?? null,
    corpsAreas,
  });
}

/** What storing a load did. */
export interface StoredOutlines {
  readonly outlines: SeedOutlinesResult;
  readonly areas: number;
  /** Lands the load names that we don't hold (renamed or deleted since it was built). */
  readonly unknownLands: readonly string[];
}

/**
 * Stores a load's outlines and designated areas, by exact land name, in place of every land's earlier
 * ones (lands left out lose theirs). Lands where staff uploaded a shape or hid the outline keep it held
 * back. `hashes` are what `seed_files` records for each file (the committed file's, for start-up's
 * adoption check). Run after public lands are seeded and before anything reads land points or shapes.
 */
export async function storeLandOutlines(
  stores: Stores,
  input: LandOutlinesLoad,
  hashes: { readonly outlines: string; readonly areas: string },
  logger: Logger,
): Promise<StoredOutlines> {
  const { outlines, unknown } = await seedOutlinesForLands(stores, input.outlines);
  const result = await stores.outlines.replaceSeed(outlines, LAND_SHAPES_SEED_KEY, hashes.outlines);
  const byKey = new Map((await stores.publicLands.listDetailed()).map((l) => [l.nameKey, l.id]));
  const areas: SeedLandArea[] = [];
  const unknownAreaLands = new Set<string>();
  for (const f of input.areas.features) {
    const landId = byKey.get(areaKey(f.properties.land));
    if (landId === undefined) unknownAreaLands.add(f.properties.land);
    else areas.push({ landId, name: f.properties.name, designation: f.properties.designation, geometry: f.geometry });
  }
  const stored = await stores.outlines.replaceAreas(areas, LAND_AREAS_SEED_KEY, hashes.areas);
  const unknownLands = [...new Set([...unknown, ...unknownAreaLands])].sort((a, b) => a.localeCompare(b));
  logger.info('stored land outlines', { ...result, areas: stored, unknownLands: unknownLands.length });
  if (unknownLands.length > 0) logger.warn('land outlines name lands we lack', { lands: unknownLands });
  return { outlines: result, areas: stored, unknownLands };
}

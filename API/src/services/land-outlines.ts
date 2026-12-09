/**
 * Loading the committed land outlines (`seed/land-shapes.geojson`, domain/land-outlines.ts) at start-up.
 * Building the file is `land-outline-build.ts` (`npm run import-land-shapes`).
 */
import { LAND_SHAPES_SEED_KEY, type LandOutlinesSeed, type SeedLandOutline } from '../domain/land-outlines.js';
import { LAND_AREAS_SEED_KEY, type SeedLandArea } from '../domain/land-areas.js';
import type { LandAreasSeedFiles, LandShapesSeedFiles } from '../domain/seed.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { areaKey } from '../parser/text.js';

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

/**
 * Loads the committed outlines when the file changed since the last load (its hash). Lands where staff
 * uploaded a shape or hid the outline keep it held back. Run after public lands are seeded and before
 * anything reads land points or shapes (the acorn survey's ecoregions). Returns whether it loaded.
 */
export async function seedLandOutlines(stores: Stores, files: LandShapesSeedFiles, logger: Logger): Promise<boolean> {
  const read = await files.read();
  if (!read) return false;
  if ((await stores.outlines.seedHash(LAND_SHAPES_SEED_KEY)) === read.sha256) return false;
  const { outlines, unknown } = await seedOutlinesForLands(stores, read.seed);
  const result = await stores.outlines.replaceSeed(outlines, LAND_SHAPES_SEED_KEY, read.sha256);
  logger.info('seeded land outlines', { ...result, unknownLands: unknown.length });
  if (unknown.length > 0) logger.warn('land outlines name lands we lack', { lands: unknown });
  return true;
}

/**
 * Loads the committed designated areas (`seed/land-areas.geojson`) when the file changed since the
 * last load, after the outlines (by exact land name, as they are). Returns whether it loaded.
 */
export async function seedLandAreas(stores: Stores, files: LandAreasSeedFiles, logger: Logger): Promise<boolean> {
  const read = await files.read();
  if (!read) return false;
  if ((await stores.outlines.seedHash(LAND_AREAS_SEED_KEY)) === read.sha256) return false;
  const byKey = new Map((await stores.publicLands.listDetailed()).map((l) => [l.nameKey, l.id]));
  const areas: SeedLandArea[] = [];
  const unknown = new Set<string>();
  for (const f of read.seed.features) {
    const landId = byKey.get(areaKey(f.properties.land));
    if (landId === undefined) unknown.add(f.properties.land);
    else areas.push({ landId, name: f.properties.name, designation: f.properties.designation, geometry: f.geometry });
  }
  const stored = await stores.outlines.replaceAreas(areas, LAND_AREAS_SEED_KEY, read.sha256);
  logger.info('seeded land areas', { stored, unknownLands: unknown.size });
  if (unknown.size > 0) logger.warn('land areas name lands we lack', { lands: [...unknown] });
  return true;
}

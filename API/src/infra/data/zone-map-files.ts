/**
 * Committed zone map data in the seed folder:
 *  - `ga-counties.geojson`: every county outline (U.S. Census Bureau, public domain);
 *  - `<kind>-YYYY.json` (`deer-zones-2026.json`, `bear-zones-2026.json`): which county is in
 *    which zone that hunt year.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';
import type { ZoneMapSeedFiles } from '../../domain/seed.js';
import { ZoneMapSeedSchema, type ZoneMapSeed } from '../../domain/zone-map.js';

export const COUNTIES_FILE = 'ga-counties.geojson';

export const zoneMapFileName = (kind: string, seasonStartYear: number): string =>
  `${kind}-${String(seasonStartYear)}.json`;

const CountiesSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(
    z.object({
      type: z.literal('Feature'),
      properties: z.object({ name: z.string().min(1) }).loose(),
      geometry: z.object({
        type: z.enum(['Polygon', 'MultiPolygon']),
        coordinates: z.array(z.unknown()),
      }),
    }),
  ),
});

export type CountyShapes = FeatureCollection<Polygon | MultiPolygon, { name: string }>;

/** The outlines' county names (Georgia's 159); empty when the file is missing. */
export async function readCountyNames(seedDir: string): Promise<string[]> {
  return (await readCountyShapes(seedDir))?.features.map((f) => f.properties.name) ?? [];
}

/** County outlines; null when the file is missing. */
export async function readCountyShapes(seedDir: string): Promise<CountyShapes | null> {
  const text = await readFile(join(seedDir, COUNTIES_FILE), 'utf8').catch(() => null);
  if (text === null) return null;
  const parsed = CountiesSchema.parse(JSON.parse(text));
  return {
    type: 'FeatureCollection',
    features: parsed.features.map((f) => ({
      type: 'Feature',
      properties: { name: f.properties.name },
      geometry: f.geometry as Polygon | MultiPolygon,
    })),
  };
}

/** County outlines only change with a deploy: read them once per seed folder (a failed read is tried again). */
const countyCache = new Map<string, Promise<CountyShapes | null>>();
export function cachedCountyShapes(seedDir: string): Promise<CountyShapes | null> {
  let shapes = countyCache.get(seedDir);
  if (!shapes) {
    shapes = readCountyShapes(seedDir);
    shapes.catch(() => countyCache.delete(seedDir));
    countyCache.set(seedDir, shapes);
  }
  return shapes;
}

/** Every hunt year's zone map of one kind ("deer-zones") in the folder; a missing folder has none. */
export async function readZoneMaps(seedDir: string, kind: string): Promise<Map<number, ZoneMapSeed>> {
  const names = await readdir(seedDir).catch(() => [] as string[]);
  const prefix = kind.replace(/[^a-z0-9-]/gi, '');
  const isSeed = (name: string): boolean =>
    name.startsWith(`${prefix}-`) && /^\d{4}\.json$/.test(name.slice(prefix.length + 1));
  const out = new Map<number, ZoneMapSeed>();
  for (const name of names.filter(isSeed).sort()) {
    const seed = ZoneMapSeedSchema.parse(JSON.parse(await readFile(join(seedDir, name), 'utf8')));
    out.set(seed.seasonStartYear, seed);
  }
  return out;
}

export async function writeZoneMap(seedDir: string, kind: string, seed: ZoneMapSeed): Promise<string> {
  const path = join(seedDir, zoneMapFileName(kind, seed.seasonStartYear));
  await writeFile(path, `${JSON.stringify(ZoneMapSeedSchema.parse(seed), null, 2)}\n`);
  return path;
}

/** The seed folder's zone maps as the `ZoneMapSeedFiles` port. */
export function zoneMapSeedFiles(seedDir: string): ZoneMapSeedFiles {
  return {
    read: (layer) => readZoneMaps(seedDir, layer),
    write: (layer, seed) => writeZoneMap(seedDir, layer, seed),
  };
}

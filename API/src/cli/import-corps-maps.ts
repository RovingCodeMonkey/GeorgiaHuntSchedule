/**
 * Reads the Corps of Engineers projects' hunting areas from the sources in
 * `seed/corps-map-sources.json` (`domain/corps-map-sources.ts`) and writes them to
 * `seed/corps-hunting-areas.geojson` (commit it, then run `import-land-shapes`, which makes them the
 * lands' outlines and named areas). Pieces outside Georgia (a lake's Alabama or South Carolina shore)
 * are left out.
 *  - `geopdf`: each map's area is its legend's "Hunting Area" fill, traced and put on the map's own
 *    coordinates; a note printed beside the map becomes the area's designation unless the source gives one.
 *  - `fit`: the source's areas, read by colour and put on the ground by its control points.
 *  - `layer`: the ArcGIS layer's pieces, fetched politely (`--no-fetch` keeps what the file holds).
 * Map files are found by SHA-256 in the `--maps` folder (the Corps' sites refuse automated requests, so
 * download them in a browser); a source whose map isn't there keeps its committed areas.
 *   npm run import-corps-maps -- --maps <folder> [--land "<public land>"] [--no-fetch] [--dry-run]
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import type { MultiPolygon, Polygon } from 'geojson';
import { loadConfig } from '../config/env.js';
import {
  CORPS_AREAS_FORMAT,
  CorpsAreasSeedSchema,
  HUNTING_AREA_DESIGNATION,
  type CorpsAreaFeature,
  type CorpsAreasSeed,
} from '../domain/corps-areas.js';
import type { CorpsMapSource, LayerSource } from '../domain/corps-map-sources.js';
import { areaSqMi } from '../domain/county-harvest.js';
import { readCorpsAreas, readCorpsMapSources, writeCorpsAreas } from '../infra/data/corps-area-files.js';
import { publicLandsSeedFiles } from '../infra/data/public-land-files.js';
import { readCountyShapes } from '../infra/data/zone-map-files.js';
import { ArcgisClient } from '../infra/harvest/arcgis-client.js';
import { readGeoMap, readMapImage } from '../infra/pdf/geo-raster.js';
import { createLogger } from '../lib/logger.js';
import {
  filledPolygons,
  fitAreaPolygons,
  fittedRaster,
  layerAreas,
  legendColor,
  mapAreaName,
  mapNote,
  piecesInside,
  type LayerPiece,
  type LonLat,
} from '../services/corps-maps.js';

/** The source credited for every Corps map read. */
const SOURCE = {
  key: 'usace',
  name: 'US Army Corps of Engineers hunting maps',
  url: 'https://www.usace.army.mil/Missions/Civil-Works/Recreation/',
  version: 'Project hunting maps and map layers',
  citation: null,
};
const MAP_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
/** Layer requests a minute: a district's public layer, asked a handful of times a year. */
const LAYER_RPM = 4;
/** Server-side simplification (about 1 m) and decimals of a layer's shapes. */
const LAYER_OFFSET = 0.00001;
const LAYER_PRECISION = 6;

type Area = Omit<CorpsAreaFeature['properties'], 'land' | 'source_url' | 'map_sha256'> & {
  polygons: LonLat[][][];
};

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      maps: { type: 'string' },
      land: { type: 'string' },
      'no-fetch': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (!values.maps) throw new Error('Usage: import-corps-maps -- --maps <folder> [--land <public land>] [--dry-run]');
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const { sources } = await readCorpsMapSources(config.seedDir);
  const lands = new Set(((await publicLandsSeedFiles(config.seedDir).read())?.seed.lands ?? []).map((l) => l.name));
  for (const s of sources) if (!lands.has(s.land)) throw new Error(`No public land is named "${s.land}"`);
  const counties = await readCountyShapes(config.seedDir);
  if (!counties) throw new Error('No county outlines in the seed folder');
  const georgia: (Polygon | MultiPolygon)[] = counties.features.map((f) => f.geometry);
  const maps = await mapFiles(values.maps);
  const before = await readCorpsAreas(config.seedDir);
  const client = new ArcgisClient({ rpm: LAYER_RPM, logger });

  const read: CorpsAreaFeature[] = [];
  const kept: CorpsAreaFeature[] = [];
  for (const source of sources) {
    if (values.land !== undefined && source.land !== values.land) {
      kept.push(...committedOf(source, before));
      continue;
    }
    let areas: Area[];
    if (source.kind === 'layer') {
      if (values['no-fetch']) {
        kept.push(...committedOf(source, before));
        continue;
      }
      areas = await layerSourceAreas(client, source);
    } else {
      const file = maps.get(source.sha256);
      if (!file) {
        const committed = committedOf(source, before);
        console.log(`${source.file}: not in the maps folder; kept ${String(committed.length)} area(s) read before`);
        kept.push(...committed);
        continue;
      }
      areas = await mapSourceAreas(source, new Uint8Array(await readFile(file)));
    }
    for (const area of areas) {
      const polygons = piecesInside(area.polygons, georgia);
      const dropped = area.polygons.length - polygons.length;
      if (polygons.length === 0) {
        console.log(`  ${area.name}: nothing in Georgia, left out`);
        continue;
      }
      const { polygons: _all, ...properties } = area;
      const geometry = { type: 'MultiPolygon' as const, coordinates: polygons };
      read.push({
        type: 'Feature',
        properties: {
          land: source.land,
          ...properties,
          source_url: source.url,
          map_sha256: source.kind === 'layer' ? null : source.sha256,
        },
        geometry,
      });
      console.log(
        `  ${source.land} · ${area.name}: ${(areaSqMi(geometry) * 640).toFixed(0)} acres in ` +
          `${String(polygons.length)} piece(s)${dropped > 0 ? ` (${String(dropped)} outside Georgia left out)` : ''}; ` +
          `${area.designation}${area.outline ? '' : ' (marked only)'}${area.approximate ? ', approximate' : ''}`,
      );
    }
  }

  const features = [...kept, ...read].sort(
    (a, b) => a.properties.land.localeCompare(b.properties.land) || a.properties.name.localeCompare(b.properties.name),
  );
  const seed: CorpsAreasSeed = CorpsAreasSeedSchema.parse({
    type: 'FeatureCollection',
    format: CORPS_AREAS_FORMAT,
    source: { ...SOURCE, fetched_at: new Date().toISOString().slice(0, 10) },
    features,
  });
  for (const land of [...new Set(features.map((f) => f.properties.land))]) {
    console.log(`${land}: ${String(features.filter((f) => f.properties.land === land).length)} areas`);
  }
  if (values['dry-run']) return;
  console.log(`Wrote ${await writeCorpsAreas(config.seedDir, seed)}`);
}

/** Every map file in the folder by its SHA-256. */
async function mapFiles(folder: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const name of await readdir(folder)) {
    if (!MAP_EXTENSIONS.has(extname(name).toLowerCase())) continue;
    const path = join(folder, name);
    out.set(
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
      path,
    );
  }
  return out;
}

/** The committed areas a source made, kept when it isn't read this run. */
function committedOf(source: CorpsMapSource, before: CorpsAreasSeed | null): CorpsAreaFeature[] {
  return (before?.features ?? []).filter((f) =>
    source.kind === 'layer'
      ? f.properties.land === source.land && f.properties.map_sha256 === null && f.properties.source_url === source.url
      : f.properties.map_sha256 === source.sha256,
  );
}

async function mapSourceAreas(source: Exclude<CorpsMapSource, LayerSource>, bytes: Uint8Array): Promise<Area[]> {
  console.log(`${source.file}:`);
  if (source.kind === 'geopdf') {
    const page = await readGeoMap(bytes);
    const name = mapAreaName(page.words);
    const color = legendColor(page.swatches, page.words);
    if (!name || !color) throw new Error(`${source.file}: no "<name> Hunting Area" title or no legend swatch`);
    const polygons = filledPolygons(page.raster, color);
    if (polygons.length === 0) throw new Error(`${source.file}: nothing on the map has the legend's colour`);
    const note = mapNote(page);
    const designation = source.designation ?? note ?? HUNTING_AREA_DESIGNATION;
    if (note !== null && note !== designation) console.log(`  the map also says: ${note}`);
    return [{ name, designation, outline: true, approximate: false, polygons }];
  }
  const raster = fittedRaster(await readMapImage(bytes), source.control_points);
  return source.areas.map((area) => ({
    name: area.name,
    designation: area.designation,
    outline: area.outline,
    approximate: true,
    polygons: fitAreaPolygons(raster, area, source.crop),
  }));
}

async function layerSourceAreas(client: ArcgisClient, source: LayerSource): Promise<Area[]> {
  console.log(`${source.layer}:`);
  const fields = [source.id_field, source.name_field, source.designation_field].filter((f) => f !== null);
  const rows = await client.queryFeatures({
    layerUrl: source.layer,
    where: '1=1',
    outFields: fields,
    orderBy: source.id_field,
    label: `${source.land} hunting areas`,
    maxAllowableOffset: LAYER_OFFSET,
    precision: LAYER_PRECISION,
  });
  const pieces: LayerPiece[] = rows.flatMap((row) =>
    row.geometry && (row.geometry.type === 'Polygon' || row.geometry.type === 'MultiPolygon')
      ? [{ properties: row.properties, geometry: row.geometry as Polygon | MultiPolygon }]
      : [],
  );
  return layerAreas(pieces, source).map((a) => ({ ...a, outline: source.outline, approximate: false }));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

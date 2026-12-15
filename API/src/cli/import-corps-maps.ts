/**
 * Reads a Corps of Engineers project's hunting areas off its hunting maps (the Mobile District's
 * GeoPDFs, one area a map) and writes them to `seed/corps-hunting-areas.geojson` (commit it, then run
 * `import-land-shapes`, which makes them the land's outline and named areas). The maps given replace
 * every area the file held for that land. Each map's area is its legend's "Hunting Area" fill, traced
 * and put on the map's own coordinates; a note printed beside the map ("Deer Hunting Archery Only
 * December 1 to December 31") becomes the area's designation unless `--designation` gives one.
 * No network: the project's site refuses automated requests, so download the maps in a browser.
 *   npm run import-corps-maps -- --land "Allatoona Lake (USACE)" --url <hunting page>
 *     [--designation "Vineyard Mountain=Deer: archery only, Dec 1–31"] [--dry-run] <map.pdf>...
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import {
  CORPS_AREAS_FORMAT,
  CorpsAreasSeedSchema,
  HUNTING_AREA_DESIGNATION,
  type CorpsAreaFeature,
  type CorpsAreasSeed,
} from '../domain/corps-areas.js';
import { areaSqMi } from '../domain/county-harvest.js';
import { readCorpsAreas, writeCorpsAreas } from '../infra/data/corps-area-files.js';
import { publicLandsSeedFiles } from '../infra/data/public-land-files.js';
import { readGeoMap } from '../infra/pdf/geo-raster.js';
import { filledPolygons, legendColor, mapAreaName, mapNote } from '../services/corps-maps.js';

/** The source credited for every Corps map read. */
const SOURCE_URL = 'https://www.sam.usace.army.mil/Missions/Civil-Works/Recreation/';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      land: { type: 'string' },
      url: { type: 'string' },
      designation: { type: 'string', multiple: true, default: [] },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const land = values.land;
  const url = values.url;
  if (!land || !url || positionals.length === 0) {
    throw new Error('Usage: import-corps-maps -- --land <public land> --url <hunting page> <map.pdf>...');
  }
  const config = loadConfig();
  const lands = (await publicLandsSeedFiles(config.seedDir).read())?.seed.lands ?? [];
  if (!lands.some((l) => l.name === land)) throw new Error(`No public land is named "${land}" in the seed file`);
  const designations = new Map(
    values.designation.map((d) => {
      const at = d.indexOf('=');
      if (at <= 0) throw new Error(`--designation takes "Area name=Designation": ${d}`);
      return [d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).trim()] as const;
    }),
  );

  const read: CorpsAreaFeature[] = [];
  const seenMaps = new Set<string>();
  for (const file of positionals) {
    const bytes = new Uint8Array(await readFile(file));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (seenMaps.has(sha256)) {
      console.log(`${basename(file)}: the same map as one before, skipped`);
      continue;
    }
    seenMaps.add(sha256);
    const page = await readGeoMap(bytes);
    const name = mapAreaName(page.words);
    const color = legendColor(page.swatches, page.words);
    if (!name || !color) throw new Error(`${basename(file)}: no "<name> Hunting Area" title or no legend swatch`);
    const polygons = filledPolygons(page.raster, color);
    if (polygons.length === 0) throw new Error(`${basename(file)}: nothing on the map has the legend's colour`);
    const note = mapNote(page);
    const designation = designations.get(name.toLowerCase()) ?? note ?? HUNTING_AREA_DESIGNATION;
    designations.delete(name.toLowerCase());
    if (read.some((f) => f.properties.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`${basename(file)}: a second map of ${name}`);
    }
    const geometry = { type: 'MultiPolygon' as const, coordinates: polygons };
    read.push({
      type: 'Feature',
      properties: { land, name, designation, source_url: url, map_sha256: sha256 },
      geometry,
    });
    const acres = areaSqMi(geometry) * 640;
    console.log(
      `${name}: ${acres.toFixed(0)} acres in ${String(polygons.length)} piece(s), fill ${color}; ${designation}` +
        (note !== null && note !== designation ? `\n    the map also says: ${note}` : ''),
    );
  }
  if (designations.size > 0) throw new Error(`--designation names no map read: ${[...designations.keys()].join(', ')}`);

  const before = await readCorpsAreas(config.seedDir);
  const kept = (before?.features ?? []).filter((f) => f.properties.land !== land);
  const seed: CorpsAreasSeed = CorpsAreasSeedSchema.parse({
    type: 'FeatureCollection',
    format: CORPS_AREAS_FORMAT,
    source: before?.source ?? {
      key: 'usace',
      name: 'US Army Corps of Engineers, Mobile District hunting maps',
      url: SOURCE_URL,
      version: 'Project hunting maps (GeoPDF)',
      citation: null,
      fetched_at: new Date().toISOString().slice(0, 10),
    },
    features: [...kept, ...read].sort(
      (a, b) =>
        a.properties.land.localeCompare(b.properties.land) || a.properties.name.localeCompare(b.properties.name),
    ),
  });
  const dropped = (before?.features ?? []).filter(
    (f) => f.properties.land === land && !read.some((r) => r.properties.name === f.properties.name),
  );
  for (const f of dropped) console.log(`${f.properties.name}: no longer on a map given, removed`);
  console.log(`${land}: ${String(read.length)} hunting areas`);
  if (values['dry-run']) return;
  console.log(`Wrote ${await writeCorpsAreas(config.seedDir, seed)}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

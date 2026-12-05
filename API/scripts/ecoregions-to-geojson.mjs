/**
 * One-off converter: EPA's Level IV ecoregions of Georgia (shapefile, USGS Albers / NAD83) → the
 * committed `seed/ga-ecoregions.geojson` (WGS84, simplified, one feature per polygon record).
 * EPA's boundaries don't change yearly; re-run only if EPA publishes a new version.
 *
 *   curl -LO https://dmap-prod-oms-edc.s3.us-east-1.amazonaws.com/ORD/Ecoregions/ga/ga_eco_l4.zip  (then unzip)
 *   node scripts/ecoregions-to-geojson.mjs <folder with ga_eco_l4.shp/.dbf/.prj> [seed/ga-ecoregions.geojson]
 *
 * U.S. EPA data, metadata use constraints "None" (public domain); credited in the file's `source`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import simplify from '@turf/simplify';
import proj4 from 'proj4';
import * as shapefile from 'shapefile';

const [dir, out = 'seed/ga-ecoregions.geojson'] = process.argv.slice(2);
if (!dir) {
  console.error('Usage: node scripts/ecoregions-to-geojson.mjs <ga_eco_l4 folder> [out.geojson]');
  process.exit(1);
}

const prj = await readFile(join(dir, 'ga_eco_l4.prj'), 'utf8');
const toWgs84 = proj4(prj, 'EPSG:4326');
const round = (n) => Math.round(n * 1e5) / 1e5;
/** Albers metres → longitude, latitude (full precision; rounded after simplifying). */
const project = (coords) => (typeof coords[0] === 'number' ? toWgs84.forward(coords) : coords.map(project));
const roundAll = (coords) => (typeof coords[0] === 'number' ? coords.map(round) : coords.map(roundAll));

const source = await shapefile.open(join(dir, 'ga_eco_l4.shp'), join(dir, 'ga_eco_l4.dbf'));
const features = [];
for (;;) {
  const { done, value } = await source.read();
  if (done) break;
  const p = value.properties;
  const feature = simplify(
    {
      type: 'Feature',
      properties: {
        l3_code: String(p.US_L3CODE),
        l3_name: p.US_L3NAME,
        l4_code: String(p.US_L4CODE),
        l4_name: p.US_L4NAME,
      },
      geometry: { type: value.geometry.type, coordinates: project(value.geometry.coordinates) },
    },
    { tolerance: 0.0005, highQuality: true },
  );
  feature.geometry.coordinates = roundAll(feature.geometry.coordinates);
  features.push(feature);
}

const collection = {
  type: 'FeatureCollection',
  source: {
    name: 'Level IV Ecoregions of Georgia, U.S. Environmental Protection Agency (Griffith, Omernik et al.)',
    url: 'https://www.epa.gov/eco-research/ecoregion-download-files-state-region-4',
    data: 'https://dmap-prod-oms-edc.s3.us-east-1.amazonaws.com/ORD/Ecoregions/ga/ga_eco_l4.zip',
    published: '2012',
    converted: 'WGS84, simplified to about 50 m (scripts/ecoregions-to-geojson.mjs)',
  },
  features,
};
const text = `{"type":"FeatureCollection","source":${JSON.stringify(collection.source)},"features":[\n${features
  .map((f) => JSON.stringify(f))
  .join(',\n')}\n]}\n`;
await writeFile(out, text);
const codes = new Map();
for (const f of features) codes.set(f.properties.l4_code, `${f.properties.l3_code} ${f.properties.l4_name}`);
console.log(`${features.length} polygons, ${(text.length / 1024).toFixed(0)} KB → ${out}`);
for (const [code, name] of [...codes].sort()) console.log(`  ${code}: ${name}`);

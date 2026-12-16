/**
 * Builds `seed/public-lands.json` (commit it): the owner's locations file plus a land for every
 * booklet place a published map outlines that the file lacks (one slow request each to DNR's hunting
 * map, the Fish and Wildlife Service's refuges, the Defense Department's installations and PAD-US, and
 * one to PAD-US for the Corps lakes).
 * Prints the lands added, with the map names they were matched to, and the booklet places still
 * without a land. Then run `npm run import-land-shapes` and `npm run relink-lands`.
 *   npm run import-lands [-- --dry-run]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { readLocationsFile } from '../infra/data/locations-file.js';
import { publicLandsSeedFiles } from '../infra/data/public-land-files.js';
import { seedFiles } from '../infra/data/seed-files.js';
import { readCountyShapes, readZoneMaps } from '../infra/data/zone-map-files.js';
import { ArcgisLandOutlineSource, huntingMapPolygons } from '../infra/harvest/land-outlines-arcgis.js';
import { createLogger } from '../lib/logger.js';
import { buildPublicLandsSeed, type BookletListing } from '../services/land-catalog.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  if (!config.harvestStats) throw new Error('DNR imports are off (HARVEST_STATS_URL=off)');

  const owner = await readLocationsFile(config.locationsCsvPath, logger);
  if (owner.length === 0) throw new Error(`No locations read from ${config.locationsCsvPath}`);
  const files = publicLandsSeedFiles(config.seedDir);
  const previous = (await files.read())?.seed ?? null;
  const counties = await readCountyShapes(config.seedDir);
  if (!counties) throw new Error('No county outlines in the seed folder');
  const deerMaps = await readZoneMaps(config.seedDir, 'deer-zones');
  const latestDeer = [...deerMaps.entries()].sort((a, b) => b[0] - a[0])[0]?.[1];

  const seeds = seedFiles(config.seedDir);
  const listings: BookletListing[] = [];
  for (const year of await seeds.seasons()) {
    const seen = new Set<string>();
    for (const r of (await seeds.read(year)).records) {
      const key = `${r.location_type}\u0000${r.location_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      listings.push({ seasonStartYear: year, locationType: r.location_type, locationName: r.location_name });
    }
  }

  const source = new ArcgisLandOutlineSource({ rpm: config.harvestStats.rpm, logger });
  const fetchedAt = new Date().toISOString();
  const boundaries = await source.boundaries();
  const refuges = await source.refuges(fetchedAt);
  const installations = await source.installations(fetchedAt);
  const padus = await source.padus(fetchedAt);
  const corpsUnits = await source.padusUnits(georgiaProfile.outlines.corps.flatMap((c) => c.padusUnits));
  const catalog = buildPublicLandsSeed({
    profile: georgiaProfile,
    owner,
    previous,
    listings,
    maps: [
      { origin: 'dnr', polygons: huntingMapPolygons(boundaries, []) },
      { origin: 'fws', polygons: refuges.polygons },
      { origin: 'dod', polygons: installations.polygons },
      { origin: 'pad-us', polygons: padus.polygons },
    ],
    counties: counties.features.map((f) => ({ name: f.properties.name, geometry: f.geometry })),
    deerZones: latestDeer?.zones.map((z) => ({ name: z.name, counties: z.counties })) ?? [],
    corpsUnits,
  });

  console.log(`${String(catalog.seed.lands.length)} lands (${String(catalog.added.length)} added this run)`);
  for (const a of catalog.added) {
    console.log(
      `  + ${a.land.type ?? '?'}  ${a.land.name}  <=  ${a.sourceNames.join('; ')}  [${a.land.counties.join(', ')}]`,
    );
  }
  if (catalog.unplaced.length > 0) {
    console.log(`Booklet places still without a land (${String(catalog.unplaced.length)}):`);
    for (const u of catalog.unplaced) console.log(`    ${u.locationType}  ${u.name}`);
  }
  if (!values['dry-run']) console.error(`Saved ${await files.write(catalog.seed)}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

/**
 * Reads a booklet's zone maps into the database (replacing that year's) and writes them as seed
 * files (commit them with the year's hunt seed):
 *  - deer zones, from the colour-coded county map: `seed/deer-zones-YYYY.json`;
 *  - bear zones, from their county lists ("… Hart and all counties north"): `seed/bear-zones-YYYY.json`.
 *
 *   npm run extract-zones -- "data/2026-2027 Hunting and Fishing Regulations.pdf" [--page 14] [--force]
 *
 * Every county must be found, in a colour close to a legend colour, and every bear zone must
 * resolve to known counties; otherwise nothing is written unless --force. Check the result on
 * the Statewide map before committing.
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { ZONE_MAP_FORMAT, type ZoneMapKind, type ZoneMapSeed } from '../domain/zone-map.js';
import { readCountyShapes, writeZoneMap } from '../infra/data/zone-map-files.js';
import { readPageShapes } from '../infra/pdf/page-shapes.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';
import { parseCountyZones } from '../parser/county-zones.js';
import { isZoneMapPage, readZoneMap } from '../parser/zone-map.js';
import { createLogger } from '../lib/logger.js';
import { detectSeasonStartYear } from '../services/triage.js';
import { rebuildCorpsHunts } from '../services/corps.js';
import { countyZoneMaps } from '../services/zone-map.js';

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { page: { type: 'string' }, force: { type: 'boolean', default: false } },
  });
  const [path] = positionals;
  if (!path) throw new Error('Usage: npm run extract-zones -- <booklet.pdf> [--page N] [--force]');

  const config = loadConfig();
  const profile = georgiaProfile;
  const counties = await readCountyShapes(config.seedDir);
  if (!counties) throw new Error(`No county outlines in ${config.seedDir}`);
  const spec = { ...profile.statewide.zoneMap, counties: counties.features.map((f) => f.properties.name) };

  const bytes = new Uint8Array(await readFile(path));
  const pages = await (await PdfSource.load(bytes)).pages();
  const season = detectSeasonStartYear(pages);
  if (season === null) throw new Error('Could not find the hunt year (e.g. "2026–2027") in the booklet');
  console.log(`${String(season)}–${String(season + 1)} booklet`);
  const problems: string[] = [];
  const outputs: { kind: ZoneMapKind; seed: ZoneMapSeed }[] = [];

  // Deer zones: the colour-coded county map.
  const pageNumber = values.page
    ? Number(values.page)
    : pages.find((p) =>
        isZoneMapPage(
          p.items.map((i) => i.str.trim()),
          spec,
        ),
      )?.page;
  if (pageNumber === undefined || !Number.isInteger(pageNumber)) {
    throw new Error('No page has the zone legend and the county names; pass --page');
  }
  const { shapes, words } = await readPageShapes(bytes, pageNumber);
  const deer = readZoneMap(shapes, words, spec);
  console.log(`${spec.map.label}, page ${String(pageNumber)}:`);
  for (const zone of deer.zones) {
    console.log(`  ${zone.name} (${zone.color}): ${String(zone.counties.length)} counties`);
  }
  const missingLegend = spec.legend.filter((name) => !deer.zones.some((z) => z.name === name));
  if (missingLegend.length) problems.push(`legend colours not found: ${missingLegend.join(', ')}`);
  if (deer.missing.length) problems.push(`counties not found: ${deer.missing.join(', ')}`);
  if (deer.doubtful.length) problems.push(`counties in an unexpected colour: ${deer.doubtful.join(', ')}`);
  outputs.push({
    kind: spec.map,
    seed: {
      format: ZONE_MAP_FORMAT,
      seasonStartYear: season,
      source: { file: basename(path), page: pageNumber },
      zones: deer.zones,
    },
  });

  // Zones given as county lists (bear zones).
  const specs = profile.statewide.countyZones;
  const maps = countyZoneMaps(parseCountyZones(pages, profile), specs, counties);
  maps.forEach((map, index) => {
    console.log(`${map.kind.label}:`);
    for (const zone of map.zones) console.log(`  ${zone.name}: ${String(zone.counties.length)} counties`);
    problems.push(...map.problems);
    // The (last) page with the zone headers: later pages restate earlier ones, as in parseCountyZones.
    const header = specs[index]?.header;
    const sourcePage = pages.filter((p) => p.items.some((i) => header?.test(i.str.trim()))).at(-1)?.page ?? 1;
    outputs.push({
      kind: map.kind,
      seed: {
        format: ZONE_MAP_FORMAT,
        seasonStartYear: season,
        source: { file: basename(path), page: sourcePage },
        zones: map.zones,
      },
    });
  });

  for (const problem of problems) console.warn(`  ! ${problem}`);
  if (problems.length > 0 && !values.force) {
    throw new Error('Nothing written; fix the problems above or pass --force');
  }
  const written = outputs.filter(({ seed }) => seed.zones.length > 0);
  const stores = await openStores(config, profile, createLogger('warn'));
  try {
    const backup = await stores.backup('before-extract-zones');
    if (backup) console.log(`Backed up the database to ${backup}`);
    for (const { kind, seed } of written) {
      await stores.zoneMaps.replace(kind.id, seed);
      console.log(`Stored ${kind.label} ${String(season)} in ${config.databaseUrl}`);
    }
    // Corps lakes follow their zones' seasons: new zone counties can change their hunts.
    const corps = await rebuildCorpsHunts(stores, profile.corps, season);
    console.log(
      `Corps hunts: ${String(corps.inserted)} added, ${String(corps.updated)} kept, ${String(corps.deleted)} removed`,
    );
  } finally {
    await stores.close();
  }
  for (const { kind, seed } of written) {
    console.log(`Wrote ${await writeZoneMap(config.seedDir, kind.id, seed)}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

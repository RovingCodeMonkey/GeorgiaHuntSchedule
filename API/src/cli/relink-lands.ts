/**
 * Links every committed hunt year's listings to public lands again, with today's rule
 * (`buildLocationIndex` and the profile's `landLinks`), and rewrites `seed/hunts-YYYY.json`.
 * No booklets, LLM or network: it reads only the seeds and the locations file (the lands a fresh
 * database is seeded with), so it runs anywhere. Databases follow at their next start-up
 * (`syncHuntLandLinks`, once per `LAND_LINK_VERSION`).
 *   npm run relink-lands -- [--dry-run]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { readLocationsFile } from '../infra/data/locations-file.js';
import { seedFiles } from '../infra/data/seed-files.js';
import { createLogger } from '../lib/logger.js';
import { relinkRecords } from '../services/hunt-land-links.js';
import { buildLocationIndex } from '../services/locations.js';
import { withLandTypes } from '../services/public-lands.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const locations = await readLocationsFile(config.locationsCsvPath, logger);
  if (locations.length === 0) throw new Error(`No locations read from ${config.locationsCsvPath}`);
  const index = buildLocationIndex(withLandTypes(locations, georgiaProfile), georgiaProfile.landLinks);

  const seeds = seedFiles(config.seedDir);
  for (const year of await seeds.seasons()) {
    const season = await seeds.read(year);
    const { records, changes } = relinkRecords(year, season.records, index);
    for (const c of changes) {
      console.log(`${String(year)}  ${c.locationType}  ${c.locationName}: ${c.before ?? '—'} → ${c.after ?? '—'}`);
    }
    const rows = records.filter((r, i) => r !== season.records[i]).length;
    console.log(`${String(year)}: ${String(changes.length)} listings, ${String(rows)} rows relinked`);
    if (rows > 0 && !values['dry-run']) await seeds.write({ ...season, records });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

/**
 * Links every committed hunt year's listings to public lands again, with today's rule
 * (`buildLocationIndex` and the profile's `landLinks`), gives them those lands' counties, and rewrites
 * `seed/hunts-YYYY.json`. Run it after changing the rule or `seed/public-lands.json`. It leaves the dates alone: a
 * "State seasons" listing whose land got other zones needs its booklet imported again.
 *
 * No booklets, LLM or network: it reads only the seeds and `seed/public-lands.json` (the lands a fresh database is
 * seeded with; the locations file without it), so it runs anywhere. Databases follow at their next start-up
 * (`syncHuntLandLinks`, once per `LAND_LINK_VERSION`).
 *   npm run relink-lands -- [--dry-run]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { readLocationsFile } from '../infra/data/locations-file.js';
import { publicLandsSeedFiles } from '../infra/data/public-land-files.js';
import { seedFiles } from '../infra/data/seed-files.js';
import { createLogger } from '../lib/logger.js';
import { relinkRecords } from '../services/hunt-land-links.js';
import { buildLocationIndex } from '../services/locations.js';
import { seedLandInfos, withLandTypes } from '../services/public-lands.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const committed = await publicLandsSeedFiles(config.seedDir).read();
  const locations = committed
    ? seedLandInfos(committed.seed)
    : withLandTypes(await readLocationsFile(config.locationsCsvPath, logger), georgiaProfile);
  if (locations.length === 0)
    throw new Error(`No public lands read from the seed folder or ${config.locationsCsvPath}`);
  const index = buildLocationIndex(locations, georgiaProfile.landLinks);

  const seeds = seedFiles(config.seedDir);
  for (const year of await seeds.seasons()) {
    const season = await seeds.read(year);
    const { records, changes, countyChanges } = relinkRecords(year, season.records, index);
    for (const c of changes) {
      console.log(`${String(year)}  ${c.locationType}  ${c.locationName}: ${c.before ?? '—'} → ${c.after ?? '—'}`);
    }
    for (const c of countyChanges) {
      const [before, after] = [c.before, c.after].map((names) => names.join(', ') || '—');
      console.log(`${String(year)}  ${c.locationType}  ${c.locationName}: counties ${before ?? ''} → ${after ?? ''}`);
    }
    const rows = records.filter((r, i) => r !== season.records[i]).length;
    console.log(
      `${String(year)}: ${String(changes.length)} listings relinked, ${String(countyChanges.length)} with other ` +
        `counties, ${String(rows)} rows changed`,
    );
    if (rows > 0 && !values['dry-run']) await seeds.write({ ...season, records });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

/**
 * Loads (or refreshes) the public_lands table from the locations CSV: names,
 * deer zones, counties and the co-ordinates (stored as each land's "csv" point).
 *   npm run import-locations -- [csv]   (default: LOCATIONS_CSV)
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { readLocationsFile } from '../infra/data/locations-file.js';
import { createStores } from '../infra/db/index.js';
import { createLogger } from '../lib/logger.js';
import { toPublicLandInputs } from '../services/public-lands.js';

async function main(): Promise<void> {
  const { positionals } = parseArgs({ allowPositionals: true, options: {} });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const path = positionals[0] ?? config.locationsCsvPath;

  const locations = await readLocationsFile(path, logger);
  if (locations.length === 0) throw new Error(`No locations read from ${path}`);

  const stores = createStores(config.databaseUrl, config.backup, { requireExisting: config.requireExistingDb });
  try {
    const { inserted, updated } = await stores.publicLands.upsertLands(toPublicLandInputs(locations, georgiaProfile));
    const withPosition = locations.filter((l) => l.position !== null).length;
    console.log(
      `Public lands from ${path}: ${String(inserted)} inserted, ${String(updated)} updated ` +
        `(${String(withPosition)} with co-ordinates; total ${String(await stores.publicLands.count())})`,
    );
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

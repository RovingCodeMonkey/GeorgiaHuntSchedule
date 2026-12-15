/**
 * Committed hunt data (SEED_DIR, default `seed/`):
 *   npm run db:seed                         load every seeded hunt year the database doesn't have
 *   npm run db:seed -- --export             write the database's hunt years, booklet excerpts, zone maps, rut map, feral hog marks and
 *                                         staff's New and Expanded land flags to the seed files
 *   npm run db:seed -- --export --season=2026
 *
 * The server also loads missing years on start-up, so `db:seed` is only needed to seed without
 * starting it. Run `--export` after importing a new booklet, then commit the changed file.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { bookletSeedFiles } from '../infra/data/booklet-files.js';
import { feralHogSeedFiles } from '../infra/data/feral-hog-files.js';
import { landChangeSeedFiles } from '../infra/data/land-change-files.js';
import { exportLandChanges } from '../services/land-changes.js';
import { rutSeedFiles } from '../infra/data/rut-files.js';
import { seedFiles } from '../infra/data/seed-files.js';
import { zoneMapSeedFiles } from '../infra/data/zone-map-files.js';
import { createLogger } from '../lib/logger.js';
import { exportBookletSeeds } from '../services/booklet.js';
import { exportFeralHogSeed } from '../services/feral-hogs.js';
import { exportRutSeed, exportSeeds, exportZoneMapSeeds } from '../services/seed.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { export: { type: 'boolean', default: false }, season: { type: 'string', multiple: true } },
  });
  const config = loadConfig();
  const logger = createLogger('info');
  const stores = await openStores(config, georgiaProfile, logger); // loads missing seeded years
  try {
    const years = await stores.hunts.seasons();
    if (values.export) {
      const wanted = values.season?.map(Number);
      const paths = [
        ...(await exportSeeds(stores, seedFiles(config.seedDir), wanted)),
        ...(await exportBookletSeeds(stores, bookletSeedFiles(config.seedDir), wanted)),
        ...(await exportZoneMapSeeds(stores, zoneMapSeedFiles(config.seedDir), wanted)),
      ];
      const rut = await exportRutSeed(stores, rutSeedFiles(config.seedDir));
      if (rut) paths.push(rut);
      paths.push(await exportFeralHogSeed(stores, feralHogSeedFiles(config.seedDir)));
      paths.push(await exportLandChanges(stores, landChangeSeedFiles(config.seedDir)));
      console.log(`Wrote ${String(paths.length)} seed file(s):\n  ${paths.join('\n  ')}`);
    } else {
      console.log(`Database ${config.databaseUrl} has hunt years: ${years.join(', ') || '(none)'}`);
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

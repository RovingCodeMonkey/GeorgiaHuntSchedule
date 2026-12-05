/**
 * Fetches Georgia DNR's property layer (camping, ADA access, boat ramp, DNR's page and nearby
 * lodging per WMA, VPA and park; one slow request), stores it with property names matched to public
 * lands, prints the names that matched no land, and writes `seed/wma-info.json` (commit it) unless
 * `--no-save` is given.
 *   npm run import-wma-info [-- --no-save]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { wmaInfoSeedFiles } from '../infra/data/wma-info-files.js';
import { ArcgisWmaInfoSource } from '../infra/harvest/wma-info-arcgis.js';
import { createLogger } from '../lib/logger.js';
import { importWmaInfo } from '../services/wma-info.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'no-save': { type: 'boolean', default: false } } });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  if (!config.harvestStats) throw new Error('DNR imports are off (HARVEST_STATS_URL=off)');
  const source = new ArcgisWmaInfoSource({ rpm: config.harvestStats.rpm, logger });

  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const seed = await source.fetch();
    const { matched, unmatched } = await importWmaInfo(stores, seed, georgiaProfile);
    console.log(`${String(seed.rows.length)} DNR properties; ${String(matched)} public lands matched`);
    if (unmatched.length > 0) {
      console.log(`  No public land (${String(unmatched.length)}):`, ...unmatched.map((n) => `\n    ${n}`));
    }
    if (!values['no-save']) console.error(`Saved ${await wmaInfoSeedFiles(config.seedDir).write(seed)}`);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

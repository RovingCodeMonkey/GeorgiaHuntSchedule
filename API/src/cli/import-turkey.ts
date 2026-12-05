/**
 * Fetches springs of Georgia DNR's Game Check turkey figures (county layer, WMA layer, that summer's
 * brood survey), stores them with WMA names matched to public lands, prints the names that matched
 * no land, and writes `seed/turkey-spring-YYYY.json` (commit them) unless `--no-save` is given. The
 * service is queried slowly on purpose (HARVEST_STATS_RPM; three requests a spring). Only completed
 * springs belong in averages: run it for a spring once its season has closed.
 *   npm run import-turkey -- --spring=2025 [--spring=2026 …] [--no-save]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { turkeySeedFiles } from '../infra/data/turkey-files.js';
import { readCountyShapes } from '../infra/data/zone-map-files.js';
import { ArcgisTurkeySource } from '../infra/harvest/turkey-arcgis.js';
import { createLogger } from '../lib/logger.js';
import { importTurkeySpring, seedCountyAreas } from '../services/area-harvest.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spring: { type: 'string', multiple: true },
      'no-save': { type: 'boolean', default: false },
    },
  });
  const springs = [...new Set((values.spring ?? []).map(Number))].sort((a, b) => a - b);
  if (springs.length === 0 || springs.some((y) => !Number.isInteger(y) || y < 2016)) {
    throw new Error('Usage: npm run import-turkey -- --spring=2025 [--spring=2026]');
  }
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  if (!config.harvestStats) throw new Error('Harvest imports are off (HARVEST_STATS_URL=off)');
  const source = new ArcgisTurkeySource({ rpm: config.harvestStats.rpm, logger });
  const files = turkeySeedFiles(config.seedDir);

  const stores = await openStores(config, georgiaProfile, logger);
  try {
    for (const year of springs) {
      const spring = await source.fetchSpring(year);
      const { matched, unmatched } = await importTurkeySpring(stores, spring, georgiaProfile);
      const gobblers = spring.counties.reduce((n, c) => n + c.gobblers, 0);
      console.log(
        `Spring ${String(year)} (hunt year ${String(spring.season)}): ${String(gobblers)} gobblers in ` +
          `${String(spring.counties.length)} counties; ${String(spring.wmas.length)} WMA rows, ${String(matched)} ` +
          `matched to public lands; brood survey in ${String(spring.brood.length)} regions`,
      );
      if (unmatched.length > 0) {
        console.log(`  No public land (${String(unmatched.length)}):`, ...unmatched.map((n) => `\n    ${n}`));
      }
      if (!values['no-save']) console.error(`Saved ${await files.write(spring)}`);
    }
    await seedCountyAreas(stores, await readCountyShapes(config.seedDir), logger);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

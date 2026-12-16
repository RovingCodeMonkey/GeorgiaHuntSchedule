/**
 * Fetches springs of Georgia DNR's Game Check turkey figures (county layer, WMA layer, that summer's
 * brood survey) and applies them through the same data-source path as the admin Data sources page
 * (source `turkey`: stage with a preview, then apply: a backup first, the load recorded, the raw
 * figures archived). Each applied spring is saved to `seed/turkey-spring-YYYY.json` (commit them)
 * unless `--no-save` is given. A preview with errors (a spring still running, an unknown county) is
 * not applied. The service is queried slowly on purpose (HARVEST_STATS_RPM; three requests a spring).
 *   npm run import-turkey -- --spring=2025 [--spring=2026 …] [--json] [--no-save]
 */
import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { dataSourceDeps, openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import type { AuditActor } from '../domain/stores.js';
import { folderSourceArchive } from '../infra/data/source-archive.js';
import { readCountyShapes } from '../infra/data/zone-map-files.js';
import { createTurkeySource } from '../infra/harvest/index.js';
import { createLogger } from '../lib/logger.js';
import { seedCountyAreas } from '../services/area-harvest.js';
import { applyLoad, seedFileOf, stageFetch, toDataLoad } from '../services/data-sources/loads.js';
import { loadReport } from './load-report.js';

const CLI_ACTOR: AuditActor = { userId: null, label: 'cli:import-turkey', requestId: null };

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spring: { type: 'string', multiple: true },
      json: { type: 'boolean', default: false },
      'no-save': { type: 'boolean', default: false },
    },
  });
  const springs = [...new Set((values.spring ?? []).map(Number))].sort((a, b) => a - b);
  if (springs.length === 0 || springs.some((y) => !Number.isInteger(y) || y < 2016)) {
    throw new Error('Usage: npm run import-turkey -- --spring=2025 [--spring=2026]');
  }
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const source = createTurkeySource(config, logger, null);
  if (!source) throw new Error('Harvest imports are off (HARVEST_STATS_URL=off)');

  const stores = await openStores(config, georgiaProfile, logger);
  const deps = dataSourceDeps({
    config,
    profile: georgiaProfile,
    logger,
    stores,
    harvestSource: null,
    turkeySource: source,
    wmaInfoSource: null,
    landOutlineSource: null,
    archive: folderSourceArchive(config.sourceArchiveDir),
    probes: null,
  });
  try {
    for (const spring of springs) {
      // A spring belongs to the hunt year before it (spring 2026 is in 2025–26).
      const staged = await stageFetch('turkey', spring - 1, deps, CLI_ACTOR);
      const title = `Spring ${String(spring)}`;
      if (staged.preview.errors.length > 0) {
        console.log(values.json ? JSON.stringify(toDataLoad(staged), null, 2) : loadReport(toDataLoad(staged), title));
        console.error(`Spring ${String(spring)} has errors: staged as load ${String(staged.id)}, not applied`);
        process.exitCode = 1;
        continue;
      }
      const applied = toDataLoad(await applyLoad(staged.id, deps, CLI_ACTOR));
      console.log(values.json ? JSON.stringify(applied, null, 2) : loadReport(applied, title));
      if (!values['no-save']) {
        const { name, text } = await seedFileOf(applied.id, deps);
        const path = join(config.seedDir, name);
        await writeFile(path, text, 'utf8');
        console.error(`Saved ${path}`);
      }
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

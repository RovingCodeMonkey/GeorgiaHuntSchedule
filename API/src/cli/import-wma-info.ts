/**
 * Fetches Georgia DNR's property layer (camping, ADA access, boat ramp, DNR's page and nearby
 * lodging per WMA, VPA and park; one slow request) and applies it through the same data-source path
 * as the admin Data sources page (source `wma-info`: stage with a preview, then apply: a backup
 * first, the load recorded, the layer archived). Lands whose amenities staff set themselves keep
 * them. Writes `seed/wma-info.json` (commit it) unless `--no-save` is given. A preview with errors
 * is not applied.
 *   npm run import-wma-info [-- --json] [--no-save]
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
import { createWmaInfoSource } from '../infra/harvest/index.js';
import { createLogger } from '../lib/logger.js';
import { applyLoad, seedFileOf, stageFetch, toDataLoad } from '../services/data-sources/loads.js';
import { loadReport } from './load-report.js';

const CLI_ACTOR: AuditActor = { userId: null, label: 'cli:import-wma-info', requestId: null };

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      'no-save': { type: 'boolean', default: false },
    },
  });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const source = createWmaInfoSource(config, logger, null);
  if (!source) throw new Error('DNR imports are off (HARVEST_STATS_URL=off)');

  const stores = await openStores(config, georgiaProfile, logger);
  const deps = dataSourceDeps({
    config,
    profile: georgiaProfile,
    logger,
    stores,
    harvestSource: null,
    turkeySource: null,
    wmaInfoSource: source,
    landOutlineSource: null,
    archive: folderSourceArchive(config.sourceArchiveDir),
    probes: null,
  });
  try {
    const staged = await stageFetch('wma-info', null, deps, CLI_ACTOR);
    const title = 'DNR property info';
    if (staged.preview.errors.length > 0) {
      console.log(values.json ? JSON.stringify(toDataLoad(staged), null, 2) : loadReport(toDataLoad(staged), title));
      console.error(`The layer has errors: staged as load ${String(staged.id)}, not applied`);
      process.exitCode = 1;
      return;
    }
    const applied = toDataLoad(await applyLoad(staged.id, deps, CLI_ACTOR));
    console.log(values.json ? JSON.stringify(applied, null, 2) : loadReport(applied, title));
    if (!values['no-save']) {
      const { name, text } = await seedFileOf(applied.id, deps);
      const path = join(config.seedDir, name);
      await writeFile(path, text, 'utf8');
      console.error(`Saved ${path}`);
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

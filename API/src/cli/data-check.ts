/**
 * Runs the daily check for new data now (domain/data-checks.ts), as the server's timer does with
 * DATA_CHECKS=on: each source's probes, downloads only where one moved, and a staged load (origin
 * `auto`) only where the download differs from what is applied. Nothing is applied. Metered like the
 * timer's run (DATA_CHECK_MAX_REQUESTS, HARVEST_STATS_RPM, DNR_WEB_RPM). Runs whatever DATA_CHECKS
 * says: asking for it is the choice.
 *   npm run data:check [-- --source=cwd] [--force]
 *   --force: check sources that aren't due yet.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { dataSourceDeps, openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { isSourceKey, type SourceKey } from '../domain/data-sources.js';
import { HttpSourceProbes } from '../infra/data-checks/http-probes.js';
import { folderSourceArchive } from '../infra/data/source-archive.js';
import {
  createArcgisClient,
  createHarvestSource,
  createTurkeySource,
  createLandOutlineSource,
  createWmaInfoSource,
} from '../infra/harvest/index.js';
import { createLogger } from '../lib/logger.js';
import { runChecks } from '../services/data-sources/check.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string', multiple: true },
      force: { type: 'boolean', default: false },
    },
  });
  const keys: SourceKey[] = [];
  for (const key of values.source ?? []) {
    if (!isSourceKey(key)) throw new Error(`Unknown source "${key}"`);
    keys.push(key);
  }
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const arcgis = createArcgisClient(config, logger);
  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const deps = dataSourceDeps({
      config,
      profile: georgiaProfile,
      logger,
      stores,
      harvestSource: createHarvestSource(config, logger, arcgis),
      turkeySource: createTurkeySource(config, logger, arcgis),
      wmaInfoSource: createWmaInfoSource(config, logger, arcgis),
      landOutlineSource: createLandOutlineSource(config, logger, arcgis),
      archive: folderSourceArchive(config.sourceArchiveDir),
      probes: new HttpSourceProbes({ arcgis, webRpm: config.dataChecks.webRpm, logger }),
    });
    const reports = await runChecks(deps, {
      ...(keys.length > 0 ? { keys } : {}),
      force: values.force,
      maxRequests: config.dataChecks.maxRequests,
      actor: { userId: null, label: 'cli:data-check', requestId: null },
    });
    for (const r of reports) {
      const staged = r.staged.length > 0 ? ` (loads ${r.staged.join(', ')})` : '';
      console.log(`${r.sourceKey}: ${r.outcome}: ${r.message}${staged}`);
      if (r.outcome === 'failed') process.exitCode = 1;
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

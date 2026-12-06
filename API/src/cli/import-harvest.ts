/**
 * Fetches seasons of DNR's WMA hunt summaries and applies them, through the same data-source path as
 * the admin Data sources page (stage with a preview, then apply: a backup first, the load recorded,
 * the raw rows archived). Seasons run oldest first. Each applied season's rows are saved to
 * `seed/harvest-YYYY.json` (commit them) unless `--no-save` is given. A preview with errors is not
 * applied. The service is queried slowly on purpose (HARVEST_STATS_RPM).
 *   npm run import-harvest -- --year=2024 [--year=2025 …] [--json] [--no-save]
 */
import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { dataSourceDeps, openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import type { DataLoad } from '../domain/data-sources.js';
import type { AuditActor } from '../domain/stores.js';
import { folderSourceArchive } from '../infra/data/source-archive.js';
import { createHarvestSource } from '../infra/harvest/index.js';
import { createLogger } from '../lib/logger.js';
import { applyLoad, seedFileOf, stageFetch, toDataLoad } from '../services/data-sources/loads.js';

const CLI_ACTOR: AuditActor = { userId: null, label: 'cli:import-harvest', requestId: null };

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      year: { type: 'string', multiple: true },
      json: { type: 'boolean', default: false },
      'no-save': { type: 'boolean', default: false },
    },
  });
  // Oldest first: each season's history only counts the seasons before it.
  const years = [...new Set((values.year ?? []).map(Number))].sort((a, b) => a - b);
  if (years.length === 0 || years.some((y) => !Number.isInteger(y) || y < 2019)) {
    throw new Error('Usage: npm run import-harvest -- --year=2025 [--year=2024]');
  }
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const source = createHarvestSource(config, logger);
  if (!source) throw new Error('Harvest imports are off (HARVEST_STATS_URL=off)');

  const stores = await openStores(config, georgiaProfile, logger);
  const deps = dataSourceDeps({
    config,
    profile: georgiaProfile,
    logger,
    stores,
    harvestSource: source,
    archive: folderSourceArchive(config.sourceArchiveDir),
  });
  try {
    for (const year of years) {
      const staged = await stageFetch('wma-summaries', year, deps, CLI_ACTOR);
      if (staged.preview.errors.length > 0) {
        console.log(values.json ? JSON.stringify(toDataLoad(staged), null, 2) : report(toDataLoad(staged)));
        console.error(`Season ${String(year)} has errors: staged as load ${String(staged.id)}, not applied`);
        process.exitCode = 1;
        continue;
      }
      const applied = toDataLoad(await applyLoad(staged.id, deps, CLI_ACTOR));
      console.log(values.json ? JSON.stringify(applied, null, 2) : report(applied));
      if (!values['no-save']) {
        const { name, text } = await seedFileOf(applied.id, deps);
        const path = join(config.seedDir, name);
        await writeFile(path, text, 'utf8');
        console.error(`Saved ${path}`);
      }
    }
  } finally {
    await stores.close();
  }
}

function report(load: DataLoad): string {
  const { preview } = load;
  const lines = [
    `Season ${String(load.seasonStartYear)}: load ${String(load.id)} ${load.status}; ` +
      `${String(preview.counts.added)} added, ${String(preview.counts.changed)} changed, ` +
      `${String(preview.counts.removed)} removed, ${String(preview.counts.unchanged)} unchanged`,
    ...preview.facts.map((f) => `  ${f.label}: ${String(f.value)}`),
  ];
  const section = (title: string, items: readonly string[]): void => {
    if (items.length === 0) return;
    lines.push(`  ${title} (${String(items.length)}):`, ...items.map((i) => `    ${i}`));
  };
  section(
    'Loose area matches',
    preview.looseMatches.map((f) => `${f.sourceName}  ->  ${f.matchedName}  [${f.method}]`),
  );
  section('Areas not found (rows not stored)', preview.notMatched);
  section('Errors', preview.errors);
  section('Warnings', preview.warnings);
  return lines.join('\n');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

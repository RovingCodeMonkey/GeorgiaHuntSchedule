/**
 * Fetches a season's harvest statistics (Georgia DNR "WMA Hunt Summaries"), stores them, links
 * them to that season's hunts and recomputes every hunt's history. Seasons run oldest first. The
 * raw rows are saved to `seed/harvest-YYYY.json` (commit them) unless `--no-save` is given.
 * The service is queried slowly on purpose (HARVEST_STATS_RPM).
 *   npm run import-harvest -- --year=2024 [--year=2025 …] [--json] [--no-save]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import type { HarvestImportSummary, HarvestSource, HarvestSourceRow } from '../domain/harvest.js';
import type { AuditActor } from '../domain/stores.js';
import { harvestSeedFiles } from '../infra/data/harvest-seed-files.js';
import { createHarvestSource } from '../infra/harvest/index.js';
import { createLogger } from '../lib/logger.js';
import { importHarvestStats } from '../services/harvest-stats.js';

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
  const harvestConfig = config.harvestStats;
  if (!source || !harvestConfig) throw new Error('Harvest imports are off (HARVEST_STATS_URL=off)');
  const seeds = harvestSeedFiles(config.seedDir);

  const stores = await openStores(config, georgiaProfile, logger);
  try {
    for (const year of years) {
      let fetched: HarvestSourceRow[] = [];
      const fetchedAt = new Date();
      const recording: HarvestSource = {
        fetchSeason: async (y) => (fetched = await source.fetchSeason(y)),
      };
      const summary = await importHarvestStats(
        year,
        { source: recording, stores, profile: georgiaProfile, logger, now: () => fetchedAt },
        CLI_ACTOR,
      );
      console.log(values.json ? JSON.stringify(summary, null, 2) : report(summary));
      if (!values['no-save']) {
        const path = await seeds.write({
          seasonStartYear: year,
          source: harvestConfig.url,
          fetchedAt: fetchedAt.toISOString(),
          rows: fetched,
        });
        console.error(`Saved ${path}`);
      }
    }
  } finally {
    await stores.close();
  }
}

function report(s: HarvestImportSummary): string {
  const lines = [
    `Season ${String(s.seasonStartYear)}-${String(s.seasonStartYear + 1)}: ${String(s.rowsFetched)} rows fetched, ` +
      `${String(s.rowsSkipped)} other species skipped, ${String(s.statsStored)} statistics stored, ` +
      `${String(s.statsLinked)} linked to ${String(s.huntsLinked)} hunts; ` +
      `${String(s.huntsWithHistory)} hunts (all seasons) have history`,
  ];
  const section = (title: string, items: readonly string[]): void => {
    if (items.length === 0) return;
    lines.push(`  ${title} (${String(items.length)}):`, ...items.map((i) => `    ${i}`));
  };
  section(
    'Fuzzy area matches',
    s.fuzzyWmas.map((f) => `${f.sourceName}  ->  ${f.matchedName}  [${f.method}]`),
  );
  section('Areas not found (rows not stored)', s.unmatchedWmas);
  section(
    'Labels not understood (rows not stored)',
    s.unparsedLabels.map((u) => `${u.sourceName}: ${u.hunt}`),
  );
  section(
    'Statistics matching no hunt',
    s.unlinkedStats.map((u) => `${u.place}: ${u.hunt}`),
  );
  return lines.join('\n');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

/**
 * Tests ways to estimate an area's best buck on the areas with a scored one, predicting each from all
 * the others (trophy plan, section 2): a new source goes into the estimate only if it lowers the
 * average miss here.
 *   npm run antler-test
 * Only areas with check-in data whose buck isn't also their county's record count (the plan's test).
 */
import 'dotenv/config';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { countyKey } from '../domain/county-graph.js';
import { createLogger } from '../lib/logger.js';
import { backtest, type BacktestPoint } from '../services/antler-backtest.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger('warn');
  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const rule = georgiaProfile.trophy;
    const [lands, listed, countyRecords, registry, areas, stats] = await Promise.all([
      stores.publicLands.listDetailed(),
      stores.antlers.listed(),
      stores.antlers.countyRecords(),
      stores.antlers.registryByCounty(),
      stores.areaHarvest.countyAreas(),
      stores.harvestStats.allStatsForMatch(),
    ]);
    const record = new Map<string, number>();
    for (const c of countyRecords) record.set(countyKey(c.county), c.score_eighths / 8);
    for (const [county, r] of registry) {
      const key = countyKey(county);
      record.set(key, Math.max(record.get(key) ?? 0, r.best.score_eighths / 8));
    }
    const density = (county: string): number | null => {
      const sqMi = areas.get(county) ?? [...areas].find(([name]) => countyKey(name) === countyKey(county))?.[1];
      if (!sqMi) return null;
      return Math.log1p(((registry.get(county)?.count ?? 0) / sqMi) * 100);
    };
    const bucks = new Map<number, Map<number, number>>();
    for (const s of stats) {
      if (s.publicLandId === null || s.harvestedMale === null || !rule.animals.includes(s.animal)) continue;
      const seasons = bucks.get(s.publicLandId) ?? new Map<number, number>();
      seasons.set(s.seasonStartYear, (seasons.get(s.seasonStartYear) ?? 0) + s.harvestedMale);
      bucks.set(s.publicLandId, seasons);
    }

    // One point per list row (a row naming several lands takes all their counties and check-ins).
    const byRow = new Map<string, { score: number; landIds: number[] }>();
    for (const row of listed.values()) {
      if (row.kind !== 'scored') continue;
      const seen = byRow.get(row.sourceName) ?? { score: row.score_eighths / 8, landIds: [] };
      seen.landIds.push(row.landId);
      byRow.set(row.sourceName, seen);
    }
    const landsById = new Map(lands.map((l) => [l.id, l]));
    const points: BacktestPoint[] = [];
    for (const [name, row] of byRow) {
      const counties = [...new Set(row.landIds.flatMap((id) => landsById.get(id)?.counties ?? []))];
      const logs = counties.flatMap((c) => {
        const d = density(c);
        return d === null ? [] : [d];
      });
      const records = counties.flatMap((c) => {
        const r = record.get(countyKey(c));
        return r === undefined ? [] : [r];
      });
      const seasons = row.landIds.flatMap((id) => [...(bucks.get(id) ?? new Map<number, number>()).values()]);
      const perSeason =
        seasons.length === 0
          ? null
          : seasons.reduce((a, b) => a + b, 0) / Math.max(1, ...row.landIds.map((id) => bucks.get(id)?.size ?? 0));
      const countyRecord = records.length > 0 ? Math.max(...records) : null;
      if (logs.length === 0 || perSeason === null || countyRecord === row.score) continue;
      points.push({
        name,
        score: row.score,
        countyRecord,
        logDensity: logs.reduce((a, b) => a + b, 0) / logs.length,
        checkins: perSeason,
      });
    }
    console.log(`Scored areas tested: ${String(points.length)}\n`);
    for (const r of backtest(points, rule.estimate.defaultCheckins)) {
      console.log(`${r.miss.toFixed(1).padStart(6)}″  ${r.method} (${String(r.areas)} areas)`);
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

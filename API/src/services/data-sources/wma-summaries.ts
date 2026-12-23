/**
 * Georgia DNR's WMA hunt summaries (check-in hunters and harvest per hunt), one season per load.
 * Fetched from the ArcGIS layer behind DNR's dashboard; committed as `seed/harvest-YYYY.json`.
 * Matching and storing are `services/harvest-stats.ts`, shared with the CLI.
 */
import { z } from 'zod';
import { MAX_PREVIEW_CHANGES, type CellValue, type LoadPreview } from '../../domain/data-sources.js';
import { EMPTY_PROBE, type GroupFigures } from '../../domain/data-checks.js';
import { NotFoundError } from '../../domain/errors.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { HarvestSourceRowSchema, type HarvestStat, type HarvestStatInput } from '../../domain/harvest.js';
import { refreshAntlerEstimates } from '../antlers.js';
import { refreshHarvestHistory } from '../harvest-history.js';
import { matchStatsToHunts, prepareHarvestSeason, seasonLabel, statKey, storeHarvestSeason } from '../harvest-stats.js';
import { defineSource, diffRows, sha256, type DataSourceDeps } from './types.js';

export const WmaSummariesInputSchema = z.object({
  /** ISO timestamp of the fetch (kept on the stored statistics). */
  fetchedAt: z.string().min(1),
  rows: z.array(HarvestSourceRowSchema),
});
export type WmaSummariesInput = z.infer<typeof WmaSummariesInputSchema>;

/** Unparsed labels listed one by one in the warnings, at most. */
const LISTED_LABELS = 20;

export const wmaSummaries = defineSource<WmaSummariesInput>({
  key: 'wma-summaries',
  name: 'WMA hunt summaries',
  description: 'Hunters and deer or bears checked in per WMA hunt, each season (harvest history on hunts).',
  publisher: 'Georgia DNR',
  seasonal: true,
  inputSchema: WmaSummariesInputSchema,

  inputHash: (input) => sha256(JSON.stringify([...input.rows].sort((a, b) => a.objectId - b.objectId))),

  canFetch: (deps) => deps.harvestSource !== null,

  async fetch(season, deps) {
    const year = seasonOf(season);
    if (!deps.harvestSource) throw new NotFoundError('Harvest fetches are turned off on this server');
    const fetchedAt = new Date().toISOString();
    const rows = await deps.harvestSource.fetchSeason(year);
    if (rows.length === 0) throw new NotFoundError(`No harvest data published for the ${seasonLabel(year)} season`);
    const input: WmaSummariesInput = { fetchedAt, rows };
    return {
      input,
      sourceUrl: deps.harvestSourceUrl,
      files: [{ bytes: new TextEncoder().encode(JSON.stringify(rows)), ext: 'json' }],
    };
  },

  check: {
    canCheck: (deps) => deps.harvestSource !== null && deps.harvestSourceUrl !== null,
    // Weekly; daily February to May, when the past season's summaries appear.
    everyDays: (today) => (DAILY_MONTHS.has(Number(today.slice(5, 7))) ? 1 : 7),
    async run(ctx) {
      const { harvestSource, harvestSourceUrl: url } = ctx.deps;
      if (!harvestSource || url === null) throw new NotFoundError('Harvest fetches are turned off on this server');
      const previous = ctx.previous.layer ?? EMPTY_PROBE;
      const edited = await ctx.probes.layerEdited(url);
      const probes = { layer: { ...EMPTY_PROBE, dataLastEdit: edited } };
      if (edited !== null && edited === previous.dataLastEdit) {
        return { probes, changed: false, found: [], note: null, message: `No change since ${day(edited)}` };
      }
      // The layer moved (or doesn't say when): compare each season's figures before downloading any.
      const figures = await ctx.probes.groupFigures(url, SEASON_FIELD, SUM_FIELDS);
      const today = georgiaToday(ctx.now);
      const held = new Set(await ctx.deps.stores.harvestStats.seasons());
      const newest = Math.max(0, ...held);
      const found = [];
      for (const [label, figure] of [...figures].sort(([a], [b]) => a.localeCompare(b))) {
        const season = Number(label);
        // A season still running is left alone until it is over (its summaries keep coming).
        if (!Number.isInteger(season) || (!held.has(season) && !seasonOver(season, today))) continue;
        // Seasons we hold, and newer ones; never older history nobody chose to load.
        if (!held.has(season) && season < newest) continue;
        const current = await ctx.deps.stores.dataLoads.current('wma-summaries', season);
        const stored = WmaSummariesInputSchema.safeParse(current?.input);
        if (stored.success && sameFigures(figuresOf(stored.data.rows), figure)) continue;
        ctx.spend();
        const rows = await harvestSource.fetchSeason(season);
        if (rows.length === 0) continue;
        found.push({
          season,
          fetched: {
            input: { fetchedAt: ctx.now.toISOString(), rows },
            sourceUrl: url,
            files: [{ bytes: new TextEncoder().encode(JSON.stringify(rows)), ext: 'json' }],
          },
        });
      }
      const when = edited === null ? 'The layer doesn’t say when it changed' : `Layer edited ${day(edited)}`;
      return {
        probes,
        changed: true,
        found,
        note: null,
        message:
          found.length === 0
            ? `${when}; no season’s figures changed`
            : `${when}; figures changed for ${found.map((f) => seasonLabel(f.season)).join(', ')}`,
      };
    },
  },

  async expected(deps, today) {
    // DNR posts a season's summaries in the spring after it closes; by June it is overdue.
    const year = Number(today.slice(0, 4));
    const due = Number(today.slice(5, 7)) >= EXPECTED_BY_MONTH ? year - 1 : year - 2;
    const held = await deps.stores.harvestStats.seasons();
    if (held.length === 0 || held.includes(due) || Math.max(...held) > due) return null;
    return `The ${seasonLabel(due)} summaries usually appear by June`;
  },

  async preview(input, season, deps) {
    const year = seasonOf(season);
    const prepared = await prepareHarvestSeason(input.rows, year, deps);
    const stored = await deps.stores.harvestStats.list({ seasonStartYears: [year] });
    const before = new Map(
      stored.map((s) => [statKey(s.sourceObjectId, s.animal), row(s, s.publicLandName ?? s.locationName)]),
    );
    const after = new Map(
      prepared.stats.map((s) => [
        statKey(s.sourceObjectId, s.animal),
        row(s, (s.publicLandId === null ? undefined : prepared.landNames.get(s.publicLandId)) ?? s.locationName),
      ]),
    );
    const diff = diffRows(before, after, MAX_PREVIEW_CHANGES);

    // Link with throwaway ids: how many hunts the season would describe, and what it wouldn't.
    const links = matchStatsToHunts(
      prepared.stats.map((s, i) => ({ ...s, id: i + 1 })),
      prepared.hunts,
    );
    const linkedStats = new Set(links.map((l) => l.harvestStatId)).size;
    const unlinked = prepared.hunts.length > 0 ? prepared.stats.length - linkedStats : 0;

    const errors: string[] = [];
    const warnings: string[] = [];
    if (input.rows.length === 0) errors.push(`No rows for the ${seasonLabel(year)} season`);
    if (prepared.unparsedLabels.length > 0) {
      warnings.push(
        `${String(prepared.unparsedLabels.length)} hunt labels weren't understood, so their rows won't be stored` +
          listed(tally(prepared.unparsedLabels.map((u) => `${u.sourceName}: ${u.hunt.trim() || '(blank)'}`))),
      );
    }
    if (prepared.unmatchedWmas.length > 0) {
      warnings.push(
        `${String(prepared.unmatchedWmas.length)} area names matched none of our places; their rows won't be stored`,
      );
    }
    if (unlinked > 0) warnings.push(`${String(unlinked)} statistics describe none of this season's hunts`);
    if (prepared.hunts.length === 0) {
      warnings.push(`We have no hunts for ${seasonLabel(year)}: the season only feeds later seasons' history`);
    }

    const preview: LoadPreview = {
      ...diff,
      facts: [
        { label: 'Rows from the source', value: prepared.rowsFetched },
        { label: 'Other species (skipped)', value: prepared.rowsSkipped },
        { label: 'Statistics to store', value: prepared.stats.length },
        { label: 'Hunts they describe', value: new Set(links.map((l) => l.huntId)).size },
        ...(prepared.ignoredWmas.length > 0
          ? [{ label: 'Areas ignored by staff aliases', value: prepared.ignoredWmas.length }]
          : []),
      ],
      notMatched: prepared.unmatchedWmas,
      looseMatches: prepared.fuzzyWmas.map((f) => ({ ...f })),
      errors,
      warnings,
    };
    return preview;
  },

  async apply(input, season, deps, actor) {
    const year = seasonOf(season);
    const prepared = await prepareHarvestSeason(input.rows, year, deps);
    await storeHarvestSeason(prepared, { ...deps, now: () => new Date(input.fetchedAt) }, actor);
    // Bucks checked in per season feed the app's antler estimates.
    await refreshAntlerEstimates(deps.stores, deps.profile);
  },

  storedSeasons: (deps) => deps.stores.harvestStats.seasons(),

  async hasData(season, deps) {
    return (await deps.stores.harvestStats.seasons()).includes(seasonOf(season));
  },

  async seeds(deps) {
    const files = deps.harvestSeeds;
    if (!files) return [];
    const entries = [];
    for (const year of await files.seasons()) {
      const seed = await files.read(year);
      entries.push({
        season: year,
        input: { fetchedAt: seed.fetchedAt, rows: [...seed.rows] },
        sourceUrl: seed.source,
      });
    }
    return entries;
  },

  async afterSeeds(applied, deps) {
    // Nothing loaded: recompute history anyway (≈0.3 s), so a database from before history existed,
    // or from an older formula, catches up.
    if (!applied && (await deps.stores.harvestStats.seasons()).length > 0) {
      deps.logger.info(
        'computed harvest history',
        await refreshHarvestHistory(deps.stores, deps.profile.trophy.animals),
      );
    }
  },

  seedFile(input, season, meta, deps: DataSourceDeps) {
    const seed = {
      seasonStartYear: seasonOf(season),
      source: meta.sourceUrl ?? deps.harvestSourceUrl ?? '',
      fetchedAt: input.fetchedAt,
      rows: input.rows,
    };
    if (!deps.harvestSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.harvestSeeds.text(seed);
  },
});

const DAILY_MONTHS: ReadonlySet<number> = new Set([2, 3, 4, 5]);
/** The layer's season field (text: '2025'). */
const SEASON_FIELD = 'Season';
/** Fields summed per season to tell whether a season's figures changed without downloading it. */
const SUM_FIELDS = ['num_hunters', 'total_deer', 'total_bears'] as const;
/** The month by which last season's summaries are usually out (June). */
const EXPECTED_BY_MONTH = 6;

/** The hunt year starting in `season` is over once its winter hunts are (February 1 after it). */
function seasonOver(season: number, today: string): boolean {
  return today >= `${String(season + 1)}-02-01`;
}

/** The same figures the layer's statistics query gives, from stored rows. */
function figuresOf(rows: readonly WmaSummariesInput['rows'][number][]): GroupFigures {
  const sum = (pick: (r: WmaSummariesInput['rows'][number]) => number | null): number =>
    rows.reduce((total, r) => total + (pick(r) ?? 0), 0);
  return {
    count: rows.length,
    sums: {
      num_hunters: sum((r) => r.numHunters),
      total_deer: sum((r) => r.totalDeer),
      total_bears: sum((r) => r.totalBears),
    },
  };
}

function sameFigures(a: GroupFigures, b: GroupFigures): boolean {
  return a.count === b.count && SUM_FIELDS.every((f) => Math.abs((a.sums[f] ?? 0) - (b.sums[f] ?? 0)) < 0.001);
}

/** "Dec 4, 2026" (Georgia time) of a millisecond timestamp. */
function day(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ms));
}

function seasonOf(season: number | null): number {
  if (season === null) throw new NotFoundError('WMA hunt summaries are loaded one season at a time');
  return season;
}

/** One statistic as the preview compares and shows it. */
function row(
  s: HarvestStat | HarvestStatInput,
  place: string | null,
): { label: string; cells: Record<string, CellValue> } {
  const where = place ?? s.sourceWma;
  return {
    label: `${where}: ${s.animal} · ${s.sourceHunt}`,
    cells: {
      Place: where,
      Weapon: s.weaponType,
      Dates: s.startDate === null ? 'Whole season' : `${s.startDate} – ${s.endDate ?? ''}`,
      Hunters: s.hunterNumber,
      Bucks: s.harvestedMale,
      Does: s.harvestedFemale,
      Total: s.harvestedTotal,
    },
  };
}

/** Each label once, with "(×n)" when the source repeats it. */
function tally(labels: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts].map(([label, n]) => (n > 1 ? `${label} (×${String(n)})` : label));
}

function listed(items: readonly string[]): string {
  const shown = items.slice(0, LISTED_LABELS).join('; ');
  return `: ${shown}${items.length > LISTED_LABELS ? `; and ${String(items.length - LISTED_LABELS)} more` : ''}`;
}

/**
 * Georgia DNR's WMA hunt summaries (check-in hunters and harvest per hunt), one season per load.
 * Fetched from the ArcGIS layer behind DNR's dashboard; committed as `seed/harvest-YYYY.json`.
 * Matching and storing are `services/harvest-stats.ts`, shared with the CLI.
 */
import { z } from 'zod';
import { MAX_PREVIEW_CHANGES, type CellValue, type LoadPreview } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import { HarvestSourceRowSchema, type HarvestStat, type HarvestStatInput } from '../../domain/harvest.js';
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
      deps.logger.info('computed harvest history', await refreshHarvestHistory(deps.stores));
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

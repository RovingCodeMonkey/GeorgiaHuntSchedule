/**
 * Harvest statistics: fetch a season's check-in summaries, match each to one of our places,
 * store one statistic per animal, then link statistics to the hunts they describe.
 *
 * Links use hunt ids. A booklet re-import updates hunts in place, so links survive it, but a hunt's
 * dates or place may have moved, so `relinkHarvestStats` still runs after every import
 * (`persistExtraction`).
 */
import type { BookletProfile } from '../config/profile.js';
import { NotFoundError } from '../domain/errors.js';
import type {
  HarvestCandidateHunt,
  HarvestImportSummary,
  HarvestSource,
  HarvestStatForMatch,
  HarvestSourceRow,
  HarvestStatInput,
  HarvestStatLink,
} from '../domain/harvest.js';
import type { AuditActor, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { parseHarvestLabel } from '../parser/harvest-label.js';
import { areaKey } from '../parser/text.js';
import { refreshHarvestHistory } from './harvest-history.js';
import { createAreaResolver, type AreaResolution } from './harvest-names.js';
import { dayNumber, DEER_ONLY_TIE_BREAKS, isFallbackWeapon, tagAgreement } from './harvest-rules.js';
import { areaAliasesOf } from './place-aliases.js';

export interface HarvestImportDeps {
  readonly source: HarvestSource;
  readonly stores: Stores;
  readonly profile: BookletProfile;
  readonly logger: Logger;
  readonly now?: () => Date;
  /** Skip the database copy taken before the season is replaced (start-up seeding: nothing to lose). */
  readonly skipBackup?: boolean;
}

/** A dated statistic that overlaps no hunt may still be one that moved by a few days. */
const NEAR_DATE_DAYS = 3;

/** A season's statistics as they would be stored, and what didn't match. Nothing written yet. */
export interface PreparedHarvestSeason {
  readonly seasonStartYear: number;
  readonly rowsFetched: number;
  /** Rows for other species (feral hogs…). */
  readonly rowsSkipped: number;
  readonly stats: readonly HarvestStatInput[];
  readonly hunts: readonly HarvestCandidateHunt[];
  /** Public land id → name, for labels. */
  readonly landNames: ReadonlyMap<number, string>;
  readonly fuzzyWmas: HarvestImportSummary['fuzzyWmas'];
  readonly unmatchedWmas: readonly string[];
  /** Source names staff marked "not one of ours" (`place_aliases.ignore`): not stored, not reported. */
  readonly ignoredWmas: readonly string[];
  readonly unparsedLabels: HarvestImportSummary['unparsedLabels'];
}

export interface HarvestPrepareDeps {
  readonly stores: Stores;
  readonly profile: BookletProfile;
}

/** Fetches, matches and stores a season's statistics (replacing the season's earlier ones). */
export async function importHarvestStats(
  seasonStartYear: number,
  deps: HarvestImportDeps,
  actor: AuditActor,
): Promise<HarvestImportSummary> {
  const rows = await deps.source.fetchSeason(seasonStartYear);
  if (rows.length === 0) {
    throw new NotFoundError(`No harvest data published for the ${seasonLabel(seasonStartYear)} season`);
  }
  const prepared = await prepareHarvestSeason(rows, seasonStartYear, deps);
  if (!deps.skipBackup) await deps.stores.backup(`before-harvest-${String(seasonStartYear)}`);
  return storeHarvestSeason(prepared, deps, actor);
}

/** Parses labels and matches area names (profile and staff aliases), without writing anything. */
export async function prepareHarvestSeason(
  rows: readonly HarvestSourceRow[],
  seasonStartYear: number,
  deps: HarvestPrepareDeps,
): Promise<PreparedHarvestSeason> {
  const { stores, profile } = deps;
  const [hunts, lands, aliases] = await Promise.all([
    stores.harvestStats.candidateHunts(seasonStartYear),
    stores.publicLands.listDetailed(),
    areaAliasesOf(stores, profile),
  ]);
  // Seasons older than our booklets have no hunts of their own: match their areas against every
  // season's hunt locations, so places without a public land still get history.
  const huntPlaces = hunts.length > 0 ? hunts : await stores.harvestStats.historyCandidates();
  const resolver = createAreaResolver({
    huntPlaces,
    lands: lands.map((l) => ({ id: l.id, name: l.name })),
    aliases: aliases.aliases,
  });
  const resolved = new Map<string, AreaResolution | null>();
  const ignored = new Set<string>();
  const resolve = (name: string): AreaResolution | null => {
    if (aliases.ignored.has(areaKey(name))) {
      ignored.add(name);
      return null;
    }
    if (!resolved.has(name)) resolved.set(name, name === '' ? null : resolver(name));
    return resolved.get(name) ?? null;
  };

  const stats: HarvestStatInput[] = [];
  const unparsedLabels: { sourceName: string; hunt: string }[] = [];
  let rowsSkipped = 0;
  for (const row of rows) {
    const parsed = parseHarvestLabel(row.hunt, seasonStartYear, profile.harvest);
    if (parsed.kind === 'other-species') {
      rowsSkipped++;
      continue;
    }
    if (parsed.kind === 'unparsed') {
      unparsedLabels.push({ sourceName: row.wmaName, hunt: row.hunt });
      continue;
    }
    const place = resolve(row.wmaName);
    if (!place) continue;
    const { label } = parsed;
    const common = {
      seasonStartYear,
      publicLandId: place.publicLandId,
      locationName: place.locationName,
      weaponType: label.weaponType,
      startDate: label.startDate,
      endDate: label.endDate,
      hunterNumber: row.numHunters ?? 0,
      sourceObjectId: row.objectId,
      sourceWma: row.wmaName,
      sourceHunt: row.hunt,
    };
    for (const animal of label.animals) {
      if (animal === 'Deer') {
        const bucks = row.numBucks ?? 0;
        const does = row.numDoes ?? 0;
        stats.push({
          ...common,
          animal,
          harvestedMale: bucks,
          harvestedFemale: does,
          harvestedTotal: row.totalDeer ?? bucks + does,
          tags: label.tags,
        });
      } else {
        stats.push({
          ...common,
          animal,
          harvestedMale: null,
          harvestedFemale: null,
          harvestedTotal: row.totalBears ?? 0,
          tags: label.tags.filter((t) => !DEER_ONLY_TIE_BREAKS.has(t)),
        });
      }
    }
  }

  const fuzzyWmas = [...resolved.entries()]
    .flatMap(([sourceName, r]) =>
      r && r.method !== 'exact' ? [{ sourceName, matchedName: r.matchedName, method: r.method }] : [],
    )
    .sort((a, b) => a.sourceName.localeCompare(b.sourceName));
  const unmatchedWmas = [...resolved.entries()]
    .filter(([, r]) => r === null)
    .map(([name]) => name || '(no area name)')
    .sort((a, b) => a.localeCompare(b));

  return {
    seasonStartYear,
    rowsFetched: rows.length,
    rowsSkipped,
    stats,
    hunts,
    landNames: new Map(lands.map((l) => [l.id, l.name])),
    fuzzyWmas,
    unmatchedWmas,
    ignoredWmas: [...ignored].sort((a, b) => a.localeCompare(b)),
    unparsedLabels,
  };
}

/**
 * Stores a prepared season (replacing the season's statistics), links it to hunts and recomputes
 * every hunt's history. The caller takes the backup.
 */
export async function storeHarvestSeason(
  prepared: PreparedHarvestSeason,
  deps: { readonly stores: Stores; readonly logger: Logger; readonly now?: () => Date },
  actor: AuditActor,
): Promise<HarvestImportSummary> {
  const { stores, logger } = deps;
  const { seasonStartYear, stats, hunts, fuzzyWmas, unmatchedWmas, unparsedLabels } = prepared;
  const stored = await stores.harvestStats.replaceSeason(
    seasonStartYear,
    stats,
    (deps.now?.() ?? new Date()).toISOString(),
    actor,
    {
      rowsFetched: prepared.rowsFetched,
      rowsSkipped: prepared.rowsSkipped,
      statsStored: stats.length,
      fuzzyWmas: fuzzyWmas.length,
      unmatchedWmas: unmatchedWmas.length,
      unparsedLabels: unparsedLabels.length,
    },
  );
  const links = matchStatsToHunts(stored, hunts);
  await stores.harvestStats.replaceLinks(seasonStartYear, links);
  const history = await refreshHarvestHistory(stores);

  const linkedStats = new Set(links.map((l) => l.harvestStatId));
  const placeName = new Map(
    stats.map((s) => [
      statKey(s.sourceObjectId, s.animal),
      (s.publicLandId === null ? undefined : prepared.landNames.get(s.publicLandId)) ?? s.locationName ?? s.sourceWma,
    ]),
  );
  const huntLabel = new Map(stats.map((s) => [statKey(s.sourceObjectId, s.animal), s.sourceHunt]));
  // A season older than our booklets has no hunts to link to: every statistic would be listed.
  const unlinkedStats = stored
    .filter((s) => hunts.length > 0 && !linkedStats.has(s.id))
    .map((s) => ({
      place: placeName.get(statKey(s.sourceObjectId, s.animal)) ?? '',
      hunt: `${s.animal}: ${huntLabel.get(statKey(s.sourceObjectId, s.animal)) ?? ''}`,
    }));

  const summary: HarvestImportSummary = {
    seasonStartYear,
    rowsFetched: prepared.rowsFetched,
    rowsSkipped: prepared.rowsSkipped,
    statsStored: stored.length,
    statsLinked: linkedStats.size,
    huntsLinked: new Set(links.map((l) => l.huntId)).size,
    huntsWithHistory: history.withHistory,
    fuzzyWmas,
    unmatchedWmas,
    unparsedLabels,
    unlinkedStats,
  };
  logger.info('harvest statistics stored', {
    seasonStartYear,
    rowsFetched: summary.rowsFetched,
    statsStored: summary.statsStored,
    statsLinked: summary.statsLinked,
    huntsLinked: summary.huntsLinked,
    unmatchedWmas: unmatchedWmas.length,
    huntsWithHistory: summary.huntsWithHistory,
  });
  return summary;
}

/**
 * Links a season's stored statistics to its current hunts again and recomputes every hunt's history
 * (after hunts were re-imported: their ids and dates changed).
 */
export async function relinkHarvestStats(
  stores: Stores,
  seasonStartYear: number,
): Promise<{ readonly statsLinked: number; readonly huntsLinked: number }> {
  const stats = await stores.harvestStats.statsForMatch(seasonStartYear);
  const links =
    stats.length === 0 ? [] : matchStatsToHunts(stats, await stores.harvestStats.candidateHunts(seasonStartYear));
  if (stats.length > 0) await stores.harvestStats.replaceLinks(seasonStartYear, links);
  // The season's hunts may have earlier seasons' history even when it has no statistics of its own.
  if ((await stores.harvestStats.seasons()).length > 0) await refreshHarvestHistory(stores);
  return {
    statsLinked: new Set(links.map((l) => l.harvestStatId)).size,
    huntsLinked: new Set(links.map((l) => l.huntId)).size,
  };
}

/**
 * Which hunts each statistic describes. Candidates share the statistic's place (its public land,
 * which covers sub-areas, or its location name), animal and weapon (or, when the place has no hunt
 * with that weapon, a compatible one: `WEAPON_FALLBACKS`).
 * - A dated statistic takes the hunts with the same dates; else the hunts its dates overlap; else
 *   the nearest hunt starting within a few days. Ties go to the hunts whose tags agree best.
 * - An undated statistic ("Deer Archery Either Sex") covers the whole weapon season: every
 *   candidate no dated statistic of the same place, animal and weapon has taken.
 */
export function matchStatsToHunts(
  stats: readonly HarvestStatForMatch[],
  hunts: readonly HarvestCandidateHunt[],
): HarvestStatLink[] {
  const links: HarvestStatLink[] = [];
  const candidatesOf = (s: HarvestStatForMatch): HarvestCandidateHunt[] => {
    const atPlace = hunts.filter(
      (h) =>
        h.animal === s.animal &&
        ((s.publicLandId !== null && h.publicLandId === s.publicLandId) ||
          (s.locationName !== null && h.locationName === s.locationName)),
    );
    const same = atPlace.filter((h) => h.weaponType === s.weaponType);
    if (same.length > 0) return same;
    return atPlace.filter((h) => isFallbackWeapon(s.weaponType, h.weaponType));
  };

  // Hunts taken by dated statistics, per place/animal/weapon.
  const taken = new Map<string, Set<number>>();
  const groupOf = (s: HarvestStatForMatch): string =>
    [s.publicLandId ?? '', s.locationName ?? '', s.animal, s.weaponType].join('\u001f');

  for (const stat of stats) {
    if (stat.startDate === null || stat.endDate === null) continue;
    const chosen = matchDated(stat, stat.startDate, stat.endDate, candidatesOf(stat));
    const group = taken.get(groupOf(stat)) ?? new Set<number>();
    for (const hunt of chosen) {
      links.push({ harvestStatId: stat.id, huntId: hunt.id });
      group.add(hunt.id);
    }
    taken.set(groupOf(stat), group);
  }
  for (const stat of stats) {
    if (stat.startDate !== null && stat.endDate !== null) continue;
    const used = taken.get(groupOf(stat));
    for (const hunt of candidatesOf(stat)) {
      if (!used?.has(hunt.id)) links.push({ harvestStatId: stat.id, huntId: hunt.id });
    }
  }
  return links;
}

function matchDated(
  stat: HarvestStatForMatch,
  start: string,
  end: string,
  candidates: readonly HarvestCandidateHunt[],
): HarvestCandidateHunt[] {
  const dated = candidates.filter((h) => h.startDate !== null && h.endDate !== null);
  const exact = dated.filter((h) => h.startDate === start && h.endDate === end);
  if (exact.length > 0) return bestByTags(stat, exact);
  const overlapping = dated.filter((h) => (h.startDate ?? '') <= end && (h.endDate ?? '') >= start);
  if (overlapping.length > 0) return bestByTags(stat, overlapping);
  const near = dated
    .map((h) => ({ hunt: h, days: Math.abs(dayNumber(h.startDate ?? start) - dayNumber(start)) }))
    .filter((x) => x.days <= NEAR_DATE_DAYS)
    .sort((a, b) => a.days - b.days || a.hunt.id - b.hunt.id);
  return near[0] ? [near[0].hunt] : [];
}

/** The candidates whose tie-break tags agree most with the statistic's label. */
function bestByTags(stat: HarvestStatForMatch, hunts: readonly HarvestCandidateHunt[]): HarvestCandidateHunt[] {
  const score = (h: HarvestCandidateHunt): number => tagAgreement(stat.animal, stat.tags, h.tags);
  const best = Math.max(...hunts.map(score));
  return hunts.filter((h) => score(h) === best);
}

export function statKey(objectId: number, animal: string): string {
  return `${String(objectId)}:${animal}`;
}

export function seasonLabel(year: number): string {
  return `${String(year)}–${String(year + 1)}`;
}

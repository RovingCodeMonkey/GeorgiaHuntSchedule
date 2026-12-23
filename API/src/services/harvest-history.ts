/**
 * Harvest history: what earlier seasons' check-in statistics say about each hunt. A hunt of season Y
 * is matched to at most one statistic of every earlier season S, directly (not through the earlier
 * season's hunts, which our booklets may not have), so history reaches back as far as the
 * statistics do.
 *
 * - Place: the statistic's public land (which covers sub-areas), or its location name compared
 *   loosely with the hunt's.
 * - Animal: the same. Weapon: the same, else a compatible one (`WEAPON_FALLBACKS`).
 * - Who may hunt: youth, mobility-impaired and Hunt & Learn hunts only match statistics of the
 *   same kind, and open hunts only open ones (`PARTICIPANT_TAGS`).
 * - Dates: hunts move a few days a year (most follow weekdays), so the statistic's dates are moved
 *   forward Y − S years and must land within `DATE_TOLERANCE_DAYS` of the hunt's, start and end
 *   both. The closest wins; ties go to the statistic whose tags, then name, agree with the hunt.
 *   When none is close, the season's undated statistic ("Deer Archery Either Sex", the whole weapon
 *   season) is used. An undated hunt only matches undated statistics.
 * - Seasons nobody hunted (0 hunters) are ignored.
 *
 * The average success rate is a pooled ratio, weighted toward recent seasons and steadied for small
 * hunts by a typical rate (`HISTORY_DECAY`, `PRIOR_HUNTERS`):
 *
 *   avg = (Σ λ^(Y−1−S) · harvest_S + k · p₀) / (Σ λ^(Y−1−S) · hunters_S + k)
 *
 * where p₀ is the pooled success of every earlier statistic for the same animal and weapon. Both
 * constants were chosen by backtesting: predicting 1,792 hunts' 2023–2025 success from their
 * earlier seasons, this cut the error by about 16% against λ = 3/7 without k, and by 45% against
 * last season alone.
 *
 * Only seasons before the hunt's own count: the history a hunter has when choosing.
 */
import type { HarvestStatForHistory, HistoryCandidateHunt, HuntHarvestHistory } from '../domain/harvest.js';
import type { Stores } from '../domain/stores.js';
import { dayNumber, isFallbackWeapon, sameParticipants, tagAgreement } from './harvest-rules.js';
import { looseKey as computeLooseKey } from './locations.js';

/**
 * Weight of each earlier season against the next more recent one (λ). For a hunt of season Y,
 * season S weighs `HISTORY_DECAY ** (Y − 1 − S)`: weight halves about every two seasons, so two
 * adjacent seasons share it ≈ 0.59 / 0.41 and seven ≈ 33 / 23 / 16 / 11 / 8 / 5 / 4%. A missing
 * season keeps its place in the sequence (older ones are not promoted). One season is a noisy
 * sample (weather, mast), so older ones still help.
 */
export const HISTORY_DECAY = 0.7;

/**
 * How many hunters' worth of the typical success rate (p₀) is added to every average (k). A hunt with
 * hundreds of hunters barely moves; one with 3 hunters and 2 deer is pulled toward the typical rate
 * instead of showing 67%.
 */
export const PRIOR_HUNTERS = 30;

/** How far a moved statistic's start and end may each be from the hunt's. */
export const DATE_TOLERANCE_DAYS = 7;

export interface HarvestHistoryOptions {
  readonly decay?: number;
  readonly priorHunters?: number;
  readonly toleranceDays?: number;
}

/** Each hunt's history; hunts no earlier season matches are left out. Pure. */
export function buildHarvestHistory(
  hunts: readonly HistoryCandidateHunt[],
  stats: readonly HarvestStatForHistory[],
  options: HarvestHistoryOptions = {},
): HuntHarvestHistory[] {
  const decay = options.decay ?? HISTORY_DECAY;
  const priorHunters = options.priorHunters ?? PRIOR_HUNTERS;
  const tolerance = options.toleranceDays ?? DATE_TOLERANCE_DAYS;
  const typicalSuccess = typicalSuccessOf(stats);

  // Statistics by place key, so each hunt only looks at its own places.
  const byPlace = new Map<string, HarvestStatForHistory[]>();
  const add = (key: string, stat: HarvestStatForHistory): void => {
    const list = byPlace.get(key) ?? [];
    list.push(stat);
    byPlace.set(key, list);
  };
  for (const stat of stats) {
    if (stat.hunterNumber <= 0) continue;
    if (stat.publicLandId !== null) add(landKey(stat.publicLandId), stat);
    add(nameKey(stat.locationName ?? stat.sourceWma), stat);
  }

  const result: HuntHarvestHistory[] = [];
  for (const hunt of hunts) {
    const atPlace = new Map<number, HarvestStatForHistory>();
    const keys = [nameKey(hunt.locationName)];
    if (hunt.publicLandId !== null) keys.push(landKey(hunt.publicLandId));
    for (const key of keys) {
      for (const stat of byPlace.get(key) ?? []) {
        if (stat.animal === hunt.animal && stat.seasonStartYear < hunt.seasonStartYear && placeMatches(stat, hunt)) {
          atPlace.set(stat.id, stat);
        }
      }
    }
    if (atPlace.size === 0) continue;

    const bySeason = new Map<number, HarvestStatForHistory[]>();
    for (const stat of atPlace.values()) {
      const list = bySeason.get(stat.seasonStartYear) ?? [];
      list.push(stat);
      bySeason.set(stat.seasonStartYear, list);
    }
    const matched: HarvestStatForHistory[] = [];
    for (const [season, seasonStats] of bySeason) {
      const stat = matchSeason(hunt, hunt.seasonStartYear - season, seasonStats, tolerance);
      if (stat) matched.push(stat);
    }
    if (matched.length === 0) continue;
    matched.sort((a, b) => b.seasonStartYear - a.seasonStartYear);

    const [last] = matched as [HarvestStatForHistory, ...HarvestStatForHistory[]];
    // The typical rate for the weapon the statistics describe (a "Shotgun Only" hunt uses "Firearms").
    const prior = typicalSuccess(hunt.animal, last.weaponType, hunt.seasonStartYear);
    let weightedHarvest = prior === null ? 0 : priorHunters * prior;
    let weightedHunters = prior === null ? 0 : priorHunters;
    for (const stat of matched) {
      const weight = decay ** (hunt.seasonStartYear - 1 - stat.seasonStartYear);
      weightedHarvest += weight * stat.harvestedTotal;
      weightedHunters += weight * stat.hunterNumber;
    }
    result.push({
      huntId: hunt.id,
      lastSeason: last.seasonStartYear,
      lastStatId: last.id,
      lastHunters: last.hunterNumber,
      lastHarvest: last.harvestedTotal,
      lastSuccess: last.harvestedTotal / last.hunterNumber,
      avgSuccess: weightedHunters > 0 ? weightedHarvest / weightedHunters : null,
      avgSeasons: matched.length,
      avgFirstSeason: matched.at(-1)?.seasonStartYear ?? null,
      typicalSuccess: prior,
    });
  }
  return result;
}

/**
 * p₀: the pooled success (harvest ÷ hunters) of every statistic for an animal and weapon in seasons
 * before `season`; null when there is none.
 */
function typicalSuccessOf(
  stats: readonly HarvestStatForHistory[],
): (animal: string, weapon: string, season: number) => number | null {
  const totals = new Map<string, { season: number; hunters: number; harvest: number }[]>();
  for (const stat of stats) {
    if (stat.hunterNumber <= 0) continue;
    const key = `${stat.animal}|${stat.weaponType}`;
    const list = totals.get(key) ?? [];
    list.push({ season: stat.seasonStartYear, hunters: stat.hunterNumber, harvest: stat.harvestedTotal });
    totals.set(key, list);
  }
  const memo = new Map<string, number | null>();
  return (animal, weapon, season) => {
    const key = `${animal}|${weapon}`;
    const memoKey = `${key}|${String(season)}`;
    if (!memo.has(memoKey)) {
      let hunters = 0;
      let harvest = 0;
      for (const t of totals.get(key) ?? []) {
        if (t.season >= season) continue;
        hunters += t.hunters;
        harvest += t.harvest;
      }
      memo.set(memoKey, hunters > 0 ? harvest / hunters : null);
    }
    return memo.get(memoKey) ?? null;
  };
}

/**
 * Each hunt's history, with buck history for `buckAnimals` (Deer): `buildHarvestHistory` run a second
 * time over those animals' statistics that give a buck count, counting bucks as the harvest. Seasons
 * without a buck count are skipped; does never count. Pure.
 */
export function buildHistoryWithBucks(
  hunts: readonly HistoryCandidateHunt[],
  stats: readonly HarvestStatForHistory[],
  buckAnimals: readonly string[],
  options: HarvestHistoryOptions = {},
): HuntHarvestHistory[] {
  const rows = buildHarvestHistory(hunts, stats, options);
  const buckStats = stats.flatMap((s) =>
    s.harvestedMale !== null && buckAnimals.includes(s.animal) ? [{ ...s, harvestedTotal: s.harvestedMale }] : [],
  );
  const buckHunts = hunts.filter((h) => buckAnimals.includes(h.animal));
  const bucks = new Map(buildHarvestHistory(buckHunts, buckStats, options).map((b) => [b.huntId, b]));
  return rows.map((row) => {
    const b = bucks.get(row.huntId);
    return {
      ...row,
      buck: b
        ? {
            lastSeason: b.lastSeason,
            lastHunters: b.lastHunters,
            lastHarvest: b.lastHarvest,
            avgSuccess: b.avgSuccess,
            avgSeasons: b.avgSeasons,
            typicalSuccess: b.typicalSuccess,
          }
        : null,
    };
  });
}

/** Recomputes every hunt's history (and Deer hunts' buck history) from every stored statistic. */
export async function refreshHarvestHistory(
  stores: Stores,
  buckAnimals: readonly string[] = BUCK_ANIMALS,
): Promise<{ readonly hunts: number; readonly withHistory: number; readonly withBuckHistory: number }> {
  const [hunts, stats] = await Promise.all([
    stores.harvestStats.historyCandidates(),
    stores.harvestStats.allStatsForMatch(),
  ]);
  const rows = buildHistoryWithBucks(hunts, stats, buckAnimals);
  await stores.harvestStats.replaceHistory(rows, new Date().toISOString());
  return {
    hunts: hunts.length,
    withHistory: rows.length,
    withBuckHistory: rows.filter((r) => r.buck).length,
  };
}

/** Animals whose statistics count bucks, for callers without the profile (Georgia's `trophy.animals`). */
export const BUCK_ANIMALS: readonly string[] = ['Deer'];

/** The one statistic of an earlier season (`yearsBack` before the hunt's) that describes the hunt. */
function matchSeason(
  hunt: HistoryCandidateHunt,
  yearsBack: number,
  stats: readonly HarvestStatForHistory[],
  tolerance: number,
): HarvestStatForHistory | null {
  const eligible = stats.filter((s) => sameParticipants(s.tags, hunt.tags));
  const sameWeapon = eligible.filter((s) => s.weaponType === hunt.weaponType);
  const candidates =
    sameWeapon.length > 0 ? sameWeapon : eligible.filter((s) => isFallbackWeapon(s.weaponType, hunt.weaponType));
  if (candidates.length === 0) return null;

  if (hunt.startDate !== null && hunt.endDate !== null) {
    const huntStart = dayNumber(hunt.startDate);
    const huntEnd = dayNumber(hunt.endDate);
    const near: { stat: HarvestStatForHistory; days: number }[] = [];
    for (const stat of candidates) {
      if (stat.startDate === null || stat.endDate === null) continue;
      const startDays = Math.abs(dayNumber(shiftYears(stat.startDate, yearsBack)) - huntStart);
      const endDays = Math.abs(dayNumber(shiftYears(stat.endDate, yearsBack)) - huntEnd);
      if (startDays <= tolerance && endDays <= tolerance) near.push({ stat, days: startDays + endDays });
    }
    if (near.length > 0) {
      const closest = Math.min(...near.map((n) => n.days));
      return best(
        hunt,
        near.filter((n) => n.days === closest).map((n) => n.stat),
      );
    }
  }
  return best(
    hunt,
    candidates.filter((s) => s.startDate === null || s.endDate === null),
  );
}

/** The statistic whose tags, then area name, agree best with the hunt; then the lowest id. */
function best(hunt: HistoryCandidateHunt, stats: readonly HarvestStatForHistory[]): HarvestStatForHistory | null {
  const huntName = looseKey(hunt.locationName);
  const score = (s: HarvestStatForHistory): [number, number] => [
    tagAgreement(s.animal, s.tags, hunt.tags),
    looseKey(s.locationName ?? s.sourceWma) === huntName ? 1 : 0,
  ];
  let chosen: HarvestStatForHistory | null = null;
  let chosenScore: [number, number] = [-1, -1];
  for (const stat of [...stats].sort((a, b) => a.id - b.id)) {
    const [tags, name] = score(stat);
    if (tags > chosenScore[0] || (tags === chosenScore[0] && name > chosenScore[1])) {
      chosen = stat;
      chosenScore = [tags, name];
    }
  }
  return chosen;
}

function placeMatches(stat: HarvestStatForHistory, hunt: HistoryCandidateHunt): boolean {
  if (stat.publicLandId !== null && stat.publicLandId === hunt.publicLandId) return true;
  return looseKey(stat.locationName ?? stat.sourceWma) === looseKey(hunt.locationName);
}

/** The same month and day `years` later (29 February becomes the 28th outside leap years). */
export function shiftYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const year = y + years;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(year)}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Place names repeat across thousands of comparisons, and there are only a few hundred of them. */
const looseKeys = new Map<string, string>();
function looseKey(name: string): string {
  let key = looseKeys.get(name);
  if (key === undefined) {
    key = computeLooseKey(name);
    looseKeys.set(name, key);
  }
  return key;
}

function landKey(id: number): string {
  return `land:${String(id)}`;
}

function nameKey(name: string): string {
  return `name:${looseKey(name)}`;
}

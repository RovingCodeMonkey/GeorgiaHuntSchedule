/**
 * SQLite ORDER BY expressions and ranking scores shared by hunt search, cluster search, and HuntFacts.
 */
import { asc, desc, eq, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { bearSortValue, turkeySortValue } from '../../../domain/county-harvest.js';
import { ValidationError } from '../../../domain/errors.js';
import {
  bearQuality,
  CLOSENESS_SCALE,
  LIFT_RANGE,
  markBoost,
  SMALL_HUNT_HUNTERS,
  SMALL_HUNT_SCALE,
  turkeyQuality,
} from '../../../domain/recommend.js';
import type { HuntFilter, HuntPage, HuntSort, HuntSortKey, TrophySortData } from '../../../domain/stores.js';
import { bearAreasIn, turkeyAreasIn } from './area-harvest-store.js';
import type { Queryable } from './hunt-query-where.js';
import { landFreshnessIn } from './land-change-store.js';
import {
  animals,
  counties,
  countyRut,
  huntCounties,
  huntHarvestHistory,
  huntMarks,
  hunts,
  huntSpecifications,
  publicLandCounties,
  rutSources,
  specifications,
  weaponTypes,
} from './schema.js';

const countiesText = sql`(SELECT group_concat(${counties.name}, ', ') FROM ${huntCounties}
  INNER JOIN ${counties} ON ${counties.id} = ${huntCounties.countyId}
  WHERE ${huntCounties.huntId} = ${hunts.id})`;

const nullsLastOn = (value: SQL | AnyColumn): { value: SQL; nullsLast: SQL } => ({
  value: sql`${value}`,
  nullsLast: sql`(${value} IS NULL)`,
});

/**
 * A Deer hunt's earliest peak rut week among its land's counties, in the rut map in use (null for
 * other animals, hunts without a land, or lands without rut data). Weeks before July belong to the
 * next calendar year of the hunt year, so they sort after December ('1' prefix).
 */
const rutPeakSort = sql`(SELECT MIN(CASE WHEN ${countyRut.peakStart} < '07' THEN '1' ELSE '0' END || ${countyRut.peakStart})
  FROM ${publicLandCounties}
  INNER JOIN ${countyRut} ON ${countyRut.countyId} = ${publicLandCounties.countyId}
  WHERE ${publicLandCounties.publicLandId} = ${hunts.publicLandId}
    AND lower(${animals.name}) = 'deer'
    AND ${countyRut.sourceId} = (SELECT ${rutSources.id} FROM ${rutSources}
      ORDER BY ${rutSources.importedAt} DESC, ${rutSources.id} DESC LIMIT 1))`;

const includesAnimal = (animalsFilter: readonly string[] | undefined, target: string): boolean =>
  !animalsFilter || animalsFilter.length === 0 || animalsFilter.some((a) => a.trim().toLowerCase() === target);

/**
 * A Bear or Turkey hunt's land by harvest around it (`bearSortValue`, `turkeySortValue`: the highest
 * county level, then bears or gobblers taken on the land itself); null for other animals and lands
 * without figures. Levels need county areas and averages, so every land's value is computed in TS
 * and bound as one JSON object per animal.
 */
function nearbyHarvestSort(db: Queryable, animalsFilter?: readonly string[]): SQL {
  const bear: Record<string, number> = {};
  if (includesAnimal(animalsFilter, 'bear')) {
    for (const [landId, area] of bearAreasIn(db)) bear[String(landId)] = bearSortValue(area);
  }
  const turkey: Record<string, number> = {};
  if (includesAnimal(animalsFilter, 'turkey')) {
    for (const [landId, area] of turkeyAreasIn(db)) turkey[String(landId)] = turkeySortValue(area);
  }
  if (Object.keys(bear).length === 0 && Object.keys(turkey).length === 0) return sql`NULL`;
  const land = sql`CAST(${hunts.publicLandId} AS TEXT)`;
  return sql`(CASE lower(${animals.name})
    WHEN 'bear' THEN ${jsonLookup(bear, land)}
    WHEN 'turkey' THEN ${jsonLookup(turkey, land)} END)`;
}

/** What some sort keys need besides the row: the search point's distances, viewer, and filtered animals. */
export interface SortContext {
  readonly distance: SQL | null;
  readonly viewerId: string | null;
  readonly animals?: readonly string[];
  /** Antler scores and factors per land, for the trophy sorts; absent: they order nothing. */
  readonly trophy?: TrophySortData | undefined;
}

export const sortContext = (distance: SQL | null, filter: HuntFilter, page: HuntPage): SortContext => ({
  distance,
  viewerId: page.viewerId ?? null,
  animals: filter.animals,
  trophy: page.trophy,
});

/** A JSON object read as a lookup via `json_extract` (NULL when empty). */
const jsonLookup = (object: Readonly<Record<string, number>>, key: SQL): SQL =>
  Object.keys(object).length === 0 ? sql`NULL` : sql`json_extract(${JSON.stringify(object)}, '$."' || ${key} || '"')`;

/**
 * The Recommended score (`domain/recommend.ts`): quality × closeness × boost × freshness, with the same
 * constants as the pure functions.
 * - Quality: Deer from its history (average ÷ typical, clamped; 1 without); Bear and Turkey from the
 *   harvest around their land (computed in TS per land, bound as one JSON object each); others 1.
 * - Closeness: 1 / (1 + miles / scale), the small-hunt scale for Deer hunts under 35 hunters last
 *   season; 1 without a search point. Unmeasured rows are put last by the caller.
 * - Boost: the viewer's mark on the hunt, else 1.25 when they marked another hunt at its land
 *   Interested or Going; none for an Ignored hunt.
 * - Freshness: the land's New or Expanded flag (`domain/land-changes.ts`), computed in TS per land and
 *   hunt year and bound as one JSON object; 1 without one.
 */
function recommendedScore(db: Queryable, { distance, viewerId, animals: animalsFilter }: SortContext): SQL {
  return sql`(${recommendedQuality(db, animalsFilter)} * ${personalFactors(db, distance, viewerId)})`;
}

/** The Recommended score's quality: what it is before closeness, marks and freshness. */
export function recommendedQuality(db: Queryable, animalsFilter?: readonly string[]): SQL {
  const animal = sql`lower(${animals.name})`;
  const land = sql`CAST(${hunts.publicLandId} AS TEXT)`;
  const deer = sql`COALESCE(CASE WHEN ${huntHarvestHistory.typicalSuccess} > 0 THEN
    max(${LIFT_RANGE.min}, min(${LIFT_RANGE.max}, ${huntHarvestHistory.avgSuccess} * 1.0 / ${huntHarvestHistory.typicalSuccess})) END, 1)`;
  const bear: Record<string, number> = {};
  if (includesAnimal(animalsFilter, 'bear')) {
    for (const [landId, area] of bearAreasIn(db)) bear[String(landId)] = bearQuality(area);
  }
  const turkey: Record<string, number> = {};
  if (includesAnimal(animalsFilter, 'turkey')) {
    for (const [landId, area] of turkeyAreasIn(db)) turkey[String(landId)] = turkeyQuality(area);
  }
  return sql`(CASE ${animal}
    WHEN 'deer' THEN ${deer}
    WHEN 'bear' THEN COALESCE(${jsonLookup(bear, land)}, 1)
    WHEN 'turkey' THEN COALESCE(${jsonLookup(turkey, land)}, 1)
    ELSE 1 END)`;
}

/** Whether a hunt gets the steeper distance curve (`isSmallHunt`). */
export const smallHunt = sql`(lower(${animals.name}) = 'deer' AND ${huntHarvestHistory.lastHunters} < ${SMALL_HUNT_HUNTERS})`;

/** New and expanded land (`freshness`): 1.30 / 1.20 the year it applies to, half the bump the next; else 1. */
export function landFreshness(db: Queryable): SQL {
  const fresh = landFreshnessIn(db);
  const landYear = sql`CAST(${hunts.publicLandId} AS TEXT) || ':' || CAST(${hunts.seasonStartYear} AS TEXT)`;
  return Object.keys(fresh).length > 0 ? sql`COALESCE(${jsonLookup(fresh, landYear)}, 1)` : sql`1`;
}

/**
 * What the Recommended and trophy sorts share, as one product: closeness (the steeper curve for Deer
 * hunts under 35 hunters last season), the viewer's mark boost and the land's freshness.
 */
function personalFactors(db: Queryable, distance: SQL | null, viewerId: string | null): SQL {
  const closeness = distance
    ? sql`(1.0 / (1 + ${distance} / (CASE WHEN ${smallHunt} THEN ${SMALL_HUNT_SCALE} ELSE ${CLOSENESS_SCALE} END)))`
    : sql`1`;

  let boost = sql`1`;
  if (viewerId !== null) {
    const own: Record<string, number> = {};
    const lands = new Set<number>();
    for (const m of db
      .select({ huntId: huntMarks.huntId, status: huntMarks.status, landId: hunts.publicLandId })
      .from(huntMarks)
      .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
      .where(eq(huntMarks.userId, viewerId))
      .all()) {
      // An Ignored hunt's entry (1) also keeps it from the land boost; it marks no land either.
      own[String(m.huntId)] = markBoost(m.status, false);
      if (m.landId !== null && m.status !== 'ignored') lands.add(m.landId);
    }
    const landBoost = markBoost(null, true);
    const landExpr =
      lands.size > 0
        ? sql`CASE WHEN ${hunts.publicLandId} IN (SELECT value FROM json_each(${JSON.stringify([...lands])}))
            THEN ${landBoost} ELSE 1 END`
        : sql`1`;
    boost =
      Object.keys(own).length > 0
        ? sql`COALESCE(${jsonLookup(own, sql`CAST(${hunts.id} AS TEXT)`)}, ${landExpr})`
        : landExpr;
  }
  return sql`${closeness} * ${boost} * ${landFreshness(db)}`;
}

/** A hunt tagged Antlerless Only: no buck to take, so the trophy sorts put it last. */
const antlerlessOnly = sql`EXISTS (SELECT 1 FROM ${huntSpecifications}
  INNER JOIN ${specifications} ON ${specifications.id} = ${huntSpecifications.specificationId}
  WHERE ${huntSpecifications.huntId} = ${hunts.id} AND ${specifications.name} = ${'Antlerless Only'})`;

/** A lower-case animal name among those the trophy sorts rate. */
const isTrophyAnimal = (trophy: TrophySortData): SQL =>
  sql`lower(${animals.name}) IN (SELECT lower(value) FROM json_each(${JSON.stringify(trophy.animals)}))`;

/** A per-land figure of a trophy animal's hunt; NULL for other hunts. */
function landScoreSort(trophy: TrophySortData): SQL {
  const scores = Object.fromEntries([...trophy.scores].map(([id, v]) => [String(id), v]));
  return sql`(CASE WHEN ${isTrophyAnimal(trophy)} THEN ${jsonLookup(scores, sql`CAST(${hunts.publicLandId} AS TEXT)`)} END)`;
}

/**
 * `trophyScore` (domain/recommend.ts) as SQL: the land's antler factor (bound as one JSON object, the
 * missing factor without one, 0 for an Antlerless Only hunt), times the buck success over the typical
 * buck rate for `trophy_success`, times `personalFactors`. NULL for animals the sorts don't rate.
 */
function trophySort(db: Queryable, withSuccess: boolean, { distance, viewerId, trophy }: SortContext): SQL {
  return sql`(${trophyQuality(trophy, withSuccess)} * ${personalFactors(db, distance, viewerId)})`;
}

/** The trophy score before closeness, marks and freshness; NULL for animals the sorts don't rate. */
export function trophyQuality(trophy: TrophySortData | undefined, withSuccess: boolean): SQL {
  if (!trophy) return sql`NULL`;
  const factors = Object.fromEntries([...trophy.factors].map(([id, v]) => [String(id), v]));
  const factor = sql`(CASE WHEN ${antlerlessOnly} THEN 0 ELSE COALESCE(${jsonLookup(factors, sql`CAST(${hunts.publicLandId} AS TEXT)`)}, ${trophy.missingFactor}) END)`;
  const bucks = withSuccess
    ? sql`COALESCE(CASE WHEN ${huntHarvestHistory.buckTypicalSuccess} > 0 THEN
        max(${LIFT_RANGE.min}, min(${LIFT_RANGE.max}, ${huntHarvestHistory.buckAvgSuccess} * 1.0 / ${huntHarvestHistory.buckTypicalSuccess})) END, 1)`
    : sql`1`;
  return sql`(CASE WHEN ${isTrophyAnimal(trophy)} THEN ${factor} * ${bucks} END)`;
}

/** Sort key → the expression(s) it orders by. Text sorts are case-insensitive. */
export function sortExpressions(
  db: Queryable,
  key: HuntSortKey,
  context: SortContext,
): { value: SQL; nullsLast?: SQL } {
  const { distance } = context;
  switch (key) {
    case 'distance':
      if (!distance) throw new ValidationError('Sorting by distance needs lat and lon');
      return { value: distance, nullsLast: sql`(${distance} IS NULL)` };
    case 'start_date':
      return { value: sql`${hunts.startDate}`, nullsLast: sql`(${hunts.startDate} IS NULL)` };
    case 'end_date':
      return { value: sql`${hunts.endDate}`, nullsLast: sql`(${hunts.endDate} IS NULL)` };
    case 'season':
      return { value: sql`${hunts.seasonStartYear}` };
    case 'location_type':
      return { value: sql`lower(${hunts.locationType})` };
    case 'location_name':
      return { value: sql`lower(${hunts.locationName})` };
    case 'animal':
      return { value: sql`lower(${animals.name})` };
    case 'weapon':
      return { value: sql`lower(${weaponTypes.name})` };
    case 'specifications':
      return { value: sql`lower(${hunts.specificationsText})` };
    case 'counties':
      return { value: sql`lower(${countiesText})` };
    case 'last_hunters':
      return nullsLastOn(huntHarvestHistory.lastHunters);
    case 'last_harvest':
      return nullsLastOn(huntHarvestHistory.lastHarvest);
    case 'last_success':
      return nullsLastOn(huntHarvestHistory.lastSuccess);
    case 'avg_success':
      return nullsLastOn(huntHarvestHistory.avgSuccess);
    case 'rut':
      return nullsLastOn(rutPeakSort);
    case 'nearby_harvest':
      return nullsLastOn(nearbyHarvestSort(db, context.animals));
    case 'recommended':
      // With a search point, hunts at no measured land go last (as for `distance`).
      return { value: recommendedScore(db, context), ...(distance ? { nullsLast: sql`(${distance} IS NULL)` } : {}) };
    case 'antlers':
      return nullsLastOn(context.trophy ? landScoreSort(context.trophy) : sql`NULL`);
    case 'trophy':
    case 'trophy_success': {
      const value = trophySort(db, key === 'trophy_success', context);
      return { value, nullsLast: distance ? sql`(${value} IS NULL OR ${distance} IS NULL)` : sql`(${value} IS NULL)` };
    }
  }
}

/** Requested keys in order (undated rows last for date keys), then id for stable paging. */
export function orderBy(db: Queryable, sort: readonly HuntSort[], context: SortContext): SQL[] {
  const out: SQL[] = [];
  for (const { key, descending } of sort) {
    const { value, nullsLast } = sortExpressions(db, key, context);
    if (nullsLast) out.push(asc(nullsLast));
    out.push(descending ? desc(value) : asc(value));
  }
  out.push(asc(hunts.id));
  return out;
}

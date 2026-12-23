/**
 * Hunt search over the SQLite schema. Only the Drizzle query builder and plain SQL
 * fragments are used (lower(), CASE, IN, GROUP BY … HAVING, correlated subquery), so
 * the same logic ports to Postgres; the one dialect-specific function is `group_concat`
 * (Postgres: `string_agg`) in the counties sort key.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  min,
  ne,
  not,
  notInArray,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import type { StoredHarvestHistory } from '../../../domain/harvest.js';
import { bearSortValue, turkeySortValue } from '../../../domain/county-harvest.js';
import { LocationTypeSchema } from '../../../domain/hunt.js';
import { LAND_CHANGE_YEARS } from '../../../domain/land-changes.js';
import { HUNT_MARKS, type HuntMark } from '../../../domain/marks.js';
import { rutStages, type RutStageKey } from '../../../domain/rut.js';
import { SPECIALTY_TAGS, STATEWIDE_LOCATION_TYPES, type SearchScope } from '../../../domain/vocabulary.js';
import { calendarSpans, type CalendarHuntGroup } from '../../../domain/calendar.js';
import {
  calendarDays,
  calendarMonths,
  rangeCounts,
  type CalendarMonth,
  type DatedHuntGroup,
  type RangeCount,
} from '../../../domain/calendar-month.js';
import {
  bearQuality,
  CLOSENESS_SCALE,
  LIFT_RANGE,
  markBoost,
  SMALL_HUNT_HUNTERS,
  SMALL_HUNT_SCALE,
  turkeyQuality,
} from '../../../domain/recommend.js';
import {
  HUNT_ORIGINS,
  type CalendarDays,
  type CalendarSpans,
  type CalendarWindow,
  type CountyList,
  type HuntClusterResult,
  type HuntFacts,
  type HuntFilter,
  type HuntPage,
  type HuntSearchResult,
  type HuntSort,
  type HuntSortKey,
  type LandHuntSummary,
  type LocationNameCount,
  type LocationSummary,
  type SeasonStats,
  type StoredFilterOptions,
  type StoredHunt,
  type HuntOrigin,
  type TrophySortData,
} from '../../../domain/stores.js';
import { ValidationError } from '../../../domain/errors.js';
import { defaultSort, foldClusters } from '../../../domain/hunt-order.js';
import { DEFAULT_PAGE_SIZE } from '../../../domain/hunt-search.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, type SqliteTx } from './lookups.js';
import { activeRutSourceId } from './rut-store.js';
import { bearAreasIn, turkeyAreasIn } from './area-harvest-store.js';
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
  publicLandChanges,
  publicLandCounties,
  publicLands,
  rutSources,
  specifications,
  weaponTypes,
} from './schema.js';

const SPEC_SEPARATOR = '; ';

/** The database or a transaction on it. */
type Queryable = SqliteDb | SqliteTx;

/** A radius search that found no lands matches nothing. */
const noLandsInRadius = (filter: HuntFilter): boolean =>
  filter.restrictToLands === true && filter.landDistances?.size === 0;

/** The columns of a `HuntRow` but its distance. */
const HUNT_COLUMNS = {
  id: hunts.id,
  importId: hunts.importId,
  seasonStartYear: hunts.seasonStartYear,
  publicLandId: hunts.publicLandId,
  locationType: hunts.locationType,
  locationName: hunts.locationName,
  animal: animals.name,
  weaponType: weaponTypes.name,
  startDate: hunts.startDate,
  endDate: hunts.endDate,
  specificationsText: hunts.specificationsText,
  bagLimitNotes: hunts.bagLimitNotes,
  sourcePage: hunts.sourcePage,
  sourceText: hunts.sourceText,
  origin: hunts.origin,
  version: hunts.version,
  editedAt: hunts.editedAt,
  editedBy: hunts.editedBy,
  revertible: sql<number>`(${hunts.importedJson} IS NOT NULL)`,
  hasPendingImport: sql<number>`(${hunts.pendingImportJson} IS NOT NULL)`,
};

/** The distance column: the distance search's expression, else NULL. */
const distanceColumn = (distance: SQL | null): SQL<number | null> => (distance ?? sql`NULL`) as SQL<number | null>;

/** How many hunts match (the search's own total; each hunt row has one animal, so no DISTINCT). */
function countWhere(db: SqliteDb, where: SQL | undefined): number {
  return (
    db
      .select({ n: count() })
      .from(hunts)
      .innerJoin(animals, eq(animals.id, hunts.animalId))
      .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
      .where(where)
      .get()?.n ?? 0
  );
}

/** How many hunts match the filter: `searchHunts`'s `total`, without loading a page. */
export function countHunts(db: SqliteDb, filter: HuntFilter): number {
  if (noLandsInRadius(filter)) return 0;
  return countWhere(db, and(...conditions(db, filter)));
}

export function searchHunts(db: SqliteDb, filter: HuntFilter, page: HuntPage): HuntSearchResult {
  if (noLandsInRadius(filter)) return { total: 0, hunts: [] };
  const where = and(...conditions(db, filter));
  const distance = filter.landDistances ? distanceExpression(filter.landDistances) : null;

  const total = countWhere(db, where);

  const sort = page.sort && page.sort.length > 0 ? page.sort : defaultSort(distance !== null);
  const rows = db
    .select({ ...HUNT_COLUMNS, distance: distanceColumn(distance) })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(huntHarvestHistory, eq(huntHarvestHistory.huntId, hunts.id))
    .where(where)
    .orderBy(...orderBy(db, sort, sortContext(distance, filter, page)))
    .limit(page.limit ?? DEFAULT_PAGE_SIZE)
    .offset(page.offset ?? 0)
    .all();

  return { total, hunts: toStoredHunts(db, rows) };
}

/** A hunt's canonical tag names, '|'-separated (unordered), or NULL without any. */
const tagList = sql<string | null>`(SELECT group_concat(${specifications.name}, '|') FROM ${huntSpecifications}
  INNER JOIN ${specifications} ON ${specifications.id} = ${huntSpecifications.specificationId}
  WHERE ${huntSpecifications.huntId} = ${hunts.id})`;

/** `HuntClusterFields`. */
const CLUSTER_COLUMNS = {
  id: hunts.id,
  animal: animals.name,
  locationType: hunts.locationType,
  locationName: hunts.locationName,
  startDate: hunts.startDate,
  endDate: hunts.endDate,
  weaponType: weaponTypes.name,
  tags: tagList,
};

/**
 * The search clustered by its picked animal groups: every match is read once in the search's order
 * (only the fields of the cluster key), folded into clusters in TS (`foldClusters`), and only the page's
 * clusters' hunts are loaded in full.
 */
export function searchClusters(db: SqliteDb, filter: HuntFilter, page: HuntPage): HuntClusterResult {
  if (noLandsInRadius(filter)) return { total: 0, huntTotal: 0, clusters: [], hunts: [] };
  const where = and(...conditions(db, filter));
  const distance = filter.landDistances ? distanceExpression(filter.landDistances) : null;
  const sort = page.sort && page.sort.length > 0 ? page.sort : defaultSort(distance !== null);
  const rows = db
    .select(CLUSTER_COLUMNS)
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(huntHarvestHistory, eq(huntHarvestHistory.huntId, hunts.id))
    .where(where)
    .orderBy(...orderBy(db, sort, sortContext(distance, filter, page)))
    .all();

  const clusters = foldClusters(rows, filter.clusterGroups ?? []);
  const offset = page.offset ?? 0;
  const shown = clusters.slice(offset, offset + (page.limit ?? DEFAULT_PAGE_SIZE));
  const ids = shown.flatMap((c) => c.huntIds);
  const loaded = new Map(huntRows(db, ids, distance).map((row) => [row.id, row]));
  const ordered = ids.flatMap((id) => {
    const row = loaded.get(id);
    return row ? [row] : [];
  });
  return { total: clusters.length, huntTotal: rows.length, clusters: shown, hunts: toStoredHunts(db, ordered) };
}

/** These hunts' rows, in no set order. */
function huntRows(db: SqliteDb, ids: readonly number[], distance: SQL | null): HuntRow[] {
  return [...chunks(ids, IN_CHUNK)].flatMap((part) =>
    db
      .select({ ...HUNT_COLUMNS, distance: distanceColumn(distance) })
      .from(hunts)
      .innerJoin(animals, eq(animals.id, hunts.animalId))
      .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
      .where(inArray(hunts.id, part))
      .all(),
  );
}

/** Hunts by id (no distance), in no set order. */
export function getHunts(db: SqliteDb, ids: readonly number[]): StoredHunt[] {
  return toStoredHunts(db, huntRows(db, ids, null));
}

/** The ids of the matching hunts, in id order. */
export function huntIds(db: SqliteDb, filter: HuntFilter): number[] {
  if (noLandsInRadius(filter)) return [];
  return db
    .select({ id: hunts.id })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...conditions(db, filter)))
    .orderBy(asc(hunts.id))
    .all()
    .map((r) => r.id);
}

/**
 * The facts of a hunt year's hunts (`HuntFacts`), in id order. The values come from the same expressions the search sorts by, so the
 * two can only differ in how they are combined (`domain/hunt-order.ts`).
 */
export function huntFacts(db: SqliteDb, seasonStartYear: number, trophy?: TrophySortData): HuntFacts[] {
  const context: SortContext = { distance: null, viewerId: null, trophy };
  const value = <T extends string | number | null>(key: HuntSortKey): SQL<T> =>
    sortExpressions(db, key, context).value as SQL<T>;
  return db
    .select({
      ...CLUSTER_COLUMNS,
      publicLandId: hunts.publicLandId,
      archeryOnly: archeryOnlyArea,
      season: hunts.seasonStartYear,
      lowerType: value<string>('location_type'),
      lowerName: value<string>('location_name'),
      lowerAnimal: value<string>('animal'),
      lowerWeapon: value<string>('weapon'),
      lowerSpecifications: value<string>('specifications'),
      lowerCounties: value<string | null>('counties'),
      lastHunters: huntHarvestHistory.lastHunters,
      lastHarvest: huntHarvestHistory.lastHarvest,
      lastSuccess: huntHarvestHistory.lastSuccess,
      avgSuccess: huntHarvestHistory.avgSuccess,
      rut: value<string | null>('rut'),
      nearbyHarvest: value<number | null>('nearby_harvest'),
      antlers: value<number | null>('antlers'),
      quality: recommendedQuality(db) as SQL<number>,
      trophyQuality: trophyQuality(trophy, false) as SQL<number | null>,
      trophySuccessQuality: trophyQuality(trophy, true) as SQL<number | null>,
      small: sql<number | null>`${smallHunt}`,
      freshness: landFreshness(db) as SQL<number>,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(huntHarvestHistory, eq(huntHarvestHistory.huntId, hunts.id))
    .where(eq(hunts.seasonStartYear, seasonStartYear))
    .orderBy(asc(hunts.id))
    .all()
    .map((r) => ({
      id: r.id,
      animal: r.animal,
      locationType: r.locationType,
      locationName: r.locationName,
      startDate: r.startDate,
      endDate: r.endDate,
      weaponType: r.weaponType,
      tags: r.tags,
      publicLandId: r.publicLandId,
      archeryOnly: r.archeryOnly === 1,
      values: {
        start_date: r.startDate,
        end_date: r.endDate,
        season: r.season,
        location_type: r.lowerType,
        location_name: r.lowerName,
        animal: r.lowerAnimal,
        weapon: r.lowerWeapon,
        specifications: r.lowerSpecifications,
        counties: r.lowerCounties,
        last_hunters: r.lastHunters,
        last_harvest: r.lastHarvest,
        last_success: r.lastSuccess,
        avg_success: r.avgSuccess,
        rut: r.rut,
        nearby_harvest: r.nearbyHarvest,
        antlers: r.antlers,
      },
      scores: { recommended: r.quality, trophy: r.trophyQuality, trophy_success: r.trophySuccessQuality },
      small: r.small === 1,
      freshness: r.freshness,
    }));
}

/** One hunt by id (no distance), or null. */
export function getHunt(db: Queryable, id: number): StoredHunt | null {
  const row = db
    .select({ ...HUNT_COLUMNS, distance: distanceColumn(null) })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(eq(hunts.id, id))
    .get();
  return row ? (toStoredHunts(db, [row])[0] ?? null) : null;
}

interface HuntRow {
  id: number;
  importId: number;
  seasonStartYear: number;
  publicLandId: number | null;
  locationType: string;
  locationName: string;
  animal: string;
  weaponType: string;
  startDate: string | null;
  endDate: string | null;
  specificationsText: string;
  bagLimitNotes: string;
  sourcePage: number;
  sourceText: string;
  origin: string;
  version: number;
  editedAt: string | null;
  editedBy: string | null;
  revertible: number;
  hasPendingImport: number;
  distance: number | null;
}

/** Rows plus their counties and canonical tags (two queries per page). */
function toStoredHunts(db: Queryable, rows: readonly HuntRow[]): StoredHunt[] {
  const ids = rows.map((r) => r.id);
  const countiesByHunt = namesByHunt(db, ids, 'counties');
  const tagsByHunt = namesByHunt(db, ids, 'specifications');
  const historyByHunt = historyOf(db, ids);
  return rows.map((r) => ({
    id: r.id,
    importId: r.importId,
    seasonStartYear: r.seasonStartYear,
    publicLandId: r.publicLandId,
    location_type: LocationTypeSchema.parse(r.locationType),
    location_name: r.locationName,
    counties: countiesByHunt.get(r.id) ?? [],
    animal: r.animal,
    weapon_type: r.weaponType,
    start_date: r.startDate,
    end_date: r.endDate,
    specifications: r.specificationsText === '' ? [] : r.specificationsText.split(SPEC_SEPARATOR),
    specificationTags: tagsByHunt.get(r.id) ?? [],
    bag_limit_notes: r.bagLimitNotes,
    source_page: r.sourcePage,
    source_text: r.sourceText,
    distanceMiles: r.distance,
    origin: originOf(r.origin),
    version: r.version,
    editedAt: r.editedAt,
    editedBy: r.editedBy,
    revertible: Boolean(r.revertible),
    hasPendingImport: Boolean(r.hasPendingImport),
    harvest: historyByHunt.get(r.id) ?? null,
  }));
}

/** hunt id → its harvest history, for one page of hunts. */
function historyOf(db: Queryable, ids: readonly number[]): Map<number, StoredHarvestHistory> {
  const out = new Map<number, StoredHarvestHistory>();
  for (const part of chunks(ids, IN_CHUNK)) {
    for (const { huntId, computedAt: _computedAt, ...history } of db
      .select()
      .from(huntHarvestHistory)
      .where(inArray(huntHarvestHistory.huntId, part))
      .all()) {
      out.set(huntId, history);
    }
  }
  return out;
}

/** Hunt counts per year and how many of them staff added or edited. */
export function seasonStats(db: SqliteDb): SeasonStats[] {
  return db
    .select({
      seasonStartYear: hunts.seasonStartYear,
      hunts: count(),
      manual: sql<number>`sum(CASE WHEN ${hunts.origin} = 'manual' THEN 1 ELSE 0 END)`,
      pending: sql<number>`sum(CASE WHEN ${hunts.pendingImportJson} IS NOT NULL THEN 1 ELSE 0 END)`,
    })
    .from(hunts)
    .groupBy(hunts.seasonStartYear)
    .orderBy(desc(hunts.seasonStartYear))
    .all()
    .map((r) => ({ seasonStartYear: r.seasonStartYear, hunts: r.hunts, manual: r.manual, pending: r.pending }));
}

/** 1 for a hunt in an archery-only area, else 0. */
const archeryOnlyArea = sql<number>`(instr(${hunts.specificationsText}, 'Archery Only Area') > 0)`;

/**
 * Matching hunts per public land (count + distinct animals) and the count of matching
 * hunts with no public land. Two grouped queries; animals are aggregated in code so the
 * SQL stays portable (no group_concat).
 */
export function locationSummary(db: SqliteDb, filter: HuntFilter): LocationSummary {
  if (noLandsInRadius(filter)) return { lands: [], unmapped: 0 };
  const where = and(...conditions(db, filter));

  const counts = db
    .select({
      landId: hunts.publicLandId,
      n: count(),
      archeryOnly: sql<number>`max(${archeryOnlyArea})`,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(where)
    .groupBy(hunts.publicLandId)
    .all();
  const pairs = db
    .selectDistinct({ landId: hunts.publicLandId, animal: animals.name })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(where, isNotNull(hunts.publicLandId)))
    .orderBy(asc(animals.name))
    .all();

  const animalsByLand = new Map<number, string[]>();
  for (const { landId, animal } of pairs) {
    if (landId !== null) animalsByLand.set(landId, [...(animalsByLand.get(landId) ?? []), animal]);
  }
  let unmapped = 0;
  const lands: LandHuntSummary[] = [];
  for (const { landId, n, archeryOnly } of counts) {
    if (landId === null) unmapped += n;
    else {
      const animals = animalsByLand.get(landId) ?? [];
      lands.push({ publicLandId: landId, huntCount: n, animals, archeryOnly: archeryOnly === 1 });
    }
  }
  return { lands, unmapped };
}

/** Matching hunts per location name (as printed in the booklet), most first, then by name. */
export function countByLocationName(db: SqliteDb, filter: HuntFilter): LocationNameCount[] {
  if (noLandsInRadius(filter)) return [];
  const n = count();
  return db
    .select({ locationName: hunts.locationName, huntCount: n })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...conditions(db, filter)))
    .groupBy(hunts.locationName)
    .orderBy(desc(n), asc(hunts.locationName))
    .all();
}

/**
 * Dated matching hunts open on some day of the window (a hunt without an end date is one day). SQL
 * groups them down to animal, weapon, dates and location name; `calendarSpans` clips and folds them.
 */
export function calendarSpanRows(db: SqliteDb, filter: HuntFilter, window: CalendarWindow): CalendarSpans {
  if (noLandsInRadius(filter)) return { spans: [], undated: 0, nextOpen: null };
  const { dateFrom: _from, dateTo: _to, includeUndated: _undated, ...rest } = filter;
  const where = conditions(db, rest);
  const n = count();
  const rows = db
    .select({
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      locationName: hunts.locationName,
      hunts: n,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(
      and(
        ...where,
        lte(hunts.startDate, window.to),
        gte(sql`coalesce(${hunts.endDate}, ${hunts.startDate})`, window.from),
      ),
    )
    .groupBy(animals.name, weaponTypes.name, hunts.startDate, hunts.endDate, hunts.locationName)
    .all();
  const groups = rows.flatMap((r): CalendarHuntGroup[] =>
    r.startDate === null ? [] : [{ ...r, startDate: r.startDate }],
  );
  const spans = calendarSpans(groups, window, filter.clusterGroups);

  const undated = db
    .select({ n: count() })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...where, isNull(hunts.startDate)))
    .get();
  const next = db
    .select({ day: min(hunts.startDate) })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...where, gt(hunts.startDate, window.to)))
    .get();
  return { spans, undated: undated?.n ?? 0, nextOpen: next?.day ?? null };
}

/**
 * Dated matching hunts grouped by their dates, optionally only those open on some day between `from`
 * and `to` (a hunt without an end date is one day). The filter's own date window is not applied.
 */
function datedGroups(db: SqliteDb, where: (SQL | undefined)[], window?: CalendarWindow): DatedHuntGroup[] {
  const n = count();
  const rows = db
    .select({ startDate: hunts.startDate, endDate: hunts.endDate, hunts: n })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(
      and(
        ...where,
        isNotNull(hunts.startDate),
        window ? lte(hunts.startDate, window.to) : undefined,
        window ? gte(sql`coalesce(${hunts.endDate}, ${hunts.startDate})`, window.from) : undefined,
      ),
    )
    .groupBy(hunts.startDate, hunts.endDate)
    .all();
  return rows.flatMap((r): DatedHuntGroup[] => (r.startDate === null ? [] : [{ ...r, startDate: r.startDate }]));
}

/** The filter's conditions without its own date window (the calendar's replaces it). */
function calendarWhere(db: SqliteDb, filter: HuntFilter): (SQL | undefined)[] {
  const { dateFrom: _from, dateTo: _to, includeUndated: _undated, ...rest } = filter;
  return conditions(db, rest);
}

/** Matching hunts counted per day of the window: the month grid. */
export function calendarDayRows(db: SqliteDb, filter: HuntFilter, window: CalendarWindow): CalendarDays {
  if (noLandsInRadius(filter)) return { days: calendarDays([], window.from, window.to), undated: 0, nextOpen: null };
  const where = calendarWhere(db, filter);
  const days = calendarDays(datedGroups(db, where, window), window.from, window.to);
  const undated = db
    .select({ n: count() })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...where, isNull(hunts.startDate)))
    .get();
  const next = db
    .select({ day: min(hunts.startDate) })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(...where, gt(hunts.startDate, window.to)))
    .get();
  return { days, undated: undated?.n ?? 0, nextOpen: next?.day ?? null };
}

/** Matching hunts counted per month (`YYYY-MM`): the month rail. */
export function calendarMonthRows(db: SqliteDb, filter: HuntFilter, months: readonly string[]): CalendarMonth[] {
  const first = months.reduce<string | null>((a, m) => (a === null || m < a ? m : a), null);
  const last = months.reduce<string | null>((a, m) => (a === null || m > a ? m : a), null);
  if (noLandsInRadius(filter) || first === null || last === null) return calendarMonths([], months);
  // Only hunts open somewhere in the rail's months can count; `calendarMonths` splits them by month.
  const window = { from: `${first}-01`, to: `${last}-31` };
  return calendarMonths(datedGroups(db, calendarWhere(db, filter), window), months);
}

/**
 * Matching hunts counted per range of days, exactly as the List counts them for those dates: dated
 * hunts open on some day of the range (one without an end date doesn't match a date window there, so
 * not here either). One read covers every range, split by `rangeCounts`; only the rut filter, which
 * reads the search's own dates, needs a count per range.
 */
export function calendarRangeRows(
  db: SqliteDb,
  filter: HuntFilter,
  ranges: readonly { readonly from: string; readonly to: string }[],
): RangeCount[] {
  if (ranges.length === 0 || noLandsInRadius(filter)) return rangeCounts([], ranges);
  if (filter.rutStages?.length) {
    return ranges.map(({ from, to }) => ({
      from,
      to,
      hunts: countHunts(db, { ...filter, dateFrom: from, dateTo: to, includeUndated: false }),
    }));
  }
  const window = {
    from: ranges.reduce((a, r) => (r.from < a ? r.from : a), ranges[0]?.from ?? ''),
    to: ranges.reduce((a, r) => (r.to > a ? r.to : a), ranges[0]?.to ?? ''),
  };
  const groups = datedGroups(db, [...calendarWhere(db, filter), isNotNull(hunts.endDate)], window);
  return rangeCounts(groups, ranges);
}

export function countyLists(db: SqliteDb, seasonStartYear: number): CountyList[] {
  const rows = db
    .selectDistinct({ locationName: hunts.locationName, county: counties.name })
    .from(hunts)
    .innerJoin(huntCounties, eq(huntCounties.huntId, hunts.id))
    .innerJoin(counties, eq(counties.id, huntCounties.countyId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), scopeWhere('statewide')))
    .orderBy(asc(hunts.locationName), asc(counties.name))
    .all();
  const lists = new Map<string, string[]>();
  for (const { locationName, county } of rows) {
    const list = lists.get(locationName) ?? [];
    list.push(county);
    lists.set(locationName, list);
  }
  return [...lists].map(([locationName, names]) => ({ locationName, counties: names }));
}

export function filterOptions(
  db: SqliteDb,
  seasonStartYears: readonly number[] = [],
  searchScope?: SearchScope,
): StoredFilterOptions {
  const scope = and(
    seasonStartYears.length > 0 ? inArray(hunts.seasonStartYear, [...seasonStartYears]) : undefined,
    scopeWhere(searchScope),
  );
  const distinctText = (column: typeof hunts.locationType | typeof hunts.locationName): string[] =>
    db
      .selectDistinct({ v: column })
      .from(hunts)
      .where(scope)
      .orderBy(asc(column))
      .all()
      .map((r) => r.v);
  const animalNames = db
    .selectDistinct({ v: animals.name })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .where(scope)
    .orderBy(asc(animals.name))
    .all()
    .map((r) => r.v);
  const weaponNames = db
    .selectDistinct({ v: weaponTypes.name })
    .from(hunts)
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(scope)
    .orderBy(asc(weaponTypes.name))
    .all()
    .map((r) => r.v);
  const specNames = db
    .selectDistinct({ v: specifications.name })
    .from(huntSpecifications)
    .innerJoin(specifications, eq(specifications.id, huntSpecifications.specificationId))
    .innerJoin(hunts, eq(hunts.id, huntSpecifications.huntId))
    .where(scope)
    .orderBy(asc(specifications.name))
    .all()
    .map((r) => r.v);
  const range = db
    .select({ min: min(hunts.startDate), max: max(hunts.endDate) })
    .from(hunts)
    .where(scope)
    .get();

  const lands = db
    .selectDistinct({ id: publicLands.id, name: publicLands.name })
    .from(hunts)
    .innerJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
    .where(scope)
    .orderBy(asc(publicLands.name))
    .all();

  return {
    seasons: seasons(db),
    locationTypes: distinctText(hunts.locationType),
    locationNames: distinctText(hunts.locationName),
    animals: animalNames,
    weaponTypes: weaponNames,
    specifications: specNames,
    dateRange: { min: range?.min ?? null, max: range?.max ?? null },
    publicLands: lands,
  };
}

export function seasons(db: SqliteDb): number[] {
  return db
    .selectDistinct({ v: hunts.seasonStartYear })
    .from(hunts)
    .orderBy(asc(hunts.seasonStartYear))
    .all()
    .map((r) => r.v);
}

/** One look at the end of an index, where `seasons` reads the whole of it. */
export function latestSeason(db: SqliteDb): number | null {
  return (
    db
      .select({ v: max(hunts.seasonStartYear) })
      .from(hunts)
      .get()?.v ?? null
  );
}

// ---------------------------------------------------------------------------

/** One side of the public search: statewide location types, or every other type (public land). */
function scopeWhere(scope: SearchScope | undefined): SQL | undefined {
  if (scope === undefined) return undefined;
  const statewide = [...STATEWIDE_LOCATION_TYPES];
  return scope === 'statewide' ? inArray(hunts.locationType, statewide) : notInArray(hunts.locationType, statewide);
}

/**
 * The viewer's "My marks" choice: with unmarked hunts shown, leave out the hunts whose mark isn't
 * shown (nothing to leave out when every mark is); else keep only hunts with a shown mark.
 */
function markedWhere(db: SqliteDb, markedBy: NonNullable<HuntFilter['markedBy']>): SQL | undefined {
  const shown = HUNT_MARKS.filter((m) => markedBy.show.includes(m));
  const markedWith = (statuses: readonly HuntMark[], keep: boolean): SQL =>
    (keep ? inArray : notInArray)(
      hunts.id,
      db
        .select({ huntId: huntMarks.huntId })
        .from(huntMarks)
        .where(and(eq(huntMarks.userId, markedBy.userId), inArray(huntMarks.status, [...statuses]))),
    );
  if (!markedBy.show.includes('none')) return markedWith(shown, true);
  const hidden = HUNT_MARKS.filter((m) => !shown.includes(m));
  return hidden.length === 0 ? undefined : markedWith(hidden, false);
}

function conditions(db: SqliteDb, filter: HuntFilter): (SQL | undefined)[] {
  const out: (SQL | undefined)[] = [];
  const lowered = (values: readonly string[]): string[] => [...new Set(values.map((v) => v.trim().toLowerCase()))];

  out.push(scopeWhere(filter.scope));
  if (filter.seasonStartYears?.length) out.push(inArray(hunts.seasonStartYear, [...filter.seasonStartYears]));
  if (filter.locationTypes?.length) out.push(inArray(hunts.locationType, [...filter.locationTypes]));
  if (filter.locationNames?.length) {
    out.push(inArray(sql`lower(${hunts.locationName})`, lowered(filter.locationNames)));
  }
  if (filter.counties?.length) {
    const listing = db
      .select({ huntId: huntCounties.huntId })
      .from(huntCounties)
      .innerJoin(counties, eq(counties.id, huntCounties.countyId))
      .where(inArray(sql`lower(${counties.name})`, lowered(filter.counties)));
    out.push(inArray(hunts.id, listing));
  }
  if (filter.publicLandIds?.length) out.push(inArray(hunts.publicLandId, [...filter.publicLandIds]));
  if (filter.animals?.length) out.push(inArray(sql`lower(${animals.name})`, lowered(filter.animals)));
  if (filter.weaponTypes?.length) out.push(inArray(sql`lower(${weaponTypes.name})`, lowered(filter.weaponTypes)));

  // ALL listed specifications: the hunt's tags must include every one of them.
  if (filter.specifications?.length) {
    const wanted = lowered(filter.specifications);
    const withAll = db
      .select({ huntId: huntSpecifications.huntId })
      .from(huntSpecifications)
      .innerJoin(specifications, eq(specifications.id, huntSpecifications.specificationId))
      .where(inArray(sql`lower(${specifications.name})`, wanted))
      .groupBy(huntSpecifications.huntId)
      .having(sql`count(distinct ${huntSpecifications.specificationId}) = ${wanted.length}`);
    out.push(inArray(hunts.id, withAll));
  }

  // Specialty hunts only when one of their tags is picked; hunts without such a tag always, unless
  // the search asks for only the picked kinds.
  if (filter.specialty) {
    const hasTag = (names: readonly string[]): SQL =>
      inArray(
        hunts.id,
        db
          .select({ huntId: huntSpecifications.huntId })
          .from(huntSpecifications)
          .innerJoin(specifications, eq(specifications.id, huntSpecifications.specificationId))
          .where(inArray(sql`lower(${specifications.name})`, [...names])),
      );
    const picked = lowered(filter.specialty.except);
    if (filter.specialty.only) out.push(hasTag(picked));
    else {
      const plain = not(hasTag(lowered(SPECIALTY_TAGS)));
      out.push(picked.length > 0 ? or(plain, hasTag(picked)) : plain);
    }
  }

  // Open during the window (overlap, inclusive); undated rows only when asked for.
  if (filter.dateFrom !== undefined || filter.dateTo !== undefined) {
    const dated = and(
      isNotNull(hunts.startDate),
      filter.dateFrom === undefined ? undefined : gte(hunts.endDate, filter.dateFrom),
      filter.dateTo === undefined ? undefined : lte(hunts.startDate, filter.dateTo),
    );
    out.push(filter.includeUndated ? or(dated, isNull(hunts.startDate)) : dated);
  }

  if (filter.markedBy) out.push(markedWhere(db, filter.markedBy));

  // New and expanded land (any of): a flag staff haven't removed, from this hunt year or the one before.
  if (filter.landChange?.length) {
    out.push(sql`EXISTS (SELECT 1 FROM ${publicLandChanges} c
      WHERE c.public_land_id = ${hunts.publicLandId}
        AND c.dismissed_at IS NULL
        AND c.kind IN (SELECT value FROM json_each(${JSON.stringify(filter.landChange)}))
        AND ${hunts.seasonStartYear} - c.season_start_year BETWEEN 0 AND ${LAND_CHANGE_YEARS - 1})`);
  }

  if (filter.origins?.length) out.push(inArray(hunts.origin, [...filter.origins]));
  // Generated feral hog rows only when the search asks for hogs (`withProfileGroups`).
  if (filter.hideHogRule) out.push(ne(hunts.origin, 'hog-rule'));
  if (filter.pendingImport) out.push(isNotNull(hunts.pendingImportJson));
  const text = filter.text?.trim().toLowerCase();
  if (text) {
    // instr() rather than LIKE, so % and _ in the search text need no escaping.
    const found = (column: AnyColumn): SQL => sql`instr(lower(${column}), ${text}) > 0`;
    out.push(or(found(hunts.locationName), found(hunts.bagLimitNotes), found(hunts.sourceText)));
  }

  if (filter.restrictToLands && filter.landDistances) {
    out.push(inArray(hunts.publicLandId, [...filter.landDistances.keys()]));
  }
  if (filter.rutStages?.length) out.push(rutWhere(db, filter, filter.rutStages));
  return out;
}

/**
 * Deer rut: Deer hunts whose public land has a county in one of the stages on some day the hunt is
 * open and inside the date window. The few thousand dated Deer hunts at a public land are read once
 * and tested in TS with `rutStages` (per hunt year); the matching ids go back as one JSON list, so
 * SQLite parses it once per query rather than once per row. Undated hunts never match.
 */
function rutWhere(db: SqliteDb, filter: HuntFilter, stages: readonly RutStageKey[]): SQL {
  const sourceId = activeRutSourceId(db);
  if (sourceId === null) return sql`0`;
  const weeks = new Map<number, Set<string>>(); // land id → its counties' peak weeks
  for (const row of db
    .select({ landId: publicLandCounties.publicLandId, peakStart: countyRut.peakStart })
    .from(publicLandCounties)
    .innerJoin(countyRut, and(eq(countyRut.countyId, publicLandCounties.countyId), eq(countyRut.sourceId, sourceId)))
    .all()) {
    weeks.set(row.landId, (weeks.get(row.landId) ?? new Set()).add(row.peakStart));
  }
  const wanted = new Set<string>(stages);
  const windowFrom = filter.dateFrom ?? '0000-01-01';
  const windowTo = filter.dateTo ?? '9999-12-31';
  const intervals = new Map<string, { from: string; to: string }[]>(); // "week:year" → wanted stage dates
  const stageDates = (week: string, year: number): { from: string; to: string }[] => {
    const key = `${week}:${String(year)}`;
    let found = intervals.get(key);
    if (!found) {
      found = rutStages(week, year).filter((s) => wanted.has(s.key));
      intervals.set(key, found);
    }
    return found;
  };
  const ids: number[] = [];
  for (const h of db
    .select({
      id: hunts.id,
      landId: hunts.publicLandId,
      year: hunts.seasonStartYear,
      start: hunts.startDate,
      end: hunts.endDate,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .where(
      and(
        sql`lower(${animals.name}) = 'deer'`,
        isNotNull(hunts.publicLandId),
        isNotNull(hunts.startDate),
        isNotNull(hunts.endDate),
        filter.seasonStartYears?.length ? inArray(hunts.seasonStartYear, [...filter.seasonStartYears]) : undefined,
      ),
    )
    .all()) {
    if (h.landId === null || h.start === null || h.end === null) continue;
    const from = h.start > windowFrom ? h.start : windowFrom;
    const to = h.end < windowTo ? h.end : windowTo;
    if (from > to) continue;
    const landWeeks = weeks.get(h.landId);
    if (!landWeeks) continue;
    const year = h.year;
    if ([...landWeeks].some((w) => stageDates(w, year).some((s) => s.from <= to && from <= s.to))) ids.push(h.id);
  }
  return sql`${hunts.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;
}

/**
 * `CASE public_land_id WHEN 12 THEN 3.41 … END`: distance as a column, sortable in SQL.
 * Hunts at no measured land get NULL.
 */
function distanceExpression(distances: ReadonlyMap<number, number>): SQL<number | null> {
  if (distances.size === 0) return sql<number | null>`NULL`;
  const branches = [...distances].map(([id, miles]) => sql`WHEN ${id} THEN ${miles}`);
  return sql<number | null>`(CASE ${hunts.publicLandId} ${sql.join(branches, sql` `)} END)`;
}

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

/**
 * A Bear or Turkey hunt's land by harvest around it (`bearSortValue`, `turkeySortValue`: the highest
 * county level, then bears or gobblers taken on the land itself); null for other animals and lands
 * without figures. Levels need county areas and averages, so every land's value is computed in TS
 * and bound as one JSON object per animal.
 */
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
interface SortContext {
  readonly distance: SQL | null;
  readonly viewerId: string | null;
  readonly animals?: readonly string[];
  /** Antler scores and factors per land, for the trophy sorts; absent: they order nothing. */
  readonly trophy?: TrophySortData | undefined;
}

const sortContext = (distance: SQL | null, filter: HuntFilter, page: HuntPage): SortContext => ({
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
function recommendedQuality(db: Queryable, animalsFilter?: readonly string[]): SQL {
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
const smallHunt = sql`(lower(${animals.name}) = 'deer' AND ${huntHarvestHistory.lastHunters} < ${SMALL_HUNT_HUNTERS})`;

/** New and expanded land (`freshness`): 1.30 / 1.20 the year it applies to, half the bump the next; else 1. */
function landFreshness(db: Queryable): SQL {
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
function trophyQuality(trophy: TrophySortData | undefined, withSuccess: boolean): SQL {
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
function sortExpressions(db: Queryable, key: HuntSortKey, context: SortContext): { value: SQL; nullsLast?: SQL } {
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
function orderBy(db: Queryable, sort: readonly HuntSort[], context: SortContext): SQL[] {
  const out: SQL[] = [];
  for (const { key, descending } of sort) {
    const { value, nullsLast } = sortExpressions(db, key, context);
    if (nullsLast) out.push(asc(nullsLast));
    out.push(descending ? desc(value) : asc(value));
  }
  out.push(asc(hunts.id));
  return out;
}

/** hunt id → county names or canonical specification tags, for one page of hunts. */
function namesByHunt(
  db: Queryable,
  ids: readonly number[],
  kind: 'counties' | 'specifications',
): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const part of chunks(ids, IN_CHUNK)) {
    const rows =
      kind === 'counties'
        ? db
            .select({ huntId: huntCounties.huntId, name: counties.name })
            .from(huntCounties)
            .innerJoin(counties, eq(counties.id, huntCounties.countyId))
            .where(inArray(huntCounties.huntId, part))
            .orderBy(asc(counties.name))
            .all()
        : db
            .select({ huntId: huntSpecifications.huntId, name: specifications.name })
            .from(huntSpecifications)
            .innerJoin(specifications, eq(specifications.id, huntSpecifications.specificationId))
            .where(inArray(huntSpecifications.huntId, part))
            .orderBy(asc(specifications.name))
            .all();
    for (const { huntId, name } of rows) out.set(huntId, [...(out.get(huntId) ?? []), name]);
  }
  return out;
}

/** A stored origin as one of `HUNT_ORIGINS` (anything else reads as a booklet row). */
function originOf(value: string): HuntOrigin {
  return (HUNT_ORIGINS as readonly string[]).includes(value) ? (value as HuntOrigin) : 'import';
}

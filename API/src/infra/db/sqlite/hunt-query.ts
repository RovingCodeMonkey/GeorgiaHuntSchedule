/**
 * Hunt search over the SQLite schema. Only the Drizzle query builder and plain SQL
 * fragments are used (lower(), CASE, IN, GROUP BY … HAVING, correlated subquery), so
 * the same logic ports to Postgres; the one dialect-specific function is `group_concat`
 * (Postgres: `string_agg`) in the counties sort key.
 */
import { and, asc, count, desc, eq, inArray, isNotNull, max, min, sql, type SQL } from 'drizzle-orm';
import type { StoredHarvestHistory } from '../../../domain/harvest.js';
import { LocationTypeSchema } from '../../../domain/hunt.js';
import { foldAreas } from '../../../domain/hunt-areas.js';
import { defaultSort, foldClusters } from '../../../domain/hunt-order.js';
import { DEFAULT_PAGE_SIZE } from '../../../domain/hunt-search.js';
import {
  HUNT_ORIGINS,
  type CountyList,
  type HuntAreaResult,
  type HuntClusterResult,
  type HuntFacts,
  type HuntFilter,
  type HuntOrigin,
  type HuntPage,
  type HuntSearchResult,
  type HuntSortKey,
  type LandHuntSummary,
  type LocationNameCount,
  type LocationSummary,
  type SeasonStats,
  type StoredFilterOptions,
  type StoredHunt,
  type TrophySortData,
} from '../../../domain/stores.js';
import type { DatedHunt } from '../../../domain/season-overview.js';
import type { SeasonDates } from '../../../domain/season-phase.js';
import type { SearchScope } from '../../../domain/vocabulary.js';
import type { SqliteDb } from './client.js';
import {
  landFreshness,
  orderBy,
  recommendedQuality,
  smallHunt,
  sortContext,
  sortExpressions,
  trophyQuality,
  type SortContext,
} from './hunt-query-sort.js';
import {
  archeryOnlyArea,
  conditions,
  countHunts,
  countWhere,
  distanceColumn,
  distanceExpression,
  noLandsInRadius,
  scopeWhere,
  type Queryable,
} from './hunt-query-where.js';
import { chunks, IN_CHUNK } from './lookups.js';
import {
  animals,
  counties,
  huntCounties,
  huntHarvestHistory,
  hunts,
  huntSpecifications,
  publicLands,
  specifications,
  weaponTypes,
} from './schema.js';

export { countHunts };
export { calendarDayRows, calendarMonthRows, calendarRangeRows, calendarSpanRows } from './hunt-query-calendar.js';

const SPEC_SEPARATOR = '; ';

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

/** The search folded into areas: every match is read once in the search's order, only the fields a card needs. */
export function searchAreas(db: SqliteDb, filter: HuntFilter, page: HuntPage): HuntAreaResult {
  if (noLandsInRadius(filter)) return { total: 0, huntTotal: 0, areas: [] };
  const { landDistances } = filter;
  const distance = landDistances ? distanceExpression(landDistances) : null;
  const sort = page.sort && page.sort.length > 0 ? page.sort : defaultSort(distance !== null);
  const rows = db
    .select({
      id: hunts.id,
      publicLandId: hunts.publicLandId,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(huntHarvestHistory, eq(huntHarvestHistory.huntId, hunts.id))
    .where(and(...conditions(db, filter)))
    .orderBy(...orderBy(db, sort, sortContext(distance, filter, page)))
    .all();

  const areas = foldAreas(rows);
  const offset = page.offset ?? 0;
  const shown = areas.slice(offset, offset + (page.limit ?? DEFAULT_PAGE_SIZE)).map((area) => ({
    ...area,
    miles: area.publicLandId === null ? null : (landDistances?.get(area.publicLandId) ?? null),
  }));
  return { total: areas.length, huntTotal: rows.length, areas: shown };
}

/** These hunts' rows, in no set order. */
function huntRows(db: Queryable, ids: readonly number[], distance: SQL | null): HuntRow[] {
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
export function getHunts(db: Queryable, ids: readonly number[]): StoredHunt[] {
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

/** A hunt without a last day is one day long. */
const lastDay = sql<string>`coalesce(${hunts.endDate}, ${hunts.startDate})`;

export function latestSeasonDates(db: SqliteDb): SeasonDates | null {
  const season = latestSeason(db);
  if (season === null) return null;
  const row = db
    .select({ opens: min(hunts.startDate), closes: max(lastDay) })
    .from(hunts)
    .where(and(eq(hunts.seasonStartYear, season), scopeWhere('public')))
    .get();
  return row?.opens && row.closes ? { season, opens: row.opens, closes: row.closes } : null;
}

export function datedHunts(db: SqliteDb, filter: HuntFilter): DatedHunt[] {
  return db
    .selectDistinct({
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: sql<string>`${hunts.startDate}`,
      endDate: lastDay,
      publicLandId: hunts.publicLandId,
      placeName: sql<string>`coalesce(${publicLands.name}, ${hunts.locationName})`,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
    .where(and(...conditions(db, filter), isNotNull(hunts.startDate)))
    .all();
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

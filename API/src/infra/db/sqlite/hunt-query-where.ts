/**
 * SQLite WHERE predicates, distance expressions, and hunt counting shared by hunt search and calendar queries.
 */
import {
  and,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  notInArray,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { LAND_CHANGE_YEARS } from '../../../domain/land-changes.js';
import { HUNT_MARKS, type HuntMark } from '../../../domain/marks.js';
import { rutStages, type RutStageKey } from '../../../domain/rut.js';
import type { HuntFilter } from '../../../domain/stores.js';
import { SPECIALTY_TAGS, STATEWIDE_LOCATION_TYPES, type SearchScope } from '../../../domain/vocabulary.js';
import type { SqliteDb } from './client.js';
import type { SqliteTx } from './lookups.js';
import { activeRutSourceId } from './rut-store.js';
import {
  animals,
  counties,
  countyRut,
  huntCounties,
  huntMarks,
  hunts,
  huntSpecifications,
  publicLandChanges,
  publicLandCounties,
  specifications,
  weaponTypes,
} from './schema.js';

/** The database or a transaction on it. */
export type Queryable = SqliteDb | SqliteTx;

/** A radius search that found no lands matches nothing. */
export const noLandsInRadius = (filter: HuntFilter): boolean =>
  filter.restrictToLands === true && filter.landDistances?.size === 0;

/** 1 for a hunt in an archery-only area, else 0. */
export const archeryOnlyArea = sql<number>`(instr(${hunts.specificationsText}, 'Archery Only Area') > 0)`;

/** The distance column: the distance search's expression, else NULL. */
export const distanceColumn = (distance: SQL | null): SQL<number | null> =>
  (distance ?? sql`NULL`) as SQL<number | null>;

/** How many hunts match (the search's own total; each hunt row has one animal, so no DISTINCT). */
export function countWhere(db: SqliteDb, where: SQL | undefined): number {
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

/** One side of the public search: statewide location types, or every other type (public land). */
export function scopeWhere(scope: SearchScope | undefined): SQL | undefined {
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

export function conditions(db: SqliteDb, filter: HuntFilter): (SQL | undefined)[] {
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
export function distanceExpression(distances: ReadonlyMap<number, number>): SQL<number | null> {
  if (distances.size === 0) return sql<number | null>`NULL`;
  const branches = [...distances].map(([id, miles]) => sql`WHEN ${id} THEN ${miles}`);
  return sql<number | null>`(CASE ${hunts.publicLandId} ${sql.join(branches, sql` `)} END)`;
}

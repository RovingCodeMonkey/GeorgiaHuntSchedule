/**
 * SQLite calendar aggregations over matching hunts: week spans, day counts, month rail, and free-day range counts.
 */
import { and, count, eq, gt, gte, isNotNull, isNull, lte, min, sql, type SQL } from 'drizzle-orm';
import { calendarSpans, type CalendarHuntGroup } from '../../../domain/calendar.js';
import {
  calendarDays,
  calendarMonths,
  rangeCounts,
  type CalendarMonth,
  type DatedHuntGroup,
  type RangeCount,
} from '../../../domain/calendar-month.js';
import type { CalendarDays, CalendarSpans, CalendarWindow, HuntFilter } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { conditions, countHunts, noLandsInRadius } from './hunt-query-where.js';
import { animals, hunts, weaponTypes } from './schema.js';

/**
 * Dated matching hunts open on some day of the window (a hunt without an end date is one day). SQL
 * groups them down to animal, weapon, dates and location name; `calendarSpans` clips and folds them.
 */
export function calendarSpanRows(db: SqliteDb, filter: HuntFilter, window: CalendarWindow): CalendarSpans {
  if (noLandsInRadius(filter)) return { spans: [], undated: 0, nextOpen: null };
  const where = calendarWhere(db, filter);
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

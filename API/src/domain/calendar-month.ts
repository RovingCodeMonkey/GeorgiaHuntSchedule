/**
 * The season calendar's month grid and month rail: how many matching hunts are open, open and close
 * on each day of a window, and are open in each month of a hunt year. Pure; the store reads hunts
 * grouped by their dates, these count them.
 */
import { nextDay } from './mark-days.js';

/** The longest month-grid window, in days: a month shown as six weeks. */
export const MAX_CALENDAR_MONTH_DAYS = 42;

/** The months of a hunt year the month rail shows: August of the start year to May of the next. */
export const SEASON_MONTHS = [8, 9, 10, 11, 12, 1, 2, 3, 4, 5] as const;

/** Matching hunts with the same dates (what SQL groups down to). */
export interface DatedHuntGroup {
  readonly startDate: string;
  /** Null: a one-day hunt (the search treats a missing end as the start day). */
  readonly endDate: string | null;
  readonly hunts: number;
}

/** One day of the month grid. */
export interface CalendarDay {
  /** ISO date. */
  readonly date: string;
  /** Matching hunts open that day (those opening and closing that day included). */
  readonly open: number;
  /** Of those, the ones whose first day it is. */
  readonly opens: number;
  /** Of those, the ones whose last day it is. */
  readonly closes: number;
}

/** One month of the month rail. */
export interface CalendarMonth {
  /** `YYYY-MM`. */
  readonly month: string;
  /** Matching hunts open on some day of the month. */
  readonly open: number;
  /** Of those, the ones that open during the month. */
  readonly opens: number;
}

const lastDay = (g: DatedHuntGroup): string => g.endDate ?? g.startDate;

/** Every day from `from` to `to` (inclusive), in order. */
function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = nextDay(d)) days.push(d);
  return days;
}

/** Counts per day of the window (`from` to `to`, inclusive), every day listed, 0s included. */
export function calendarDays(groups: readonly DatedHuntGroup[], from: string, to: string): CalendarDay[] {
  return eachDay(from, to).map((date) => {
    let open = 0;
    let opens = 0;
    let closes = 0;
    for (const g of groups) {
      if (g.startDate > date || lastDay(g) < date) continue;
      open += g.hunts;
      if (g.startDate === date) opens += g.hunts;
      if (lastDay(g) === date) closes += g.hunts;
    }
    return { date, open, opens, closes };
  });
}

/** `YYYY-MM` of each rail month of a hunt year (`SEASON_MONTHS`). */
export function seasonMonths(seasonStartYear: number): string[] {
  return SEASON_MONTHS.map(
    (m) => `${String(m >= 8 ? seasonStartYear : seasonStartYear + 1)}-${String(m).padStart(2, '0')}`,
  );
}

/** The last ISO day of a `YYYY-MM` month. */
function monthEnd(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  // Day 0 of the next month is this month's last day.
  return new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
}

/** Counts per month, for the months given (`YYYY-MM`), in their order. */
export function calendarMonths(groups: readonly DatedHuntGroup[], months: readonly string[]): CalendarMonth[] {
  return months.map((month) => {
    const first = `${month}-01`;
    const last = monthEnd(month);
    let open = 0;
    let opens = 0;
    for (const g of groups) {
      if (g.startDate > last || lastDay(g) < first) continue;
      open += g.hunts;
      if (g.startDate >= first) opens += g.hunts;
    }
    return { month, open, opens };
  });
}

/** One run of days and how many matching hunts are open on some day of it. */
export interface RangeCount {
  readonly from: string;
  readonly to: string;
  readonly hunts: number;
}

/** Counts per range of days (inclusive), in the order given: a hunt counts once when open on any day of it. */
export function rangeCounts(
  groups: readonly DatedHuntGroup[],
  ranges: readonly { readonly from: string; readonly to: string }[],
): RangeCount[] {
  return ranges.map(({ from, to }) => {
    let hunts = 0;
    for (const g of groups) if (g.startDate <= to && lastDay(g) >= from) hunts += g.hunts;
    return { from, to, hunts };
  });
}

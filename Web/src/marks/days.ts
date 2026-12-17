/**
 * The days a mark or an invite covers, as ranges (pure). Merging and clamping are the API's own
 * (`@ga-hunts/api/days`); this file turns picked days into ranges and back, and words them.
 */
import { MAX_DAY_RANGES, nextDay, normalizeDays, sameDays, type DayRange } from '@ga-hunts/api/days';
import dayjs from 'dayjs';

/** `sameDays`: true when two lists cover the same days (null: the whole hunt). */
export { MAX_DAY_RANGES, normalizeDays, sameDays };
export type { DayRange };

/** Runs of days a summary names before "+N more" (a season's weekends would otherwise fill a dialog or menu). */
export const SUMMARY_RUNS = 6;

/** Every ISO day from `from` to `to`, inclusive. */
function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = nextDay(day)) out.push(day);
  return out;
}

/** The hunt's first `n` days (fewer when the hunt is shorter). */
export function firstDays(start: string, end: string, n: number): string[] {
  return eachDay(start, end).slice(0, Math.max(0, n));
}

/** Every Saturday and Sunday of the hunt. */
export function weekendDays(start: string, end: string): string[] {
  return eachDay(start, end).filter((day) => {
    const weekday = dayjs(day).day();
    return weekday === 0 || weekday === 6;
  });
}

/** Every day of the hunt. */
export function wholeHunt(start: string, end: string): string[] {
  return eachDay(start, end);
}

/**
 * The first weekend of the hunt on or after `from`: its Saturday and Sunday, or just the Sunday when
 * that comes first (a hunt opening on a Sunday), never past the hunt's end. Empty when no weekend day
 * is left.
 */
export function weekendFrom(start: string, end: string, from: string): string[] {
  const first = eachDay(from > start ? from : start, end).find((day) => {
    const weekday = dayjs(day).day();
    return weekday === 0 || weekday === 6;
  });
  if (!first) return [];
  const sunday = nextDay(first);
  return dayjs(first).day() === 6 && sunday <= end ? [first, sunday] : [first];
}

/** The hunt's opening weekend: its first Saturday and Sunday (or Sunday alone). */
export function openingWeekend(start: string, end: string): string[] {
  return weekendFrom(start, end, start);
}

/** The next weekend of the hunt from `today` (the opening one before the hunt starts); empty once it is over. */
export function nextWeekend(start: string, end: string, today: string): string[] {
  return weekendFrom(start, end, today);
}

/** Picked days (any order, repeats allowed) as merged ranges. */
export function rangesOf(days: readonly string[]): DayRange[] {
  return normalizeDays(days.map((day) => ({ from: day, to: day })));
}

/** Every day the ranges cover, in order. */
export function daysOf(ranges: readonly DayRange[]): string[] {
  return normalizeDays(ranges).flatMap((r) => eachDay(r.from, r.to));
}

/** How many days the ranges cover. */
export function dayCount(ranges: readonly DayRange[]): number {
  return daysOf(ranges).length;
}

/**
 * "Sep 12–16, 19–20, 26–27": each range, the month left out when it goes on in the month before it;
 * "+2 more" after `max` ranges. Empty for none.
 */
export function daysSummary(ranges: readonly DayRange[], max = Number.POSITIVE_INFINITY): string {
  const merged = normalizeDays(ranges);
  const shown = merged.slice(0, max);
  let month: string | null = null;
  const parts = shown.map((r) => {
    const from = dayjs(r.from);
    const to = dayjs(r.to);
    const startText = from.format('YYYY-MM') === month ? from.format('D') : from.format('MMM D');
    const sameMonth = r.from.slice(0, 7) === r.to.slice(0, 7);
    month = r.to.slice(0, 7);
    if (r.from === r.to) return startText;
    return sameMonth ? `${startText}–${to.format('D')}` : `${startText} – ${to.format('MMM D')}`;
  });
  const rest = merged.length - shown.length;
  return rest > 0 ? `${parts.join(', ')} +${String(rest)} more` : parts.join(', ');
}

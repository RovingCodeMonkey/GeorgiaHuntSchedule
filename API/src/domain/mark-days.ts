/**
 * The days a hunt mark or a hunt invite covers: one or more ranges of days inside the hunt (the first five days,
 * then every weekend). Pure; also exported to the Web as `@ga-hunts/api/days`, so both sides merge and clamp the
 * same way. Dates are ISO `YYYY-MM-DD`; ranges are inclusive.
 */
import { z } from 'zod';

/** Days from `from` to `to`, inclusive. */
export interface DayRange {
  readonly from: string;
  readonly to: string;
}

/** Ranges one mark or invite may keep: a season's weekends are about 22. */
export const MAX_DAY_RANGES = 60;

/** One `{ from, to }` range of ISO days, `from` not after `to`. */
export const DayRangeSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((r) => r.from <= r.to, { error: '"from" must not be after "to"' });

/** A body's `days`: 1 to `MAX_DAY_RANGES` ranges (`normalizeDays` merges them before they are stored). */
export const DayRangesSchema = z
  .array(DayRangeSchema)
  .min(1, { error: 'Pick at least one day' })
  .max(MAX_DAY_RANGES, { error: `Pick at most ${String(MAX_DAY_RANGES)} runs of days` });

const DAY_MS = 24 * 60 * 60 * 1000;

/** The ISO day after `day`. */
export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/** The ISO day before `day`. */
export function previousDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** Sorted, with ranges that overlap or touch (Sep 12–13 and Sep 14–15) merged into one. */
export function normalizeDays(ranges: readonly DayRange[]): DayRange[] {
  const sorted = [...ranges].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const merged: DayRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.from <= nextDay(last.to)) {
      if (range.to > last.to) merged[merged.length - 1] = { from: last.from, to: range.to };
    } else {
      merged.push({ from: range.from, to: range.to });
    }
  }
  return merged;
}

/** The hunt's own dates as one range, or null for an undated hunt (or one with only a start). */
export function huntDays(start: string | null, end: string | null): DayRange[] | null {
  return start !== null && end !== null && start <= end ? [{ from: start, to: end }] : null;
}

/** True when every range lies inside one of `outer`'s (merged first); nothing lies inside null. */
export function daysWithin(ranges: readonly DayRange[], outer: readonly DayRange[] | null): boolean {
  if (outer === null) return false;
  const merged = normalizeDays(outer);
  return ranges.every((r) => r.from <= r.to && merged.some((o) => r.from >= o.from && r.to <= o.to));
}

/**
 * The read-time clamp: the stored ranges still inside the hunt's dates stay, merged; none left (a re-import or a
 * staff edit moved the hunt, or nothing was stored) means the whole hunt, null. Nothing rewrites stored days.
 */
export function fitDays(ranges: readonly DayRange[], start: string | null, end: string | null): DayRange[] | null {
  const hunt = huntDays(start, end);
  if (hunt === null) return null;
  const kept = ranges.filter((r) => daysWithin([r], hunt));
  return kept.length > 0 ? normalizeDays(kept) : null;
}

/** The days both cover, merged (empty when they share none). */
export function intersectDays(a: readonly DayRange[], b: readonly DayRange[]): DayRange[] {
  const out: DayRange[] = [];
  for (const x of normalizeDays(a)) {
    for (const y of normalizeDays(b)) {
      const from = x.from > y.from ? x.from : y.from;
      const to = x.to < y.to ? x.to : y.to;
      if (from <= to) out.push({ from, to });
    }
  }
  return normalizeDays(out);
}

/**
 * The days of `a` that aren't in `b`, merged (free days less booked days: a booked run in the middle
 * of a free one splits it in two).
 */
export function subtractDays(a: readonly DayRange[], b: readonly DayRange[]): DayRange[] {
  const cuts = normalizeDays(b);
  const out: DayRange[] = [];
  for (const range of normalizeDays(a)) {
    let from = range.from;
    for (const cut of cuts) {
      if (cut.to < from || cut.from > range.to) continue;
      if (cut.from > from) out.push({ from, to: previousDay(cut.from) });
      from = nextDay(cut.to);
      if (from > range.to) break;
    }
    if (from <= range.to) out.push({ from, to: range.to });
  }
  return normalizeDays(out);
}

/** True when the two lists cover the same days. */
export function sameDays(a: readonly DayRange[] | null, b: readonly DayRange[] | null): boolean {
  if (a === null || b === null) return a === b;
  const x = normalizeDays(a);
  const y = normalizeDays(b);
  return x.length === y.length && x.every((r, i) => r.from === y[i]?.from && r.to === y[i].to);
}

/** Every range covering the whole hunt counts as the whole hunt (null); otherwise the merged ranges. */
export function daysOrWhole(ranges: readonly DayRange[], start: string | null, end: string | null): DayRange[] | null {
  const merged = normalizeDays(ranges);
  const hunt = huntDays(start, end);
  return hunt !== null && sameDays(merged, hunt) ? null : merged;
}

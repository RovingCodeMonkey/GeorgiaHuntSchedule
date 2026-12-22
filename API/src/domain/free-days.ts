/**
 * The days a user can hunt (the calendar's Availability tab): runs of ISO days, merged, kept only from
 * today on. Personal: only the user sees them, and no friends route, invite, export or `.ics` file
 * carries them. Pure; the store reads and writes them in one transaction around `changeFreeDays`.
 */
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { DayRangeSchema, normalizeDays, previousDay, subtractDays, type DayRange } from './mark-days.js';

/** Runs of free days one user may keep, after merging. */
export const MAX_FREE_RANGES = 200;

/** How far ahead a free day may be, in years from today. */
export const FREE_DAYS_YEARS_AHEAD = 2;

const FreeRangesSchema = z
  .array(DayRangeSchema)
  .min(1, { error: 'Give at least one run of days' })
  .max(MAX_FREE_RANGES, { error: `Give at most ${String(MAX_FREE_RANGES)} runs of days` });

/**
 * PATCH /api/me/free-days: the days to add and to take off (at least one of the two). The Web sends
 * changes, never the whole list, so two quick taps or two devices can't undo each other.
 */
export const FreeDaysPatchSchema = z
  .object({ add: FreeRangesSchema.optional(), remove: FreeRangesSchema.optional() })
  .strict()
  .refine((b) => b.add !== undefined || b.remove !== undefined, { error: 'Give days to add or to remove' });

export type FreeDaysPatch = z.output<typeof FreeDaysPatchSchema>;

/** The last day a free day may be: `FREE_DAYS_YEARS_AHEAD` years after today (Feb 29 becomes Mar 1). */
export function lastFreeDay(today: string): string {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year + FREE_DAYS_YEARS_AHEAD, month - 1, day)).toISOString().slice(0, 10);
}

/** The runs from `today` on: days before it are gone, so old availability isn't kept. */
export function fromToday(ranges: readonly DayRange[], today: string): DayRange[] {
  return subtractDays(ranges, [{ from: '0000-01-01', to: previousDay(today) }]);
}

/**
 * The user's free days after a change: the current ones plus `add`, less `remove` (a day in both is
 * off), merged and kept from today on. Throws `ValidationError` when an added day is more than two
 * years ahead or the result has more than `MAX_FREE_RANGES` runs; nothing is saved then.
 */
export function changeFreeDays(current: readonly DayRange[], patch: FreeDaysPatch, today: string): DayRange[] {
  const last = lastFreeDay(today);
  if ((patch.add ?? []).some((r) => r.to > last)) {
    throw new ValidationError(`Free days can be at most ${String(FREE_DAYS_YEARS_AHEAD)} years ahead.`);
  }
  const added = normalizeDays([...current, ...(patch.add ?? [])]);
  const next = fromToday(subtractDays(added, patch.remove ?? []), today);
  if (next.length > MAX_FREE_RANGES) {
    throw new ValidationError(
      `You can keep at most ${String(MAX_FREE_RANGES)} runs of free days. Join or take off some first.`,
    );
  }
  return next;
}

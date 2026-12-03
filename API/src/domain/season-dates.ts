import type { MonthDay } from './hunt.js';

/**
 * Regulation seasons run July 1 – June 30. July–December dates fall in the
 * season's start year; January–June dates fall in the following year.
 * e.g. for 2026–2027: Sept. 12 → 2026-09-12, Jan. 10 → 2027-01-10.
 */
export const SEASON_ROLLOVER_MONTH = 7;

export function resolveSeasonDate({ month, day }: MonthDay, seasonStartYear: number): string {
  const year = month >= SEASON_ROLLOVER_MONTH ? seasonStartYear : seasonStartYear + 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new RangeError(`Invalid calendar date: ${year}-${month}-${day}`);
  }
  return date.toISOString().slice(0, 10);
}

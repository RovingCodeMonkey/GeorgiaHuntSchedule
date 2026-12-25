/**
 * Whether hunting is on, by the day: before the latest hunt year's first opening on public land, between it and the last
 * closing, or after. Pure and dependency-free: the server's page and the Web (`@ga-hunts/api/season-phase`) share it.
 */

/** `before`: nothing has opened yet. `in`: from the first opening to the last closing. `ended`: after it. */
export type SeasonPhase = 'before' | 'in' | 'ended';

/** The phases in which nothing is open on public land. */
export type OffSeason = Exclude<SeasonPhase, 'in'>;

/** The latest hunt year's first and last day on public land, specialty hunts included. */
export interface SeasonDates {
  /** Its first year: 2026 for 2026–27. */
  readonly season: number;
  /** The first day a hunt opens (ISO). */
  readonly opens: string;
  /** The last day a hunt closes (ISO). */
  readonly closes: string;
}

/** Without dates (nothing imported yet) nothing is known to be over, so the page stays as in season. */
export function seasonPhase(dates: SeasonDates | null | undefined, today: string): SeasonPhase {
  if (!dates) return 'in';
  if (today < dates.opens) return 'before';
  return today > dates.closes ? 'ended' : 'in';
}

export const isOffSeason = (phase: SeasonPhase | null): phase is OffSeason => phase === 'before' || phase === 'ended';

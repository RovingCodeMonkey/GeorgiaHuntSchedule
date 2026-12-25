import { isOffSeason, type SeasonPhase } from '@ga-hunts/api/season-phase';
import dayjs from 'dayjs';
import { scopeOf, type SearchState, type When } from './schema';

/** A date window for the API; either end may be open. Hunts match if open on any day in it. */
export interface DateWindow {
  readonly start?: string;
  readonly end?: string;
}

/** URL patch that removes any date filter ("any time"). */
export const CLEAR_DATES = {
  when: 'any',
  start_date: undefined,
  end_date: undefined,
  include_undated: undefined,
} as const satisfies Partial<SearchState>;

/** How many days past today "Open soon" reaches. */
export const SOON_DAYS = 14;

export const WHEN_LABELS: Readonly<Record<When, string>> = {
  now: 'Open now',
  weekend: 'This weekend',
  soon: 'Open soon',
  any: 'Any time',
  dates: 'Pick dates',
};

/** The user's local calendar date (not UTC: late evening in Georgia is already tomorrow in UTC). */
export function todayIso(now: Date = new Date()): string {
  return dayjs(now).format('YYYY-MM-DD');
}

/**
 * The date mode in effect. Without a choice in the URL: given dates mean "dates"; otherwise the
 * latest hunt year opens on "open now", and older years (where nothing is open today) on "any". So does the
 * latest one's public side while no season is open there (`phase`; null = not known yet).
 */
export function resolveWhen(search: SearchState, isLatestSeason: boolean, phase: SeasonPhase | null = null): When {
  if (search.when) return search.when;
  if (search.start_date || search.end_date) return 'dates';
  if (!isLatestSeason) return 'any';
  return scopeOf(search) === 'public' && isOffSeason(phase) ? 'any' : 'now';
}

/**
 * The window for a date mode, relative to `today` (YYYY-MM-DD).
 * - now: today.
 * - weekend: the coming Saturday and Sunday; on a Saturday that's today and tomorrow, on a Sunday just today.
 * - soon: today and the next `SOON_DAYS` (14) days.
 * - dates: the URL's start/end (either may be open). any: no window.
 */
export function dateWindow(when: When, today: string, search: SearchState = {}): DateWindow {
  const day = dayjs(today);
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  switch (when) {
    case 'now':
      return { start: today, end: today };
    case 'weekend': {
      const dow = day.day(); // 0 = Sunday … 6 = Saturday
      if (dow === 0) return { start: today, end: today };
      const saturday = day.add(6 - dow, 'day');
      return { start: iso(saturday), end: iso(saturday.add(1, 'day')) };
    }
    case 'soon':
      return { start: today, end: iso(day.add(SOON_DAYS, 'day')) };
    case 'dates':
      return {
        ...(search.start_date ? { start: search.start_date } : {}),
        ...(search.end_date ? { end: search.end_date } : {}),
      };
    case 'any':
      return {};
  }
}

export function hasWindow(range: DateWindow): boolean {
  return range.start !== undefined || range.end !== undefined;
}

const short = (iso: string): string => dayjs(iso).format('ddd, MMM D');

/** Plain-English description of a window: "Tue, Dec 1", "Sat, Dec 5 – Sun, Dec 6", "From Oct 1, 2026". */
export function windowLabel(range: DateWindow): string | null {
  const { start, end } = range;
  if (start && end) return start === end ? short(start) : `${short(start)} – ${short(end)}`;
  if (start) return `From ${dayjs(start).format('MMM D, YYYY')}`;
  if (end) return `Until ${dayjs(end).format('MMM D, YYYY')}`;
  return null;
}

/** Label for the active-filter chip: "Open now", "Open this weekend", "Open Oct 1 – Oct 31, 2026"… */
export function whenChipLabel(when: When, range: DateWindow): string | null {
  switch (when) {
    case 'now':
      return 'Open now';
    case 'weekend':
      return 'Open this weekend';
    case 'soon':
      return `Open in the next ${String(SOON_DAYS)} days`;
    case 'dates': {
      const label = windowLabel(range);
      return label ? `Open ${label.replace(/^From /, 'from ').replace(/^Until /, 'until ')}` : null;
    }
    case 'any':
      return null;
  }
}

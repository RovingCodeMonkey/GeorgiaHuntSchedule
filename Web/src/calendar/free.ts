/**
 * The calendar's Availability tab (pure): the days the user can hunt, less the days their Going hunts
 * book, as bars per week, counts per month, the two-tap picking and the List each set opens. Free
 * days are the user's own: they never go in the URL, offline storage or to friends.
 */
import { intersectDays, normalizeDays, subtractDays, type DayRange } from '@ga-hunts/api/days';
import dayjs from 'dayjs';
import { daysSummary } from '../marks/days';
import type { HuntMarkDto } from '../marks/marks';
import { countLabel, huntTitle } from '../search/format';
import type { SearchState } from '../search/schema';
import { compactSearch } from '../search/url';
import { rangesOf } from './mine';
import type { CalendarRange } from './window';

/** The hunt year the header picks: July 1 to June 30 (every hunt of a year falls inside it). */
export function huntYear(season: number): DayRange {
  return { from: `${String(season)}-07-01`, to: `${String(season + 1)}-06-30` };
}

/** Whether a day can be picked: inside the hunt year, and not before today. */
export function pickable(day: string, season: number, today: string): boolean {
  const year = huntYear(season);
  return day >= today && day >= year.from && day <= year.to;
}

/** The days the user's Going hunts of the hunt year book: each mark's days, else the whole hunt. */
export function bookedDays(marks: readonly HuntMarkDto[], season: number): DayRange[] {
  return normalizeDays(
    marks.filter((m) => m.status === 'going' && m.season_start_year === season).flatMap((m) => rangesOf(m)),
  );
}

/**
 * The sets of free days the tab shows: the saved ones inside the hunt year, from today on, less the
 * booked days (dropping a hunt gives its days back: the saved days stay whole).
 */
export function openFreeDays(
  saved: readonly DayRange[],
  booked: readonly DayRange[],
  season: number,
  today: string,
): DayRange[] {
  const year = huntYear(season);
  const from = today > year.from ? today : year.from;
  if (from > year.to) return [];
  return subtractDays(intersectDays(saved, [{ from, to: year.to }]), booked);
}

/** How many days the ranges cover. */
export function dayCount(ranges: readonly DayRange[]): number {
  let n = 0;
  for (const r of normalizeDays(ranges)) n += dayjs(r.to).diff(dayjs(r.from), 'day') + 1;
  return n;
}

/** Whether `day` lies in one of the ranges. */
export function holds(ranges: readonly DayRange[], day: string): boolean {
  return ranges.some((r) => r.from <= day && day <= r.to);
}

/** Free days per month (`YYYY-MM`): the month rail's "8 free". */
export function freeByMonth(open: readonly DayRange[], months: readonly string[]): Map<string, number> {
  return new Map(
    months.map((first) => {
      const month = first.slice(0, 7);
      const last = dayjs(first).endOf('month').format('YYYY-MM-DD');
      return [month, dayCount(intersectDays(open, [{ from: `${month}-01`, to: last }]))];
    }),
  );
}

/** One set of free days inside the days shown (a week). */
export interface FreeBar {
  /** The whole set, beyond the week. */
  readonly range: DayRange;
  readonly from: string;
  readonly to: string;
  /** The set starts (`opens`) or ends (`closes`) inside the week: that end is rounded. */
  readonly opens: boolean;
  readonly closes: boolean;
}

/** The sets that reach the week, cut to it, in order. */
export function freeBars(open: readonly DayRange[], week: Pick<CalendarRange, 'from' | 'to'>): FreeBar[] {
  return open
    .filter((r) => r.to >= week.from && r.from <= week.to)
    .map((r) => ({
      range: r,
      from: r.from < week.from ? week.from : r.from,
      to: r.to > week.to ? week.to : r.to,
      opens: r.from >= week.from,
      closes: r.to <= week.to,
    }));
}

/** "Dec 24 – Jan 3 · 11 days", "Jan 9–10 · 2 days", "Dec 24 · 1 day". */
export function freeSetLabel(range: DayRange): string {
  return `${daysSummary([range])} · ${countLabel(dayCount([range]), 'day')}`;
}

/** What a set's count says: "129 hunts", "No hunts", or null until it arrives (or when it failed). */
export function huntsLabel(count: number | undefined): string | null {
  if (count === undefined) return null;
  return count === 0 ? 'No hunts' : countLabel(count, 'hunt');
}

/** A set's key, for its count and its row. */
export const rangeKey = (r: DayRange): string => `${r.from}|${r.to}`;

/** The change to save: runs of days to add or to take off (`PATCH /api/me/free-days`). */
export interface FreeDaysChange {
  readonly add?: readonly DayRange[];
  readonly remove?: readonly DayRange[];
}

/** After a tap: the first day still waiting for its last (null when none), and the change to save. */
export interface PickResult {
  readonly first: string | null;
  readonly change: FreeDaysChange | null;
}

/**
 * A tap on a day. With no first day waiting, a free day is taken off and any other day becomes the
 * first; with one waiting, every day from it to this one (in either order; the same day twice is one
 * day) is added. Nothing is saved until the second tap.
 */
export function pickDay(first: string | null, day: string, open: readonly DayRange[]): PickResult {
  if (first === null) {
    if (holds(open, day)) return { first: null, change: { remove: [{ from: day, to: day }] } };
    return { first: day, change: null };
  }
  const [from, to] = first <= day ? [first, day] : [day, first];
  return { first: null, change: { add: [{ from, to }] } };
}

/** Every Saturday and Sunday in the weeks shown that can be picked (from today, in the hunt year). */
export function weekendRuns(weeks: readonly Pick<CalendarRange, 'days'>[], season: number, today: string): DayRange[] {
  const days = weeks
    .flatMap((w) => w.days)
    .filter((d) => {
      const weekday = dayjs(d).day();
      return (weekday === 0 || weekday === 6) && pickable(d, season, today);
    });
  return normalizeDays(days.map((d) => ({ from: d, to: d })));
}

/** The days shown, as one run (Clear takes every free day in them off). */
export function shownRun(weeks: readonly Pick<CalendarRange, 'from' | 'to'>[]): DayRange | null {
  const first = weeks[0];
  const last = weeks.at(-1);
  return first && last ? { from: first.from, to: last.to } : null;
}

/** A Going hunt marked for the whole of a long hunt, taking free days the user may not mean to give up. */
export interface WholeHuntCost {
  readonly mark: HuntMarkDto;
  /** Free days it books. */
  readonly days: number;
}

/** Longer than this, a whole-hunt Going mark gets the "takes 9 free days" card. */
export const WHOLE_HUNT_DAYS = 7;

/**
 * Going hunts of the hunt year marked for the whole hunt (no days picked) that are longer than a
 * week and book some of the saved free days (from today on), longest bite first.
 */
export function wholeHuntCosts(
  marks: readonly HuntMarkDto[],
  saved: readonly DayRange[],
  season: number,
  today: string,
): WholeHuntCost[] {
  const future = openFreeDays(saved, [], season, today);
  return marks
    .filter((m) => m.status === 'going' && m.season_start_year === season && m.days === null)
    .flatMap((mark): WholeHuntCost[] => {
      const hunt = rangesOf(mark);
      if (dayCount(hunt) <= WHOLE_HUNT_DAYS) return [];
      const days = dayCount(intersectDays(future, hunt));
      return days > 0 ? [{ mark, days }] : [];
    })
    .sort((a, b) => b.days - a.days || a.mark.location_name.localeCompare(b.mark.location_name));
}

/** "You're Going on the whole hunt: Deer · Firearms, Nov 1 – Jan 1." */
export function wholeHuntText(mark: HuntMarkDto): string {
  return `You’re Going on the whole hunt: ${huntTitle(mark)}, ${daysSummary(rangesOf(mark))}.`;
}

/** The calendar's own keys, which the List doesn't take. */
const CALENDAR_KEYS = ['cal', 'period', 'on', 'events', 'mine', 'page', 'include_undated'] as const;

/**
 * The List for one set: its dates (a set that has begun starts today) with the search's animal and
 * other filters, without the calendar's own keys.
 */
export function freeListSearch(search: SearchState, range: DayRange, today: string): SearchState {
  const rest: Record<string, unknown> = { ...search };
  for (const key of CALENDAR_KEYS) rest[key] = undefined;
  return compactSearch<SearchState>({
    ...(rest as SearchState),
    view: 'list',
    when: 'dates',
    start_date: range.from < today ? today : range.from,
    end_date: range.to,
  });
}

/** The Going hunts booking a day: their places, for the day's spoken name. */
export function bookedOn(marks: readonly HuntMarkDto[], season: number, day: string): string[] {
  return marks
    .filter((m) => m.status === 'going' && m.season_start_year === season && holds(rangesOf(m), day))
    .map((m) => m.location_name);
}

/** A day button's spoken name, starting with what it shows: "Thu 24 Dec: free", "…: booked, Mayhaw WMA". */
export function dayPickName(day: string, state: { free: boolean; booked: readonly string[]; first: boolean }): string {
  const shown = dayjs(day).format('ddd D MMM');
  if (state.first) return `${shown}: first free day, pick your last`;
  if (state.free) return `${shown}: free`;
  if (state.booked.length > 0) return `${shown}: booked, ${state.booked.join(', ')}`;
  return `${shown}: not marked`;
}

/** What a screen reader hears after the second tap: "Free December 24 to January 3, 129 hunts". */
export function savedAnnouncement(range: DayRange, count: number | undefined): string {
  const day = (d: string): string => dayjs(d).format('MMMM D');
  const days = range.from === range.to ? day(range.from) : `${day(range.from)} to ${day(range.to)}`;
  const hunts = huntsLabel(count);
  return hunts === null ? `Free ${days}` : `Free ${days}, ${hunts}`;
}

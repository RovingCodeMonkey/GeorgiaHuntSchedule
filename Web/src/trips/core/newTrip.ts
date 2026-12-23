/**
 * New trip (pure): what can go in it (Going hunts that haven't ended, and free days not booked by a Going hunt),
 * and the name and dates that follow what is ticked.
 */
import { intersectDays, normalizeDays, subtractDays, type DayRange } from '@ga-hunts/api/days';
import { MAX_TRIP_DAYS, tripName } from '@ga-hunts/api/trips';
import dayjs from 'dayjs';
import { rangeKey } from '../../calendar/free';
import { rangesOf } from '../../calendar/mine';
import { countLabel } from '../../search/format';
import type { FriendMarksResponse, TripsResponse, TripSummaryDto } from '@ga-hunts/api/rpc';
import type { HuntMarkDto } from '../../marks/marks';

export { MAX_TRIP_DAYS, tripName };

/** A Going hunt that can go in a trip, with the days the user is going. */
export interface TripHuntChoice {
  readonly mark: HuntMarkDto;
  /**
   * The user's days on it from today on (the whole hunt when the mark has none), so a hunt under way starts the trip
   * today; empty when DNR published no dates.
   */
  readonly days: readonly DayRange[];
}

/** The user's Going hunts whose days haven't all gone by, soonest first. */
export function goingHunts(marks: readonly HuntMarkDto[], today: string): TripHuntChoice[] {
  const ahead = [{ from: today, to: '9999-12-31' }];
  return marks
    .filter((m) => m.status === 'going')
    .flatMap((mark) => {
      const all = normalizeDays(rangesOf(mark));
      const days = intersectDays(all, ahead);
      // Undated hunts stay (nothing to go by); dated ones only while a day is left.
      return all.length === 0 || days.length > 0 ? [{ mark, days }] : [];
    })
    .sort(
      (a, b) => (a.days[0]?.from ?? '9999').localeCompare(b.days[0]?.from ?? '9999') || a.mark.hunt_id - b.mark.hunt_id,
    );
}

/** The days the user's Going hunts book (each mark's days, else the whole hunt). */
export function bookedByGoing(marks: readonly HuntMarkDto[]): DayRange[] {
  return normalizeDays(marks.filter((m) => m.status === 'going').flatMap((m) => rangesOf(m)));
}

/** The user's free days from today on, less the days their Going hunts book: one set per run of days. */
export function freeSets(saved: readonly DayRange[], booked: readonly DayRange[], today: string): DayRange[] {
  return subtractDays(intersectDays(saved, [{ from: today, to: '9999-12-31' }]), booked);
}

/** The trip's dates from what is ticked: the first day to the last; null with nothing dated ticked. */
export function datesFrom(ranges: readonly DayRange[]): DayRange | null {
  const merged = normalizeDays(ranges);
  const first = merged[0];
  const last = merged.at(-1);
  return first && last ? { from: first.from, to: last.to } : null;
}

/** How many days the dates cover. */
export function datesLength(dates: DayRange): number {
  return dayjs(dates.to).diff(dayjs(dates.from), 'day') + 1;
}

/** Why the dates can't make a trip ("A trip can be at most 60 days…"), or null when they can. */
export function datesProblem(dates: DayRange | null): string | null {
  if (!dates) return 'Pick the trip’s dates.';
  if (datesLength(dates) > MAX_TRIP_DAYS) {
    return `A trip can be at most ${String(MAX_TRIP_DAYS)} days. Change the days of a long hunt, or the dates.`;
  }
  return null;
}

/** Whether a friend is going on the ticked hunts too: "going", "going on both hunts", "going on 1 hunt"; else null. */
export function friendGoing(
  friendId: string,
  hunts: readonly number[],
  marks: FriendMarksResponse['marks'],
): string | null {
  const on = hunts.filter((id) =>
    marks.some((m) => m.user_id === friendId && m.hunt_id === id && m.status === 'going'),
  ).length;
  if (on === 0) return null;
  if (hunts.length === 1) return 'going';
  if (on < hunts.length) return `going on ${countLabel(on, 'hunt')}`;
  return on === 2 ? 'going on both hunts' : `going on all ${String(on)} hunts`;
}

/** The user's trips a hunt can go on: not over, on some of its days (any, when it has none published), and without it. */
export function tripsForHunt(
  trips: Pick<TripsResponse, 'now' | 'coming'>,
  huntId: number,
  days: readonly DayRange[],
): TripSummaryDto[] {
  return [...trips.now, ...trips.coming].filter(
    (t) =>
      !t.hunt_ids.includes(huntId) &&
      (days.length === 0 || intersectDays(days, [{ from: t.from, to: t.to }]).length > 0),
  );
}

/** The trips not over that this user and a friend are both on (going, or invited). */
export function sharedTrips(trips: TripsResponse, friendId: string): TripSummaryDto[] {
  return [...trips.now, ...trips.invites, ...trips.coming].filter((t) =>
    [...t.people, ...t.waiting].some((p) => p.id === friendId),
  );
}

/** What is ticked: hunts by id, and free sets by `rangeKey` with the days picked in each (null: all of it). */
export interface TripPicks {
  readonly hunts: readonly number[];
  readonly free: Readonly<Record<string, readonly DayRange[] | null>>;
}

export const NO_PICKS: TripPicks = { hunts: [], free: {} };

/** The days the picks cover: each ticked hunt's days and each ticked free set's days. */
export function pickedRanges(
  picks: TripPicks,
  hunts: readonly TripHuntChoice[],
  free: readonly DayRange[],
): DayRange[] {
  return normalizeDays([
    ...hunts.filter((h) => picks.hunts.includes(h.mark.hunt_id)).flatMap((h) => h.days),
    ...free.flatMap((set) => {
      const key = rangeKey(set);
      if (!(key in picks.free)) return [];
      return picks.free[key] ?? [set];
    }),
  ]);
}

/**
 * My hunts (pure): the signed-in user's Interested and Going hunts on the calendar, one bar per hunt
 * and range of days. The search's filters don't apply; only the hunt year and the Both / Going /
 * Interested choice do, so a forgotten filter can't hide a planned hunt.
 */
import { STATEWIDE_LOCATION_TYPES } from '@ga-hunts/api/vocabulary';
import dayjs from 'dayjs';
import type { AnimalIconKey } from '../api/client';
import { daysSummary, type DayRange } from '../marks/days';
import { MARK_LABELS, type HuntMarkDto } from '../marks/marks';
import { countLabel, isUnspecifiedWeapon } from '../search/format';
import type { MineChoice, SearchState } from '../search/schema';
import { compactSearch } from '../search/url';
import type { FriendHunt } from './highlights';
import { spanTitle } from './spans';
import type { CalendarRange } from './window';

/** One bar: a hunt's days (the mark's range, or the whole hunt) inside the days shown. */
export interface MyBar {
  readonly mark: HuntMarkDto;
  /** The bar's first and last day inside the days shown. */
  readonly from: string;
  readonly to: string;
  /** The range starts (`opens`) or ends (`closes`) inside the days shown: that end is rounded. */
  readonly opens: boolean;
  readonly closes: boolean;
  /** The whole range, beyond the days shown: one of the mark's ranges, or the hunt's dates. */
  readonly range: DayRange;
  /** The user picked days (the bar is one of their ranges), rather than the whole hunt. */
  readonly daysSet: boolean;
}

// Ignored marks are never plans: My hunts shows Going and Interested only.
const statusPasses = (mark: HuntMarkDto, show: MineChoice | undefined): boolean =>
  show === undefined ? mark.status !== 'ignored' : mark.status === show;

/** The user's marks in the hunt year that pass the choice (absent = both; never Ignored). */
export function myMarks(marks: readonly HuntMarkDto[], season: number, show: MineChoice | undefined): HuntMarkDto[] {
  return marks.filter((m) => m.season_start_year === season && statusPasses(m, show));
}

/** The ranges a mark puts on the calendar: its days, else the whole hunt; none while the hunt has no dates. */
export function rangesOf(mark: Pick<HuntMarkDto, 'days' | 'start_date' | 'end_date'>): readonly DayRange[] {
  if (mark.days !== null) return mark.days;
  if (mark.start_date === null) return [];
  return [{ from: mark.start_date, to: mark.end_date ?? mark.start_date }];
}

const byTitle = (m: HuntMarkDto): string => `${spanTitle(m)} ${m.location_name}`;

/**
 * Every bar in the days shown (a week), sorted by first day, then title and place. A mark with
 * days gives a bar per range that reaches the week; one without, a bar for the hunt's dates.
 */
export function myBars(
  marks: readonly HuntMarkDto[],
  season: number,
  show: MineChoice | undefined,
  range: Pick<CalendarRange, 'from' | 'to'>,
): MyBar[] {
  const bars: MyBar[] = [];
  for (const mark of myMarks(marks, season, show)) {
    for (const r of rangesOf(mark)) {
      if (r.to < range.from || r.from > range.to) continue;
      bars.push({
        mark,
        from: r.from < range.from ? range.from : r.from,
        to: r.to > range.to ? range.to : r.to,
        opens: r.from >= range.from,
        closes: r.to <= range.to,
        range: r,
        daysSet: mark.days !== null,
      });
    }
  }
  return bars.sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      byTitle(a.mark).localeCompare(byTitle(b.mark)) ||
      a.mark.hunt_id - b.mark.hunt_id ||
      a.range.from.localeCompare(b.range.from),
  );
}

/** A friend's Going hunt on a hunt the user hasn't planned, inside the days shown. */
export interface FriendBar {
  readonly friendHunt: FriendHunt;
  readonly from: string;
  readonly to: string;
  readonly opens: boolean;
  readonly closes: boolean;
  /** The friend's whole range: one of their ranges, or the hunt's dates. */
  readonly range: DayRange;
}

/**
 * Friends' Going hunts in the days shown, on hunts the user has no Going or Interested mark on (those
 * show on the user's own bar as "w/ Sam"), sorted by first day, then friend and place.
 */
export function friendBars(
  friendHunts: readonly FriendHunt[],
  marks: readonly HuntMarkDto[],
  range: Pick<CalendarRange, 'from' | 'to'>,
): FriendBar[] {
  const planned = new Set(marks.filter((m) => m.status !== 'ignored').map((m) => m.hunt_id));
  const bars: FriendBar[] = [];
  for (const friendHunt of friendHunts) {
    if (friendHunt.mark.status !== 'going' || planned.has(friendHunt.mark.hunt_id)) continue;
    for (const r of rangesOf(friendHunt.mark)) {
      if (r.to < range.from || r.from > range.to) continue;
      bars.push({
        friendHunt,
        from: r.from < range.from ? range.from : r.from,
        to: r.to > range.to ? range.to : r.to,
        opens: r.from >= range.from,
        closes: r.to <= range.to,
        range: r,
      });
    }
  }
  return bars.sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      a.friendHunt.friend.name.localeCompare(b.friendHunt.friend.name) ||
      a.friendHunt.mark.location_name.localeCompare(b.friendHunt.mark.location_name) ||
      a.friendHunt.mark.hunt_id - b.friendHunt.mark.hunt_id,
  );
}

/** The line under a friend's bar's name (the place): "Cy · Archery · their days Nov 7–9". */
export function friendBarDetail(bar: FriendBar): string {
  const { mark, friend } = bar.friendHunt;
  const weapon = spanTitle(mark) === mark.animal ? [] : [mark.weapon_type];
  const days = mark.days === null ? [] : [`their days ${daysSummary([bar.range])}`];
  return [friend.name, ...weapon, ...days].join(' · ');
}

/** For screen readers: "Join Cy's hunt: Deer · Archery at Piedmont NWR, Saturday, Nov 7 to Monday, Nov 9". */
export function friendBarAccessibleName(bar: FriendBar): string {
  const day = (d: string): string => dayjs(d).format('dddd, MMM D');
  const { mark, friend } = bar.friendHunt;
  const days = bar.from === bar.to ? day(bar.from) : `${day(bar.from)} to ${day(bar.to)}`;
  return `Join ${friend.name}’s hunt: ${spanTitle(mark)} at ${mark.location_name}, ${days}`;
}

/** The first day after `after` that a marked hunt (or one of its ranges) starts on; null when none. */
export function nextPlanned(
  marks: readonly HuntMarkDto[],
  season: number,
  show: MineChoice | undefined,
  after: string,
): string | null {
  let next: string | null = null;
  for (const mark of myMarks(marks, season, show)) {
    for (const r of rangesOf(mark)) {
      if (r.from > after && (next === null || r.from < next)) next = r.from;
    }
  }
  return next;
}

/** How many marked hunts of the hunt year (passing the choice) have no published dates: not on the calendar. */
export function undatedCount(marks: readonly HuntMarkDto[], season: number, show: MineChoice | undefined): number {
  return myMarks(marks, season, show).filter((m) => m.start_date === null).length;
}

/** One animal's bars, under its heading. */
export interface MySection {
  readonly animal: string;
  readonly icon: AnimalIconKey;
  readonly bars: readonly MyBar[];
}

/** Bars under a heading per animal, the animals in the order their first bar comes. */
export function myBarsByAnimal(bars: readonly MyBar[]): MySection[] {
  const sections = new Map<string, { icon: AnimalIconKey; bars: MyBar[] }>();
  for (const bar of bars) {
    const section = sections.get(bar.mark.animal) ?? { icon: bar.mark.icon, bars: [] };
    section.bars.push(bar);
    sections.set(bar.mark.animal, section);
  }
  return [...sections].map(([animal, s]) => ({ animal, icon: s.icon, bars: s.bars }));
}

const shortDate = (day: string): string => dayjs(day).format('MMM D');

/** Where the bar's range really runs: "your days Sep 12–16", or the hunt's "since Sep 12" / "until Oct 16". */
export function myBarEnds(bar: MyBar): string[] {
  if (bar.daysSet) return [`your days ${daysSummary([bar.range])}`];
  return [
    ...(bar.opens ? [] : [`since ${shortDate(bar.range.from)}`]),
    ...(bar.closes ? [] : [`until ${shortDate(bar.range.to)}`]),
  ];
}

/**
 * The line under the bar's name (its animal heading says the animal; the bar says Going or
 * Interested): the weapon, then where the range runs: "Archery · your days Sep 12–16",
 * "Archery · until Oct 16", or just the days when the booklet names no weapon.
 */
export function myBarDetail(bar: MyBar): string {
  const title = spanTitle(bar.mark);
  const weapon = title === bar.mark.animal ? [] : [bar.mark.weapon_type];
  return [...weapon, ...myBarEnds(bar)].join(' · ');
}

/**
 * Everything the bar draws, for screen readers (the day header is hidden from them): "Deer · Archery
 * at Allatoona WMA, Going, Saturday, Sep 12 to Wednesday, Sep 16, your days Sep 12–16".
 */
export function myBarAccessibleName(bar: MyBar): string {
  const day = (d: string): string => dayjs(d).format('dddd, MMM D');
  const days = bar.from === bar.to ? day(bar.from) : `${day(bar.from)} to ${day(bar.to)}`;
  return [
    `${spanTitle(bar.mark)} at ${bar.mark.location_name}`,
    MARK_LABELS[bar.mark.status],
    days,
    ...myBarEnds(bar),
  ].join(', ');
}

/** A bar's key (focus after a save, the open small calendar): `hunt id|first day of its range`. */
export function planBarKey(bar: Pick<MyBar, 'mark' | 'range'>): string {
  return `${String(bar.mark.hunt_id)}|${bar.range.from}`;
}

/** Where a bar leads: its area page's Seasons tab, or, for a hunt without a public land, the List. */
export type MyBarLink =
  | { readonly kind: 'area'; readonly publicLandId: number; readonly name: string; readonly season: number }
  | { readonly kind: 'list'; readonly search: SearchState };

/**
 * A bar's link. A hunt at a public land opens the area page on its hunt year; any other (statewide,
 * zone) opens the List for its place, animal and weapon on the bar's whole range, on its own side.
 */
export function myBarLink(bar: MyBar): MyBarLink {
  const { mark } = bar;
  if (mark.public_land_id !== null) {
    const { public_land_id: publicLandId, location_name: name, season_start_year: season } = mark;
    return { kind: 'area', publicLandId, name, season };
  }
  const statewide = (STATEWIDE_LOCATION_TYPES as readonly string[]).includes(mark.location_type);
  return {
    kind: 'list',
    search: compactSearch<SearchState>({
      view: 'list',
      scope: statewide ? 'statewide' : undefined,
      season: mark.season_start_year,
      when: 'dates',
      start_date: bar.range.from,
      end_date: bar.range.to,
      animal: [mark.animal],
      weapon: isUnspecifiedWeapon(mark.weapon_type) ? undefined : [mark.weapon_type],
      location_name: [mark.location_name],
    }),
  };
}

/** "2 marked hunts have no dates yet" (they can't be drawn); null for none. */
export function undatedNote(count: number): string | null {
  if (count === 0) return null;
  return `${countLabel(count, 'marked hunt')} ${count === 1 ? 'has' : 'have'} no dates yet.`;
}

/** The empty My hunts title: "No Going or Interested hunts in this hunt year" (or only the one chosen). */
export function mineEmptyTitle(show: MineChoice | undefined): string {
  const which = show === undefined ? 'Going or Interested' : MARK_LABELS[show];
  return `No ${which} hunts in this hunt year`;
}

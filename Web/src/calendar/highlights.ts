/**
 * The user's own plans and their friends' on the calendar (pure): which bars hold a hunt the user or
 * a friend marked, what each day holds, Going hunts that clash, friends' hunts to join, and the
 * season's summary. Everything here is personal: it is computed in the browser from the user's
 * marks and their friends' shared marks, never sent anywhere.
 */
import type { FriendDto, FriendMarkDto, FriendMarksResponse } from '@ga-hunts/api/rpc';
import type { CalendarSpanDto } from '../api/client';
import { daysOf, rangesOf, type DayRange } from '../marks/days';
import type { HuntMarkDto } from '../marks/marks';
import { markSpan } from './conflicts';

/** Whose hunts the calendar shows: every friend's, none, or one friend's (their user id). */
export type FriendsShown = 'all' | 'off' | (string & {});

/** A friend's mark, with the friend. */
export interface FriendHunt {
  readonly friend: FriendDto;
  readonly mark: FriendMarkDto;
}

/** The fields a hunt's mark carries that place it on the calendar. */
type Placed = Pick<HuntMarkDto, 'animal' | 'weapon_type' | 'location_name' | 'start_date' | 'end_date' | 'days'>;

const byName = (a: FriendDto, b: FriendDto): number => a.name.localeCompare(b.name);

/** Friends' marks with their friend, keeping only the friends shown. */
export function friendHuntsOf(response: FriendMarksResponse | undefined, shown: FriendsShown): FriendHunt[] {
  if (!response || shown === 'off') return [];
  const people = new Map(response.friends.map((f) => [f.id, f]));
  const friendHunts: FriendHunt[] = [];
  for (const mark of response.marks) {
    if (shown !== 'all' && mark.user_id !== shown) continue;
    const friend = people.get(mark.user_id);
    if (friend) friendHunts.push({ friend, mark });
  }
  return friendHunts;
}

const touches = (ranges: readonly DayRange[], from: string, to: string): boolean =>
  ranges.some((r) => r.from <= to && r.to >= from);

/** Whether a plan (its own days, else the whole hunt) covers any day from `from` to `to`. */
export function plannedWithin(
  mark: Pick<HuntMarkDto, 'days' | 'start_date' | 'end_date'>,
  from: string,
  to: string,
): boolean {
  return touches(markSpan(mark) ?? [], from, to);
}

/**
 * Whether a hunt is one of a bar's: its animal (or one of its group's), weapon and one of its areas,
 * and dates that put it on this bar (opening on the bar's first day when the bar opens, else open
 * before it; closing on its last day when the bar closes, else after it).
 */
export function inSpan(
  span: Pick<
    CalendarSpanDto,
    'animal' | 'group' | 'animals' | 'weapon_type' | 'names' | 'from' | 'to' | 'opens' | 'closes'
  >,
  hunt: Omit<Placed, 'days'>,
): boolean {
  const { start_date: start, end_date: end } = hunt;
  if (start === null || end === null) return false;
  if (span.group === null ? hunt.animal !== span.animal : !span.animals.includes(hunt.animal)) return false;
  if (hunt.weapon_type !== span.weapon_type || !span.names.includes(hunt.location_name)) return false;
  if (span.opens ? start !== span.from : start >= span.from) return false;
  return span.closes ? end === span.to : end > span.to;
}

/** A bar's plans: the user's own mark among its hunts, and friends with plans on them. */
export interface SpanHighlight {
  readonly going: boolean;
  readonly interested: boolean;
  readonly friends: readonly FriendDto[];
}

/** What a bar holds of the user's plans and their friends', on the bar's days; null for nothing. */
export function spanHighlight(
  span: CalendarSpanDto,
  marks: readonly HuntMarkDto[],
  friendHunts: readonly FriendHunt[],
): SpanHighlight | null {
  const on = (m: Placed): boolean => inSpan(span, m) && plannedWithin(m, span.from, span.to);
  const mine = marks.filter((m) => m.status !== 'ignored' && on(m));
  const friends = new Map<string, FriendDto>();
  for (const t of friendHunts) if (on(t.mark)) friends.set(t.friend.id, t.friend);
  const going = mine.some((m) => m.status === 'going');
  const interested = mine.some((m) => m.status === 'interested');
  if (!going && !interested && friends.size === 0) return null;
  return { going, interested, friends: [...friends.values()].sort(byName) };
}

/** "Sam", "Sam, Lee", "Sam, Lee +2". */
export function namesLabel(friends: readonly FriendDto[], max = 2): string {
  const shown = friends.slice(0, max).map((f) => f.name);
  const more = friends.length - shown.length;
  return more > 0 ? `${shown.join(', ')} +${String(more)}` : shown.join(', ');
}

/** The bar's plans, for screen readers: "you're going; friends: Sam, Lee". */
export function highlightSentence(h: SpanHighlight): string {
  return [
    ...(h.going ? ["you're going"] : h.interested ? ['on your shortlist'] : []),
    ...(h.friends.length > 0 ? [`friends: ${namesLabel(h.friends, h.friends.length)}`] : []),
  ].join('; ');
}

/** One day's plans: the user's Going and Interested hunts, and friends' hunts. */
export interface DayPlans {
  readonly going: readonly HuntMarkDto[];
  readonly interested: readonly HuntMarkDto[];
  readonly friends: readonly FriendHunt[];
}

export const NO_PLANS: DayPlans = { going: [], interested: [], friends: [] };

/** Each day's plans (days with none are left out). */
export function plansByDay(
  days: readonly string[],
  marks: readonly HuntMarkDto[],
  friendHunts: readonly FriendHunt[],
): ReadonlyMap<string, DayPlans> {
  const shown = new Set(days);
  const out = new Map<string, { going: HuntMarkDto[]; interested: HuntMarkDto[]; friends: FriendHunt[] }>();
  const entry = (day: string): { going: HuntMarkDto[]; interested: HuntMarkDto[]; friends: FriendHunt[] } => {
    let e = out.get(day);
    if (!e) {
      e = { going: [], interested: [], friends: [] };
      out.set(day, e);
    }
    return e;
  };
  for (const mark of marks) {
    if (mark.status === 'ignored') continue;
    for (const day of daysOf(markSpan(mark) ?? [])) if (shown.has(day)) entry(day)[mark.status].push(mark);
  }
  for (const friendHunt of friendHunts) {
    for (const day of daysOf(markSpan(friendHunt.mark) ?? [])) if (shown.has(day)) entry(day).friends.push(friendHunt);
  }
  return out;
}

/** Friends on a day's hunts, each once, by name. */
export function dayFriends(plans: DayPlans): FriendDto[] {
  return [...new Map(plans.friends.map((t) => [t.friend.id, t.friend])).values()].sort(byName);
}

/** Two Going hunts sharing days. */
export interface Conflict {
  readonly first: HuntMarkDto;
  readonly second: HuntMarkDto;
  /** The shared days, merged. */
  readonly days: readonly DayRange[];
}

/** Every pair of Going hunts that share days, soonest first. */
export function conflicts(marks: readonly HuntMarkDto[]): Conflict[] {
  const going = marks.filter((m) => m.status === 'going');
  const out: Conflict[] = [];
  for (const [i, a] of going.entries()) {
    const own = new Set(daysOf(markSpan(a) ?? []));
    for (const b of going.slice(i + 1)) {
      const shared = daysOf(markSpan(b) ?? []).filter((d) => own.has(d));
      if (shared.length === 0) continue;
      const [first, second] = (a.start_date ?? '') <= (b.start_date ?? '') ? [a, b] : [b, a];
      out.push({ first, second, days: rangesOf(shared) });
    }
  }
  return out.sort((x, y) => (x.days[0]?.from ?? '').localeCompare(y.days[0]?.from ?? ''));
}

/** Hunt ids of Going hunts that clash with another on any day. */
export function conflicted(list: readonly Conflict[]): ReadonlySet<number> {
  return new Set(list.flatMap((c) => [c.first.hunt_id, c.second.hunt_id]));
}

/** Friends Going on the same hunt as the user's mark, on some of the same days. */
export function companions(mark: HuntMarkDto, friendHunts: readonly FriendHunt[]): FriendDto[] {
  const mine = markSpan(mark) ?? [];
  const found = new Map<string, FriendDto>();
  for (const t of friendHunts) {
    if (t.mark.hunt_id !== mark.hunt_id || t.mark.status !== 'going') continue;
    const theirs = markSpan(t.mark) ?? [];
    if (theirs.some((r) => touches(mine, r.from, r.to))) found.set(t.friend.id, t.friend);
  }
  return [...found.values()].sort(byName);
}

/**
 * Friends' Going hunts the user could join: dated hunts the user isn't Going on themself, soonest
 * first, then by friend.
 */
export function joinableHunts(friendHunts: readonly FriendHunt[], marks: readonly HuntMarkDto[]): FriendHunt[] {
  const going = new Set(marks.filter((m) => m.status === 'going').map((m) => m.hunt_id));
  return friendHunts
    .filter((t) => t.mark.status === 'going' && t.mark.start_date !== null && !going.has(t.mark.hunt_id))
    .sort(
      (a, b) =>
        (markSpan(a.mark)?.[0]?.from ?? '').localeCompare(markSpan(b.mark)?.[0]?.from ?? '') ||
        a.friend.name.localeCompare(b.friend.name),
    );
}

/** The season at a glance. */
export interface SeasonSummary {
  /** Going hunts. */
  readonly going: number;
  /** Days booked on Going hunts (a day on two hunts counts once). */
  readonly days: number;
  /** Going hunts with a friend going too. */
  readonly withFriends: number;
  /** Interested hunts. */
  readonly shortlisted: number;
}

export function seasonSummary(marks: readonly HuntMarkDto[], friendHunts: readonly FriendHunt[]): SeasonSummary {
  const going = marks.filter((m) => m.status === 'going');
  return {
    going: going.length,
    days: new Set(going.flatMap((m) => daysOf(markSpan(m) ?? []))).size,
    withFriends: going.filter((m) => companions(m, friendHunts).length > 0).length,
    shortlisted: marks.filter((m) => m.status === 'interested').length,
  };
}

/** A month on the rail: the user's plans and friends' hunts touching it. */
export interface MonthPlans {
  readonly going: number;
  readonly interested: number;
  readonly friends: number;
}

/** Going and Interested hunts, and friends' hunts, with days in the month (`YYYY-MM`). */
export function monthPlans(
  month: string,
  marks: readonly HuntMarkDto[],
  friendHunts: readonly FriendHunt[],
): MonthPlans {
  const from = `${month}-01`;
  const to = `${month}-31`;
  const mine = marks.filter((m) => m.status !== 'ignored' && plannedWithin(m, from, to));
  return {
    going: mine.filter((m) => m.status === 'going').length,
    interested: mine.filter((m) => m.status === 'interested').length,
    friends: friendHunts.filter((t) => plannedWithin(t.mark, from, to)).length,
  };
}

/** The first day in the month (`YYYY-MM`) that one of the user's plans covers; null for none. */
export function firstPlannedDay(month: string, marks: readonly HuntMarkDto[]): string | null {
  let first: string | null = null;
  for (const mark of marks) {
    if (mark.status === 'ignored') continue;
    for (const r of markSpan(mark) ?? []) {
      const start =
        r.from.slice(0, 7) === month ? r.from : r.from < `${month}-01` && r.to >= `${month}-01` ? `${month}-01` : null;
      if (start !== null && (first === null || start < first)) first = start;
    }
  }
  return first;
}

/** Friends' marks per hunt: pure helpers for the bubbles on cards, table rows and the area page. */
import type { FriendDto, FriendMarksResponse } from '@ga-hunts/api/rpc';
import { daysSummary, type DayRange } from '../marks/days';

export type { FriendDto, FriendMarksResponse };

/** A friend on one hunt, with the days they marked (null: the whole hunt). */
export interface FriendOnHunt {
  readonly friend: FriendDto;
  readonly days: readonly DayRange[] | null;
}

/** Who is going and who is interested, each sorted by name. */
export interface FriendsOnHunt {
  readonly going: readonly FriendOnHunt[];
  readonly interested: readonly FriendOnHunt[];
}

/**
 * Friends on several hunts as one (a cluster card): each friend once, Going when going on any of
 * them (with those days), else Interested; null when none.
 */
export function mergeFriendsOnHunts(list: readonly (FriendsOnHunt | null)[]): FriendsOnHunt | null {
  const present = list.filter((on): on is FriendsOnHunt => on !== null);
  const [only] = present;
  if (only === undefined) return null;
  if (present.length === 1) return only;
  const going = new Map<string, FriendOnHunt>();
  const interested = new Map<string, FriendOnHunt>();
  for (const on of present) for (const e of on.going) if (!going.has(e.friend.id)) going.set(e.friend.id, e);
  for (const on of present) {
    for (const e of on.interested) {
      if (!going.has(e.friend.id) && !interested.has(e.friend.id)) interested.set(e.friend.id, e);
    }
  }
  const byName = (a: FriendOnHunt, b: FriendOnHunt): number => a.friend.name.localeCompare(b.friend.name);
  return { going: [...going.values()].sort(byName), interested: [...interested.values()].sort(byName) };
}

/** Hunt id → its friends; hunts nobody marked are left out. */
export function friendsByHunt(response: FriendMarksResponse): ReadonlyMap<number, FriendsOnHunt> {
  const people = new Map(response.friends.map((f) => [f.id, f]));
  const byHunt = new Map<number, { going: FriendOnHunt[]; interested: FriendOnHunt[] }>();
  for (const mark of response.marks) {
    const friend = people.get(mark.user_id);
    if (!friend) continue;
    let entry = byHunt.get(mark.hunt_id);
    if (!entry) {
      entry = { going: [], interested: [] };
      byHunt.set(mark.hunt_id, entry);
    }
    entry[mark.status].push({ friend, days: mark.days });
  }
  const byName = (a: FriendOnHunt, b: FriendOnHunt): number => a.friend.name.localeCompare(b.friend.name);
  for (const entry of byHunt.values()) {
    entry.going.sort(byName);
    entry.interested.sort(byName);
  }
  return byHunt;
}

/** "Sam · Oct 3–6", "Sam · Sep 12–16, 19–20 +1 more", or just "Sam" for the whole hunt. */
export function friendDaysLabel(entry: FriendOnHunt): string {
  return entry.days && entry.days.length > 0
    ? `${entry.friend.name} · ${daysSummary(entry.days, 2)}`
    : entry.friend.name;
}

/** "2 friends going: Sam, Lee. 1 friend interested: Jo." (the bubbles' accessible name). */
export function friendsOnHuntLabel(on: FriendsOnHunt): string {
  const part = (list: readonly FriendOnHunt[], what: string): string | null =>
    list.length === 0
      ? null
      : `${String(list.length)} ${list.length === 1 ? 'friend' : 'friends'} ${what}: ${list.map((e) => e.friend.name).join(', ')}.`;
  return [part(on.going, 'going'), part(on.interested, 'interested')].filter((p) => p !== null).join(' ');
}

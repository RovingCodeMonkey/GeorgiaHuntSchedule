import { describe, expect, it } from 'vitest';
import {
  companions,
  conflicted,
  conflicts,
  firstPlannedDay,
  friendHuntsOf,
  highlightSentence,
  inSpan,
  joinableHunts,
  monthPlans,
  namesLabel,
  plansByDay,
  seasonSummary,
  spanHighlight,
} from '../../src/calendar/highlights';
import { friendMark, huntMark } from '../msw/auth';
import { calendarSpan } from '../msw/calendar';

const sam = { id: 'u-sam', name: 'Sam', image: null };
const lee = { id: 'u-lee', name: 'Lee', image: null };
const jo = { id: 'u-jo', name: 'Jo', image: null };

// The deer archery bar opening Sat Sep 12 at 138 areas (Area 001 WMA …), running past the week.
const opening = calendarSpan();
const atArea = { location_name: 'Area 003 WMA' };

describe('calendar highlights', () => {
  it("keeps the shown friends' marks, with the friend", () => {
    const response = {
      friends: [sam, lee],
      marks: [friendMark({ user_id: sam.id }), friendMark({ user_id: lee.id, hunt_id: 2 })],
    };
    expect(friendHuntsOf(response, 'all').map((t) => t.friend.name)).toEqual(['Sam', 'Lee']);
    expect(friendHuntsOf(response, lee.id).map((t) => t.mark.hunt_id)).toEqual([2]);
    expect(friendHuntsOf(response, 'off')).toEqual([]);
    expect(friendHuntsOf(undefined, 'all')).toEqual([]);
  });

  it("finds a hunt among a bar's: animal, weapon, area and dates that make the bar", () => {
    const hunt = {
      animal: 'Deer',
      weapon_type: 'Archery',
      start_date: '2026-09-12',
      end_date: '2026-10-16',
      ...atArea,
    };
    expect(inSpan(opening, hunt)).toBe(true);
    expect(inSpan(opening, { ...hunt, weapon_type: 'Firearms' })).toBe(false);
    expect(inSpan(opening, { ...hunt, location_name: 'Elsewhere WMA' })).toBe(false);
    // Opening another day: another bar.
    expect(inSpan(opening, { ...hunt, start_date: '2026-09-13' })).toBe(false);
    // Closing inside the week: a bar that closes, not this one.
    expect(inSpan(opening, { ...hunt, end_date: '2026-09-12' })).toBe(false);
    expect(inSpan(opening, { ...hunt, start_date: null })).toBe(false);
    // A bar already open from before the week: hunts that opened earlier.
    const running = calendarSpan({ from: '2026-09-14', to: '2026-09-20', opens: false });
    expect(inSpan(running, { ...hunt, start_date: '2026-09-12' })).toBe(true);
    expect(inSpan(running, { ...hunt, start_date: '2026-09-14' })).toBe(false);
    // A picked group's bar holds any of its animals.
    const group = calendarSpan({ animal: 'Big game', group: 'big-game', animals: ['Bear', 'Deer'] });
    expect(inSpan(group, hunt)).toBe(true);
  });

  it("rings a bar with the user's marks and friends' plans on its days", () => {
    const going = huntMark({ ...atArea });
    const trip = { friend: sam, mark: friendMark({ user_id: sam.id, ...atArea }) };
    expect(spanHighlight(opening, [going], [trip])).toEqual({ going: true, interested: false, friends: [sam] });
    // Days elsewhere in the hunt: not on this bar.
    const later = huntMark({ ...atArea, days: [{ from: '2026-10-01', to: '2026-10-03' }] });
    expect(spanHighlight(opening, [later], [])).toBeNull();
    const shortlisted = huntMark({ ...atArea, status: 'interested' });
    const h = spanHighlight(opening, [shortlisted], []);
    expect(h).toEqual({ going: false, interested: true, friends: [] });
    expect(highlightSentence({ going: true, interested: false, friends: [lee, sam] })).toBe(
      "you're going; friends: Lee, Sam",
    );
    expect(namesLabel([jo, lee, sam])).toBe('Jo, Lee +1');
  });

  it('lists each day the plans on it', () => {
    const going = huntMark({ days: [{ from: '2026-09-12', to: '2026-09-13' }] });
    const other = huntMark({ hunt_id: 2, start_date: '2026-09-13', end_date: '2026-09-13' });
    const trip = {
      friend: sam,
      mark: friendMark({ user_id: sam.id, days: [{ from: '2026-09-13', to: '2026-09-13' }] }),
    };
    const days = plansByDay(['2026-09-12', '2026-09-13', '2026-09-14'], [going, other], [trip]);
    expect(days.get('2026-09-12')?.going).toEqual([going]);
    expect(days.get('2026-09-13')?.going).toEqual([going, other]);
    expect(days.get('2026-09-13')?.friends).toEqual([trip]);
    expect(days.has('2026-09-14')).toBe(false);
  });

  it('finds Going hunts that share days', () => {
    const a = huntMark({ days: [{ from: '2026-11-06', to: '2026-11-08' }] });
    const b = huntMark({ hunt_id: 2, location_name: 'Cohutta WMA', start_date: '2026-11-07', end_date: '2026-11-07' });
    const shortlisted = huntMark({
      hunt_id: 3,
      status: 'interested',
      start_date: '2026-11-07',
      end_date: '2026-11-07',
    });
    const list = conflicts([a, b, shortlisted]);
    expect(list).toEqual([{ first: a, second: b, days: [{ from: '2026-11-07', to: '2026-11-07' }] }]);
    expect([...conflicted(list)]).toEqual([1, 2]);
  });

  it("names friends going on the user's hunt on shared days, and trips the user can join", () => {
    const mine = huntMark({ days: [{ from: '2026-10-03', to: '2026-10-06' }] });
    const with_ = {
      friend: sam,
      mark: friendMark({ user_id: sam.id, days: [{ from: '2026-10-05', to: '2026-10-07' }] }),
    };
    const apart = {
      friend: lee,
      mark: friendMark({ user_id: lee.id, days: [{ from: '2026-10-10', to: '2026-10-11' }] }),
    };
    const elsewhere = { friend: jo, mark: friendMark({ user_id: jo.id, hunt_id: 9, start_date: '2026-11-01' }) };
    const interested = { friend: jo, mark: friendMark({ user_id: jo.id, hunt_id: 8, status: 'interested' }) };
    expect(companions(mine, [with_, apart, elsewhere])).toEqual([sam]);
    expect(joinableHunts([with_, elsewhere, interested], [mine])).toEqual([elsewhere]);
    expect(seasonSummary([mine, huntMark({ hunt_id: 4, status: 'interested' })], [with_])).toEqual({
      going: 1,
      days: 4,
      withFriends: 1,
      shortlisted: 1,
    });
  });

  it('counts plans per month for the rail, and finds the first planned day in a month', () => {
    const going = huntMark({ days: [{ from: '2026-10-30', to: '2026-11-02' }] });
    const trip = { friend: sam, mark: friendMark({ user_id: sam.id }) };
    expect(monthPlans('2026-11', [going], [trip])).toEqual({ going: 1, interested: 0, friends: 0 });
    expect(monthPlans('2026-09', [going], [trip])).toEqual({ going: 0, interested: 0, friends: 1 });
    expect(firstPlannedDay('2026-11', [going])).toBe('2026-11-01');
    expect(firstPlannedDay('2026-10', [going])).toBe('2026-10-30');
    expect(firstPlannedDay('2026-12', [going])).toBeNull();
  });
});

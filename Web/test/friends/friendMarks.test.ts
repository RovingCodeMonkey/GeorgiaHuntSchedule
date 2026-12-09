import { describe, expect, it } from 'vitest';
import { friendDaysLabel, friendsByHunt, friendsOnHuntLabel } from '../../src/friends/friendMarks';
import { markDays, markLabel } from '../../src/marks/marks';
import { daysLabel } from '../../src/search/format';
import { huntMark } from '../msw/auth';

const ann = { id: 'a', name: 'Ann Archer', image: null };
const bob = { id: 'b', name: 'Bob Bow', image: 'https://example.org/bob.png' };

describe('friends on a hunt', () => {
  it('groups friends’ marks by hunt, going and interested apart, by name', () => {
    const byHunt = friendsByHunt({
      friends: [bob, ann],
      marks: [
        { hunt_id: 1, user_id: 'b', status: 'going', days: null },
        { hunt_id: 1, user_id: 'a', status: 'going', days: [{ from: '2026-10-03', to: '2026-10-06' }] },
        { hunt_id: 2, user_id: 'a', status: 'interested', days: null },
        // A mark of someone not in `friends` is left out.
        { hunt_id: 3, user_id: 'x', status: 'going', days: null },
      ],
    });
    expect(byHunt.get(1)?.going.map((e) => e.friend.name)).toEqual(['Ann Archer', 'Bob Bow']);
    expect(byHunt.get(1)?.interested).toEqual([]);
    expect(byHunt.get(2)?.interested.map((e) => e.friend.id)).toEqual(['a']);
    expect(byHunt.has(3)).toBe(false);
  });

  it('names friends with their days, and says who is going and interested', () => {
    expect(friendDaysLabel({ friend: ann, days: [{ from: '2026-10-03', to: '2026-10-06' }] })).toBe(
      'Ann Archer · Oct 3–6',
    );
    expect(friendDaysLabel({ friend: bob, days: null })).toBe('Bob Bow');
    const batches = [
      { from: '2026-09-12', to: '2026-09-16' },
      { from: '2026-09-19', to: '2026-09-20' },
      { from: '2026-09-26', to: '2026-09-27' },
    ];
    expect(friendDaysLabel({ friend: bob, days: batches })).toBe('Bob Bow · Sep 12–16, 19–20 +1 more');
    expect(
      friendsOnHuntLabel({
        going: [{ friend: ann, days: null }],
        interested: [
          { friend: bob, days: null },
          { friend: ann, days: null },
        ],
      }),
    ).toBe('1 friend going: Ann Archer. 2 friends interested: Bob Bow, Ann Archer.');
    expect(friendsOnHuntLabel({ going: [], interested: [{ friend: bob, days: null }] })).toBe(
      '1 friend interested: Bob Bow.',
    );
  });
});

describe('mark days', () => {
  it('labels days inside a hunt without the year', () => {
    expect(daysLabel('2026-10-03', '2026-10-06')).toBe('Oct 3–6');
    expect(daysLabel('2026-09-28', '2026-10-03')).toBe('Sep 28 – Oct 3');
    expect(daysLabel('2026-10-03', '2026-10-03')).toBe('Oct 3');
    expect(daysLabel('2026-12-30', '2027-01-02')).toBe('Dec 30 – Jan 2');
  });

  it('reads a mark’s days and labels the mark', () => {
    expect(markDays(null)).toBeNull();
    expect(markDays(huntMark())).toBeNull();
    expect(markDays(huntMark({ days: [{ from: '2026-10-03', to: '2026-10-06' }] }))).toEqual([
      { from: '2026-10-03', to: '2026-10-06' },
    ]);
    expect(markLabel(huntMark())).toBe('Going');
    expect(markLabel(huntMark({ status: 'interested', days: [{ from: '2026-10-03', to: '2026-10-06' }] }))).toBe(
      'Interested · Oct 3–6',
    );
  });
});

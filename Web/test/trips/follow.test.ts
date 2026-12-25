/** What someone following from home reads: how the person is, and what to tell 911. */
import type { FollowDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import {
  followAreas,
  followAsTrip,
  followerAbout,
  followNow,
  followStops,
  followersTold,
  privateWords,
  tellWords,
} from '../../src/trips/core/follow';
import { DALE, followed, follower, late, place, SAM, samTrip, SEARCH } from '../msw/trips';

const at = (time: string): Date => new Date(`2026-12-${time}:00Z`);
const PM_4 = at('27T21:00');
const PM_7_40 = at('28T00:40');
const PM_9_40 = at('28T02:40');

type Status = NonNullable<FollowDto['status']>;
const now = ((): Status => {
  const { status } = followed();
  if (!status) throw new Error('Sam has checked in');
  return status;
})();
const withStatus = (over: Partial<Status>, rest: Partial<FollowDto> = {}): FollowDto =>
  followed({ status: { ...now, ...over }, ...rest });

describe('how they are', () => {
  it('while all is well: where, since when, back and home by when, and the vehicle', () => {
    expect(followNow(followed(), PM_4)).toEqual({
      tone: 'plain',
      title: 'At Food plot stand',
      lines: ['Since 2:48 PM · back by 6:30 PM', 'Home by Wed 8:00 PM', 'Vehicle at Gate 4'],
      last: null,
    });
    expect(followNow(followed({ status: null, home_by: null }), PM_4)).toMatchObject({
      title: 'Sam hasn’t checked in yet',
      lines: [],
    });
  });

  it('an hour late: what they said, that we asked, and when this follower is told', () => {
    const overdue = withStatus({ late: late() }, { tells_at: '2026-12-28T02:30:00.000Z' });
    const words = followNow(overdue, PM_7_40);
    expect(words).toMatchObject({
      tone: 'overdue',
      title: 'Sam is overdue',
      last: { title: 'Last check-in: Food plot stand' },
    });
    expect(words.lines[0]).toBe(
      'Sam expected to be back at Camp, site 14 by 6:30 PM and hasn’t checked in. We’ve asked Sam twice. If there’s still no answer at 9:30 PM, we’ll tell you.',
    );
    // Nobody is promised an email who gets none.
    expect(followNow({ ...overdue, gets_notices: false }, PM_7_40).lines[0]).toContain(
      'at 9:30 PM, this page will say so.',
    );
  });

  it('three hours late: how long, and where the phone was', () => {
    const words = followNow(withStatus({ late: late(SEARCH) }), PM_9_40);
    expect(words.tone).toBe('told');
    expect(words.title).toBe('Sam is 3 hours overdue');
    expect(words.lines[0]).toContain('We asked Sam at 6:30 PM and 7:30 PM and got no answer.');
    expect(words.last?.about).toContain('red dot on the map');
    // Their phone came home, and still nobody heard from them.
    const phone = late(SEARCH, { phone_home_at: '2026-12-28T02:35:00.000Z' });
    expect(followNow(withStatus({ late: phone }), PM_9_40).lines[1]).toBe(
      'Sam’s phone got home at 9:35 PM, but nobody has heard from Sam. Try the steps below first.',
    );
  });

  it('home safe, and who said so', () => {
    const home = withStatus({ state: 'home', place: null, since: '2026-12-31T00:21:00.000Z', back_by: null });
    expect(followNow(home, at('31T00:30'))).toEqual({
      tone: 'home',
      title: 'Sam is home safe',
      lines: ['Since 7:21 PM today (Wed, Dec 30).'],
      last: null,
    });
    const heard = { by: null, name: 'Someone on the trip', at: '2026-12-31T00:21:00.000Z' };
    const said = followed({ status: home.status && { ...home.status, heard } });
    expect(followNow(said, at('31T00:30')).lines[1]).toBe('Someone on the trip said so.');
    const byPhone = followed({ status: home.status && { ...home.status, by_phone: true } });
    expect(followNow(byPhone, at('31T00:30')).lines[1]).toBe('Sam’s phone noticed it by itself.');
    expect(followNow(withStatus({ state: 'not_going', place: null }), PM_4).title).toBe('Sam didn’t go');
  });
});

describe('what to tell 911', () => {
  const read = (follow: FollowDto, when = PM_7_40): string[] => {
    const { last, vehicle } = tellWords(follow, when);
    return [last, vehicle].map((s) => (s ? s.before + s.strong + s.after : ''));
  };

  it('the county, the last place with its coordinates, and the vehicle', () => {
    expect(tellWords(followed(), PM_7_40).county).toBe('Seminole County, Georgia');
    expect(read(followed())).toEqual([
      'Sam was last at Food plot stand, 30.77800, -84.90900, in Lake Seminole WMA, at 2:48 PM.',
      'The vehicle: White Ford F-150, tag ABC 1234, last at Gate 4, 30.77650, -84.89650.',
    ]);
  });

  it('where the phone was comes before where they said they were', () => {
    expect(read(withStatus({ late: late(SEARCH) }), PM_9_40)[0]).toBe(
      'Sam’s phone was last at 30.76120, -84.87010 at 2:48 PM, in Lake Seminole WMA.',
    );
    // On the way there, the area is where they were going, not where the phone was.
    expect(read(withStatus({ state: 'leaving', late: late(SEARCH) }), PM_9_40)[0]).toBe(
      'Sam’s phone was last at 30.76120, -84.87010 at 2:48 PM.',
    );
  });

  it('a general area is said as one, and someone on the way is not said to be there', () => {
    const plans = followed().plans.map((p) =>
      p.id === 12 && p.spot ? { ...p, spot: { ...p.spot, radius_m: 805 } } : p,
    );
    expect(read(followed({ plans }))[0]).toContain('Food plot stand, within ½ mile of 30.77800, -84.90900');
    expect(read(withStatus({ state: 'leaving', place: place('Camp, site 14', 10) }))[0]).toBe(
      'Sam was last on the way to Camp, site 14, 30.75000, -84.85000, at 2:48 PM.',
    );
  });

  it('makes nothing up', () => {
    const none = followed({ status: null, contact: { phone: '', vehicle: '', tag: '' }, counties: [] });
    expect(tellWords(none, PM_7_40)).toEqual({ county: null, last: null, vehicle: null });
  });
});

describe('their part as a trip', () => {
  it('has every plan of theirs in its stops, and no one’s id', () => {
    const trip = followAsTrip(followed());
    // The last day has no night to plan, which means nothing to a follower: it isn't a stop of its own.
    expect(followStops(trip).map((s) => [s.from, s.to, s.hunts.length, s.pins.length + s.stays.length])).toEqual([
      ['2026-12-26', '2026-12-28', 1, 1],
      ['2026-12-29', '2026-12-30', 0, 0],
    ]);
    expect(JSON.stringify(trip)).not.toContain(`"${SAM.id}"`);
  });

  it('names its areas once, and says that some plans aren’t shown', () => {
    expect(followAreas(followed())).toBe('Lake Seminole WMA');
    expect(privateWords(followed())).toBeNull();
    expect(privateWords(followed({ private_areas: ['Silver Lake WMA', null] }))).toBe(
      'Sam also has plans that aren’t shown here, in Silver Lake WMA.',
    );
  });
});

describe('for the one who is followed', () => {
  it('says how each follows and whether they opened it', () => {
    expect(followerAbout(follower(), PM_4)).toBe('mom@example.org · not opened yet');
    const opened = follower({ email: null, opened_at: '2026-12-27T20:00:00.000Z', emails_stopped: true });
    expect(followerAbout(opened, PM_4)).toBe('Private link · last opened 3:00 PM · stopped the emails');
  });

  it('counts on telling only those who get emails', () => {
    const followers = [
      follower(),
      follower({ id: 2, name: 'Dad', email: null }),
      follower({ id: 3, name: 'Aunt Jo', emails_stopped: true }),
      follower({ id: 4, name: DALE.name, friend: DALE, email: null, key: null }),
    ];
    expect(followersTold(samTrip({ followers }))).toEqual(['Mom', 'Dale']);
  });
});

import { describe, expect, it } from 'vitest';
import {
  canSeePlace,
  CheckInBodySchema,
  easternMoment,
  easternTime,
  HeardBodySchema,
  isOut,
  placeWords,
  shouldBeHome,
  startsBy,
  statusOf,
  tappedAt,
  tripClock,
  tripIsOn,
  tripSentence,
  visiblePlace,
  type PlaceState,
  type TripEventState,
  type TripLine,
} from '../../src/domain/trip-events.js';
import { nameTellsPlace } from '../../src/domain/trips.js';

const sam = { id: 'sam', name: 'Sam Carter', image: null };
const dale = { id: 'dale', name: 'Dale Hill', image: null };
const stand: PlaceState = {
  kind: 'plan',
  itemId: 4,
  name: 'Food plot stand',
  area: 'Lake Seminole WMA',
  seenBy: 'trip',
  people: null,
};

let nextId = 1;
const event = (kind: string, at: string, over: Partial<TripEventState> = {}): TripEventState => ({
  id: nextId++,
  about: sam,
  by: sam,
  follower: null,
  kind,
  byPhone: false,
  place: null,
  note: '',
  backBy: null,
  at: `2026-10-10T${at}:00.000Z`,
  createdAt: `2026-10-10T${at}:00.000Z`,
  rev: 1,
  removed: false,
  ...over,
});

describe('statusOf', () => {
  it('is null before any check-in, and skips lines taken back or of a kind it doesn’t know', () => {
    expect(statusOf([])).toBeNull();
    expect(statusOf([event('leaving', '10:00', { removed: true }), event('message', '11:00')])).toBeNull();
    expect(isOut(null)).toBe(false);
  });

  it('is the latest by when it was tapped: a late “leaving” never undoes “home safe”', () => {
    const home = event('home', '18:00');
    const late = event('leaving', '16:00');
    expect(statusOf([home, late])).toMatchObject({ state: 'home', since: home.at });
    expect(isOut(statusOf([home, late]))).toBe(false);
  });

  it('keeps where they were when someone else says they are OK, and moves the time they are due', () => {
    const arrived = event('arrived', '12:00', { place: stand, backBy: '2026-10-10T22:00:00.000Z' });
    const ok = event('out', '22:30', { by: dale, backBy: '2026-10-11T00:00:00.000Z' });
    expect(statusOf([arrived, ok])).toMatchObject({
      state: 'arrived',
      place: stand,
      since: arrived.at,
      backBy: ok.backBy,
      heard: { by: dale },
    });
    // The person's own next check-in is the latest word again.
    expect(statusOf([arrived, ok, event('home', '23:00')])).toMatchObject({ state: 'home', heard: null });
  });

  it('knows someone is out, without a place, when they were heard from after they were home or before any check-in', () => {
    expect(statusOf([event('out', '12:00', { by: dale })])).toMatchObject({ state: 'out', place: null });
    const after = statusOf([event('home', '12:00'), event('out', '13:00', { by: dale })]);
    expect(after).toMatchObject({ state: 'out', place: null });
    expect(isOut(after)).toBe(true);
  });

  it('says who marked someone home', () => {
    expect(statusOf([event('home', '12:00', { by: dale })])).toMatchObject({ state: 'home', heard: { by: dale } });
  });
});

describe('tappedAt', () => {
  const now = new Date('2026-12-27T20:00:00.000Z');
  it('moves the tap by how far the phone’s clock is off, and never ahead of now', () => {
    // Tapped a minute before it was sent, on a phone two minutes slow, right, and an hour fast.
    expect(tappedAt('2026-12-27T19:57:00.000Z', '2026-12-27T19:58:00.000Z', now)).toBe('2026-12-27T19:59:00.000Z');
    expect(tappedAt('2026-12-27T19:59:00.000Z', '2026-12-27T20:00:00.000Z', now)).toBe('2026-12-27T19:59:00.000Z');
    expect(tappedAt('2026-12-27T20:59:00.000Z', '2026-12-27T21:00:00.000Z', now)).toBe('2026-12-27T19:59:00.000Z');
    // An older page doesn't say when it sent it.
    expect(tappedAt('2026-12-27T19:30:00.000Z', null, now)).toBe('2026-12-27T19:30:00.000Z');
    expect(tappedAt('2026-12-27T21:00:00.000Z', null, now)).toBe(now.toISOString());
  });
});

describe('who sees a place', () => {
  const hidden: PlaceState = { ...stand, seenBy: 'followers', people: ['sam', 'marcus'] };
  const never = () => false;

  it('shows a place for some of them to its people only, and the others its area', () => {
    expect(canSeePlace(hidden, 'sam', 'sam', never)).toBe(true);
    expect(canSeePlace(hidden, 'sam', 'marcus', never)).toBe(true);
    expect(canSeePlace(hidden, 'sam', 'dale', never)).toBe(false);
    expect(visiblePlace(hidden, false)).toEqual({
      kind: 'private',
      itemId: null,
      name: null,
      area: 'Lake Seminole WMA',
    });
  });

  it('hides a place whose plan is hidden now, but never from the one who named it', () => {
    expect(canSeePlace(stand, 'sam', 'dale', (id) => id === 4)).toBe(false);
    expect(canSeePlace(stand, 'sam', 'sam', (id) => id === 4)).toBe(true);
    expect(canSeePlace(stand, 'sam', 'dale', never)).toBe(true);
  });

  it('writes places in words', () => {
    expect(placeWords(visiblePlace(stand, true))).toBe('Food plot stand');
    expect(placeWords(visiblePlace(hidden, false))).toBe('a private spot in Lake Seminole WMA');
    expect(placeWords({ kind: 'private', name: null, area: null })).toBe('a private spot');
    expect(placeWords({ kind: 'words', name: '', area: null })).toBe('somewhere else');
  });
});

describe('the sentence others read', () => {
  const line = (over: Partial<TripLine>): TripLine => ({
    kind: 'leaving',
    about: sam,
    by: sam,
    place: null,
    from: null,
    backBy: null,
    ...over,
  });
  const say = (over: Partial<TripLine>) => tripSentence(line(over), () => '6:30 PM');
  const camp = { kind: 'plan', name: 'Camp, site 14', area: null } as const;

  it('says each kind of line', () => {
    expect(say({ place: camp, from: stand, backBy: 'x' })).toBe(
      'Sam is leaving Food plot stand, heading to Camp, site 14. Back by 6:30 PM.',
    );
    expect(say({ place: { kind: 'home', name: 'Home', area: null }, from: camp, backBy: 'x' })).toBe(
      'Sam is leaving Camp, site 14, heading home. Home by 6:30 PM.',
    );
    expect(say({ place: camp })).toBe('Sam is heading to Camp, site 14.');
    expect(say({})).toBe('Sam is on the way.');
    expect(say({ kind: 'arrived', place: stand })).toBe('Sam has arrived at Food plot stand.');
    expect(say({ kind: 'home' })).toBe('Sam is home safe.');
    expect(say({ kind: 'home', by: dale })).toBe('Dale says Sam is home safe.');
    expect(say({ kind: 'out', by: dale, backBy: 'x' })).toBe('Dale says Sam is OK. Back by 6:30 PM.');
    expect(say({ kind: 'home', by: null })).toBe('Someone on the trip says Sam is home safe.');
    expect(say({ kind: 'later-kind' })).toBeNull();
  });
});

describe('Georgia’s clock', () => {
  it('goes both ways, also on the days the clock changes', () => {
    for (const [day, minutes, iso] of [
      ['2026-10-10', 18 * 60 + 30, '2026-10-10T22:30:00.000Z'],
      ['2026-12-24', 18 * 60 + 30, '2026-12-24T23:30:00.000Z'],
      // Back to standard time on Nov 1, 2026 at 2 AM; ahead on Mar 14, 2027.
      ['2026-11-01', 18 * 60, '2026-11-01T23:00:00.000Z'],
      ['2027-03-14', 60, '2027-03-14T06:00:00.000Z'],
      ['2027-03-14', 18 * 60, '2027-03-14T22:00:00.000Z'],
    ] as const) {
      expect(easternMoment(day, minutes).toISOString()).toBe(iso);
      expect(easternTime(new Date(iso))).toEqual({ day, minutes });
    }
    // 2:30 AM doesn't exist that night: an hour later.
    expect(easternMoment('2027-03-14', 150).toISOString()).toBe('2027-03-14T07:30:00.000Z');
  });

  it('names the day of a time that isn’t today', () => {
    const now = new Date('2026-10-10T16:00:00Z');
    expect(tripClock('2026-10-10T22:30:00Z', now)).toBe('6:30 PM');
    expect(tripClock('2026-10-11T03:30:00Z', now)).toBe('11:30 PM');
    expect(tripClock('2026-10-12T22:30:00Z', now)).toBe('Mon 6:30 PM');
    expect(tripClock('2026-10-24T22:30:00Z', now)).toBe('Sat, Oct 24, 6:30 PM');
  });
});

describe('when a trip is on', () => {
  const dates = { from: '2026-10-10', to: '2026-10-14' };
  const at = (iso: string) => {
    const now = new Date(iso);
    return { today: easternTime(now).day, startsBy: startsBy(now) };
  };

  it('starts at noon the day before, in Georgia, and is over after the last day for someone who never checked in', () => {
    expect(tripIsOn(dates, null, at('2026-10-09T15:59:00Z'))).toBe(false);
    expect(tripIsOn(dates, null, at('2026-10-09T16:00:00Z'))).toBe(true);
    expect(tripIsOn(dates, null, at('2026-10-15T03:59:00Z'))).toBe(true);
    expect(tripIsOn(dates, null, at('2026-10-15T04:00:00Z'))).toBe(false);
  });

  it('is on from the first check-in until home safe, whatever the dates', () => {
    expect(tripIsOn(dates, 'leaving', at('2026-10-05T12:00:00Z'))).toBe(true);
    expect(tripIsOn(dates, 'arrived', at('2026-10-20T12:00:00Z'))).toBe(true);
    expect(tripIsOn(dates, 'home', at('2026-10-12T12:00:00Z'))).toBe(false);
  });

  it('asks who is home from the evening of the last day', () => {
    expect(shouldBeHome('2026-10-14', new Date('2026-10-14T21:59:00Z'))).toBe(false);
    expect(shouldBeHome('2026-10-14', new Date('2026-10-14T22:00:00Z'))).toBe(true);
    expect(shouldBeHome('2026-10-14', new Date('2026-10-15T12:00:00Z'))).toBe(true);
  });
});

describe('bodies', () => {
  const base = { client_id: 'abcdefgh-1', at: '2026-10-10T12:00:00-04:00' };
  const ok = (body: object) => CheckInBodySchema.safeParse({ ...base, ...body }).success;

  it('takes a check-in, and reads any time zone as UTC', () => {
    expect(CheckInBodySchema.parse({ ...base, what: 'leaving' }).at).toBe('2026-10-10T16:00:00.000Z');
    expect(ok({ what: 'arrived', where: { words: 'Gas station' }, vehicle: { here: true } })).toBe(true);
    expect(ok({ what: 'leaving', where: { home: true } })).toBe(true);
    expect(ok({ what: 'home', note: 'Long day' })).toBe(true);
  });

  it('refuses what makes no sense, and a phone’s place where it doesn’t belong', () => {
    expect(ok({ what: 'arrived' })).toBe(false);
    expect(ok({ what: 'arrived', where: { home: true } })).toBe(false);
    expect(ok({ what: 'home', where: { item_id: 1 } })).toBe(false);
    expect(ok({ what: 'leaving', vehicle: { here: true } })).toBe(false);
    expect(ok({ what: 'leaving', where: { words: 'Here', lat: 33, lon: -84 } })).toBe(false);
    expect(ok({ what: 'leaving', client_id: 'x' })).toBe(false);
    expect(
      HeardBodySchema.safeParse({ client_id: 'abcdefgh', how: 'home', back_by: '2026-10-10T12:00:00Z' }).success,
    ).toBe(false);
  });
});

describe('nameTellsPlace', () => {
  it('finds a place’s own words in a trip’s name, and all of a place made of common ones', () => {
    expect(nameTellsPlace('Seminole weekend', ['Lake Seminole WMA'])).toBe(true);
    expect(nameTellsPlace('Big Creek bucks', ['Big Creek WMA'])).toBe(true);
    expect(nameTellsPlace('Big weekend', ['Big Creek WMA'])).toBe(false);
    expect(nameTellsPlace('Lake days with Dad', ['Lake Seminole WMA'])).toBe(false);
    expect(nameTellsPlace('Opening day', [])).toBe(false);
  });
});

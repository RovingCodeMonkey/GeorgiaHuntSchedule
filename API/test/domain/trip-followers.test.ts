import { describe, expect, it } from 'vitest';
import { linkKeys, newNonce } from '../../src/domain/link-keys.js';
import { DUE_STEP, type TripDueState } from '../../src/domain/trip-due.js';
import { FollowerBodySchema, type PlaceState, type TripEventState } from '../../src/domain/trip-events.js';
import {
  followedTrip,
  followersTold,
  followersOver,
  followersUntil,
  opensAnew,
  type FollowedMore,
} from '../../src/domain/trip-followers.js';
import type { TripFollowerState, TripItemState, TripMemberState, TripState } from '../../src/domain/trips.js';

const NOW = new Date('2026-12-28T02:30:00Z');

const person = (id: string, over: Partial<TripMemberState> = {}): TripMemberState => ({
  user: { id: `user-${id}`, name: `${id} Carter`, image: null },
  role: 'member',
  status: 'going',
  invitedBy: null,
  invitedAt: '2026-12-01T00:00:00.000Z',
  note: `${id}-joining-note`,
  from: null,
  to: null,
  stay: 'camp',
  joinedAt: '2026-12-02T00:00:00.000Z',
  homeBy: null,
  contact: { phone: `phone-of-${id}`, vehicle: `vehicle-of-${id}`, tag: `tag-of-${id}` },
  seenRev: 0,
  lastOnlineAt: null,
  muted: false,
  ...over,
});

const item = (id: number, over: Partial<TripItemState> = {}): TripItemState => ({
  id,
  addedBy: 'user-Dale',
  audience: 'everyone',
  kind: 'tent',
  hunt: null,
  lat: 30 + id / 100,
  lon: -84.9,
  radiusM: null,
  name: `Plan ${String(id)}`,
  note: `plan-note-${String(id)}`,
  publicLandId: 3,
  landName: 'Lake Seminole WMA',
  county: 'Seminole',
  seenBy: 'trip',
  rev: 2,
  people: [],
  days: null,
  ...over,
});
const samOn = { audience: 'one', addedBy: 'user-Sam', people: [{ userId: 'user-Sam', on: true }] } as const;

const place = (itemId: number, over: Partial<PlaceState> = {}): PlaceState => ({
  kind: 'plan',
  itemId,
  name: `Plan ${String(itemId)}`,
  area: 'Lake Seminole WMA',
  seenBy: 'trip',
  people: null,
  ...over,
});

let nextId = 1;
const event = (who: string, kind: string, at: string, over: Partial<TripEventState> = {}): TripEventState => {
  const about = { id: `user-${who}`, name: `${who} Carter`, image: null };
  return {
    id: nextId++,
    about,
    by: about,
    follower: null,
    kind,
    byPhone: false,
    place: null,
    note: `check-in-note-${who}`,
    backBy: null,
    at,
    createdAt: at,
    rev: 3,
    removed: false,
    ...over,
  };
};

const mom: TripFollowerState = {
  id: 9,
  userId: 'user-Sam',
  friend: null,
  name: 'Mom',
  nonce: 'n',
  email: 'mom@example.org',
  emailsStopped: false,
  byPhone: false,
  lastOpenedAt: null,
  works: true,
};

const due = (step: TripDueState['step']): TripDueState => ({
  id: 1,
  userId: 'user-Sam',
  what: 'back',
  at: '2026-12-27T23:30:00.000Z',
  setAt: '2026-12-27T19:48:00.000Z',
  step,
  nextAt: step === DUE_STEP.told ? null : '2026-12-28T02:30:00.000Z',
  nonce: 'due-nonce',
  askedAt: '2026-12-27T23:30:00.000Z',
  overdueAt: '2026-12-28T00:30:00.000Z',
  toldAt: step === DUE_STEP.told ? '2026-12-28T02:30:00.000Z' : null,
});

/** Sam's trip with Dale and Marcus: a camp for all, Sam's stand, one Sam hides, and one of Dale's that the trip sees. */
function example(over: Partial<TripState> = {}): TripState {
  return {
    id: 1,
    ownerId: 'user-Dale',
    name: 'The secret trip name',
    from: '2026-12-26',
    to: '2026-12-30',
    endedAt: null,
    rev: 9,
    planRev: 9,
    infoRev: 1,
    members: [
      person('Dale', { role: 'maker' }),
      person('Sam', { homeBy: '2026-12-31T00:00:00.000Z' }),
      person('Marcus'),
    ],
    items: [
      item(1),
      item(2, { ...samOn, kind: 'spot', seenBy: 'followers' }),
      item(3, { ...samOn, kind: 'spot', seenBy: 'me', landName: 'Silver Lake WMA' }),
      item(4, { audience: 'one', kind: 'spot', people: [{ userId: 'user-Dale', on: true }] }),
      item(5, { audience: 'some', kind: 'spot', people: [{ userId: 'user-Dale', on: true }, samOn.people[0]] }),
    ],
    marks: new Map(),
    latest: [event('Sam', 'arrived', '2026-12-27T19:48:00.000Z', { place: place(2, { people: ['user-Sam'] }) })],
    vehicles: [
      {
        userId: 'user-Sam',
        place: place(1, { name: 'Gate 4' }),
        lat: 30.5,
        lon: -84.5,
        note: 'vehicle-note',
        since: '2026-12-27T19:48:00.000Z',
      },
      {
        userId: 'user-Dale',
        place: place(1, { name: 'Dale’s truck' }),
        lat: 31.5,
        lon: -85.5,
        note: '',
        since: '2026-12-27T19:48:00.000Z',
      },
    ],
    dues: [],
    searches: new Map(),
    followers: [mom],
    messages: [],
    ...over,
  };
}

const more = (events: readonly TripEventState[] = []): FollowedMore => ({
  events,
  counties: new Map([
    [1, ['Seminole']],
    [2, ['Decatur']],
    [3, ['Baker']],
  ]),
});
const page = (trip: TripState, given = more(trip.latest), follower = mom) => followedTrip(trip, follower, given, NOW);

describe('followedTrip', () => {
  it('shows one person’s own part: nothing of the others, no message, no note, not the trip’s name', () => {
    const trip = example();
    const followed = page(
      trip,
      more([
        ...trip.latest,
        event('Dale', 'arrived', '2026-12-27T20:00:00.000Z', { place: place(4) }),
        event('Sam', 'asked', '2026-12-27T23:30:00.000Z', { by: null }),
      ]),
    );
    expect(followed).toMatchObject({
      person: 'Sam Carter',
      you: 'Mom',
      from: '2026-12-26',
      to: '2026-12-30',
      status: { state: 'arrived', place: { name: 'Plan 2' }, vehicle: { spot: { lat: 30.5 }, note: '' } },
      contact: { phone: 'phone-of-Sam', tag: 'tag-of-Sam' },
      counties: ['Decatur'],
      privateAreas: ['Silver Lake WMA'],
      canSayHeard: false,
      getsNotices: true,
    });
    expect(followed?.plans.map((p) => p.id)).toEqual([1, 2, 5]);
    expect(followed?.lines.map((l) => l.kind)).toEqual(['arrived']);
    const all = JSON.stringify(followed);
    for (const secret of ['Dale', 'Marcus', 'user-', '-note', 'secret trip', 'Plan 3', 'Plan 4', '30.03']) {
      expect(all, secret).not.toContain(secret);
    }
  });

  it('hides a pin Sam keeps to themself in the check-ins too, also when it was hidden after', () => {
    const was = place(3, { people: ['user-Sam'], seenBy: 'followers', area: 'Silver Lake WMA' });
    const followed = page(example({ latest: [event('Sam', 'arrived', '2026-12-27T19:48:00.000Z', { place: was })] }));
    expect(followed?.status?.place).toEqual({ kind: 'private', itemId: null, name: null, area: 'Silver Lake WMA' });
    expect(followed?.lines[0]?.place?.kind).toBe('private');
    // Its county isn't named either; those of the camp do.
    expect(JSON.stringify(followed)).not.toContain('Baker');
  });

  it('gives where the phone was only once this follower is told', () => {
    const search = {
      phone: { lat: 30.9533, lon: -84.8744, accuracyM: 9, at: 'x' },
      counties: ['Seminole'],
      lastOnlineAt: null,
    };
    const searches = new Map([['user-Sam', search]]);
    const overdue = page(example({ dues: [due(DUE_STEP.overdue)], searches }));
    expect(overdue?.status?.late).toMatchObject({ toldAt: null, search: null });
    expect(overdue?.tellsAt).not.toBeNull();
    expect(overdue?.canSayHeard).toBe(false);
    const told = page(example({ dues: [due(DUE_STEP.told)], searches }));
    expect(told?.status?.late?.search?.phone).toMatchObject({ lat: 30.9533 });
    expect(told).toMatchObject({ canSayHeard: true, counties: ['Seminole'] });
  });

  it('says who heard from Sam without naming another member, and names this follower', () => {
    const at = '2026-12-28T01:00:00.000Z';
    const by = { id: 'user-Dale', name: 'Dale Carter', image: null };
    const says = (over: Partial<TripEventState>) => {
      const heard = event('Sam', 'out', at, over);
      return page(example({ latest: [heard] }), more([heard]));
    };
    expect(says({ by })?.status?.heard).toMatchObject({ by: null, name: 'Someone on the trip' });
    expect(JSON.stringify(says({ by }))).not.toContain('Dale');
    expect(says({ by: null, follower: { id: 9, name: 'Mom' } })?.status?.heard?.name).toBe('Mom');
    const uncle = says({ by: null, follower: { id: 10, name: 'Uncle Ray' } });
    expect(uncle?.status?.heard?.name).toBe('Someone following from home');
    expect(JSON.stringify(uncle)).not.toContain('Ray');
  });

  it('keeps the number, vehicle and counties back once Sam is home', () => {
    const home = [event('Sam', 'home', '2026-12-28T01:00:00.000Z')];
    expect(page(example({ latest: home }))).toMatchObject({ contact: null, counties: [], status: { vehicle: null } });
  });
});

describe('who may still look', () => {
  const home = ['Dale', 'Sam', 'Marcus'].map((who) => event(who, 'home', '2026-12-27T19:00:00.000Z'));

  it('stops a week after everyone is home safe', () => {
    const trip = example({ latest: home, endedAt: '2026-12-27T19:00:00.000Z' });
    expect(followersUntil(trip)).toBe('2027-01-03T19:00:00.000Z');
    expect(followersOver(trip, new Date('2027-01-03T18:59:00Z'))).toBe(false);
    expect(followersOver(trip, new Date('2027-01-03T19:00:00Z'))).toBe(true);
    expect(followedTrip(trip, mom, more(), new Date('2027-01-03T19:00:00Z'))).toBeNull();
  });

  it('stays while anyone who checked in isn’t home, and ends a week after the last day when nobody ever did', () => {
    expect(followersUntil(example())).toBeNull();
    expect(followersUntil(example({ latest: [], dues: [due(DUE_STEP.waiting)] }))).toBeNull();
    // Midnight in Georgia after the seventh day.
    expect(followersUntil(example({ latest: [] }))).toBe('2027-01-07T05:00:00.000Z');
  });

  it('not a friend who isn’t one any more, one who came along, nor anyone once Sam left', () => {
    const dale: TripFollowerState = { ...mom, friend: person('Dale').user, name: 'Dale Carter', email: null };
    expect(page(example(), more(), { ...dale, works: false })).toBeNull();
    expect(page(example(), more(), dale)).toBeNull();
    const eve = { ...dale, friend: { id: 'user-Eve', name: 'Eve', image: null } };
    expect(page(example(), more(), eve)).not.toBeNull();
    const left = example({ members: [person('Dale'), person('Sam', { status: 'left' })] });
    expect(page(left)).toBeNull();
  });

  it('emails a friend, and a link with an address, until they stop it', () => {
    const friend = { ...mom, id: 2, email: null, friend: { id: 'user-Eve', name: 'Eve', image: null } };
    const followers = [mom, friend, { ...mom, id: 3, email: null }, { ...mom, id: 4, emailsStopped: true }];
    expect(followersTold(example({ followers }), 'user-Sam').map((f) => f.id)).toEqual([9, 2]);
    expect(followersTold(example({ followers }), 'user-Dale')).toEqual([]);
  });

  it('writes down that a page is open once an hour', () => {
    expect(opensAnew(null, NOW)).toBe(true);
    expect(opensAnew('2026-12-28T01:31:00Z', NOW)).toBe(false);
    expect(opensAnew('2026-12-28T01:30:00Z', NOW)).toBe(true);
  });
});

describe('a follower’s link', () => {
  const auth = { secret: 'first-secret', secrets: [] };

  it('opens the page and stops the emails with different keys, neither of which does the other or answers', () => {
    const keys = linkKeys(auth);
    const nonce = newNonce();
    for (const purpose of ['answer', 'follow', 'stop'] as const) {
      const key = keys.sign(purpose, 9, nonce);
      const opens = (['answer', 'follow', 'stop'] as const).filter((other) => keys.verify(other, key, nonce));
      expect(opens).toEqual([purpose]);
      expect(keys.verify(purpose, key.replace('9.', '8.'), nonce)).toBe(false);
      expect(keys.verify(purpose, key, newNonce())).toBe(false);
    }
  });

  it('still works after the sign-in secret changed', () => {
    const key = linkKeys(auth).sign('follow', 9, 'n');
    const later = linkKeys({ secret: 'first-secret', secrets: [{ value: 'second-secret' }] });
    expect(later.verify('follow', key, 'n')).toBe(true);
    expect(linkKeys({ secret: 'second-secret', secrets: [] }).verify('follow', key, 'n')).toBe(false);
  });
});

it('takes a name with or without an address, or a friend, and not both', () => {
  expect(FollowerBodySchema.parse({ name: ' Mom ', email: ' Mom@Example.org ' })).toEqual({
    name: 'Mom',
    email: 'mom@example.org',
  });
  expect(FollowerBodySchema.safeParse({ name: 'Mom' }).success).toBe(true);
  expect(FollowerBodySchema.safeParse({ user_id: 'eve' }).success).toBe(true);
  for (const bad of [{ name: ' ' }, { name: 'Mom', email: 'mom' }, { name: 'Mom', user_id: 'eve' }, {}]) {
    expect(FollowerBodySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  }
});

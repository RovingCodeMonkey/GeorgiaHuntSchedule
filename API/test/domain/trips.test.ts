import { describe, expect, it } from 'vitest';
import {
  canAddItem,
  canChangeItem,
  canEditTrip,
  daysOnHunt,
  handOver,
  isMaker,
  joiningDays,
  ownDatesFit,
  peopleOn,
  TripCreateBodySchema,
  TripItemBodySchema,
  tripMarkKey,
  tripName,
  unanswered,
  visibleTrip,
  type TripItemState,
  type TripMemberState,
  type TripState,
} from '../../src/domain/trips.js';

const person = (id: string, over: Partial<TripMemberState> = {}): TripMemberState => ({
  user: { id, name: id.toUpperCase(), image: null },
  role: 'member',
  status: 'going',
  invitedBy: 'dale',
  invitedAt: '2026-09-30T00:00:00Z',
  note: '',
  from: null,
  to: null,
  stay: 'camp',
  joinedAt: `2026-10-0${String(id.length)}T00:00:00Z`,
  homeBy: null,
  contact: { phone: '', vehicle: '', tag: '' },
  seenRev: 0,
  lastOnlineAt: null,
  muted: false,
  ...over,
});

const deer = {
  id: 7,
  seasonStartYear: 2026,
  publicLandId: 3,
  locationType: 'WMA',
  locationName: 'Lake Seminole WMA',
  animal: 'Deer',
  weaponType: 'Archery',
  startDate: '2026-10-01',
  endDate: '2026-10-31',
};

const item = (id: number, over: Partial<TripItemState> = {}): TripItemState => ({
  id,
  addedBy: 'dale',
  audience: 'everyone',
  kind: 'tent',
  hunt: null,
  lat: 30.8,
  lon: -84.9,
  radiusM: null,
  name: '',
  note: '',
  publicLandId: 3,
  landName: 'Lake Seminole WMA',
  county: 'Seminole',
  seenBy: 'trip',
  rev: 2,
  people: [],
  days: null,
  ...over,
});

/**
 * The owner's example: everyone camps at one place; Dale (the maker) hunts by the old skinning station on his own;
 * Marcus and Sam hunt together somewhere else, seen only by followers.
 */
function example(): TripState {
  return {
    id: 1,
    ownerId: 'dale',
    name: 'Seminole',
    from: '2026-10-10',
    to: '2026-10-14',
    endedAt: null,
    rev: 9,
    planRev: 9,
    infoRev: 1,
    members: [
      person('dale', { role: 'maker', invitedBy: null }),
      person('marcus', { role: 'editor' }),
      person('sam', { from: '2026-10-12', to: '2026-10-16' }),
      person('ivy', { status: 'invited', joinedAt: null }),
      person('ned', { status: 'declined', joinedAt: null }),
    ],
    items: [
      item(1, { kind: 'tent', name: 'Camp' }),
      item(2, { kind: 'hunt', hunt: deer, lat: null, lon: null, people: [{ userId: 'sam', on: false }] }),
      item(3, {
        kind: 'spot',
        audience: 'one',
        name: 'Skinning station',
        seenBy: 'me',
        people: [{ userId: 'dale', on: true }],
      }),
      item(4, {
        kind: 'spot',
        audience: 'some',
        addedBy: 'marcus',
        seenBy: 'followers',
        people: [
          { userId: 'marcus', on: true },
          { userId: 'sam', on: true },
        ],
      }),
      item(5, {
        kind: 'parking',
        audience: 'one',
        addedBy: 'marcus',
        seenBy: 'trip',
        people: [{ userId: 'marcus', on: true }],
      }),
    ],
    marks: new Map([
      [tripMarkKey('dale', 7), { status: 'going', days: [{ from: '2026-10-11', to: '2026-10-20' }] }],
      [tripMarkKey('marcus', 7), { status: 'going', days: null }],
      [tripMarkKey('sam', 7), { status: 'going', days: null }],
    ]),
    latest: [],
    dues: [],
    searches: new Map(),
    vehicles: [],
    followers: [],
    messages: [],
  };
}

describe('visibleTrip', () => {
  it('is null for someone not on the trip, who declined or left', () => {
    const trip = example();
    expect(visibleTrip(trip, { userId: 'stranger' })).toBeNull();
    expect(visibleTrip(trip, { userId: 'ned' })).toBeNull();
    const left = {
      ...trip,
      members: trip.members.map((m) => (m.user.id === 'sam' ? { ...m, status: 'left' as const } : m)),
    };
    expect(visibleTrip(left, { userId: 'sam' })).toBeNull();
  });

  it('shows a member the plans for everyone, their own, and others seen by the trip', () => {
    const dale = visibleTrip(example(), { userId: 'dale' });
    expect(dale?.plans.map((p) => p.id)).toEqual([1, 2, 3, 5]);
    // Marcus and Sam's spot is for followers only: Dale gets its area's name and nothing else.
    expect(dale?.privateSpots).toEqual([{ area: 'Lake Seminole WMA' }]);
    const sam = visibleTrip(example(), { userId: 'sam' });
    expect(sam?.plans.map((p) => p.id)).toEqual([1, 2, 4, 5]);
    expect(sam?.privateSpots).toEqual([{ area: 'Lake Seminole WMA' }]);
  });

  it('leaves out everything of a hidden plan: no id, kind, days or place', () => {
    const json = JSON.stringify(visibleTrip(example(), { userId: 'marcus' }));
    expect(json).not.toContain('Skinning station');
    expect(json).not.toContain('"id":3');
  });

  it('shows someone invited the name, dates, people and the plans for everyone only', () => {
    const ivy = visibleTrip(example(), { userId: 'ivy' });
    expect(ivy?.me.status).toBe('invited');
    expect(ivy?.plans.map((p) => p.id)).toEqual([1, 2]);
    expect(ivy?.privateSpots).toEqual([]);
    expect(ivy?.people.map((p) => p.user.id)).toEqual(['dale', 'marcus', 'sam', 'ivy']);
  });

  it('puts on a hunt for everyone those going whose own mark is Going, less those who took themselves off', () => {
    const trip = example();
    const hunt = trip.items[1] ?? item(0);
    expect(peopleOn(trip, hunt)).toEqual(['dale', 'marcus']);
    const plan = visibleTrip(trip, { userId: 'dale' })?.plans.find((p) => p.id === 2);
    // Days on the hunt: the mark's days inside each person's own dates.
    expect(plan?.huntDays).toEqual([
      { userId: 'dale', days: [{ from: '2026-10-11', to: '2026-10-14' }] },
      { userId: 'marcus', days: [{ from: '2026-10-10', to: '2026-10-14' }] },
    ]);
  });

  it('puts someone staying elsewhere on a camp for everyone only when they said so', () => {
    const trip = example();
    const camp = trip.items[0] ?? item(0);
    const staying = (stay: 'own' | 'none'): TripState => ({
      ...trip,
      members: trip.members.map((m) => (m.user.id === 'sam' ? { ...m, stay } : m)),
    });
    expect(peopleOn(trip, camp)).toEqual(['dale', 'marcus', 'sam']);
    expect(peopleOn(staying('own'), camp)).toEqual(['dale', 'marcus']);
    expect(peopleOn(staying('none'), camp)).toEqual(['dale', 'marcus']);
    expect(peopleOn(staying('own'), { ...camp, people: [{ userId: 'sam', on: true }] })).toContain('sam');
    // Only where they sleep: everything else for everyone is still for them.
    expect(peopleOn(staying('own'), { ...camp, kind: 'parking' })).toContain('sam');
  });

  it('shows an invite’s note to the person invited and whoever wrote it, and to nobody else', () => {
    const trip = example();
    const members = trip.members.map((m) => (m.user.id === 'ivy' ? { ...m, note: 'Bring a chair' } : m));
    const ivyFor = (userId: string) =>
      visibleTrip({ ...trip, members }, { userId })?.people.find((p) => p.user.id === 'ivy');
    expect(ivyFor('ivy')).toMatchObject({
      note: 'Bring a chair',
      invitedBy: { id: 'dale' },
      invitedAt: '2026-09-30T00:00:00Z',
    });
    expect(ivyFor('dale')?.note).toBe('Bring a chair');
    expect(ivyFor('marcus')?.note).toBe('');
    expect(JSON.stringify(visibleTrip({ ...trip, members }, { userId: 'marcus' }))).not.toContain('Bring a chair');
    // Once someone is going, who asked them no longer matters.
    expect(visibleTrip(trip, { userId: 'marcus' })?.me).toMatchObject({ invitedBy: null, invitedAt: null });
  });

  it('asks members who haven’t answered a hunt for everyone', () => {
    const trip = example();
    const hunt = trip.items[1] ?? item(0);
    const withLee: TripState = { ...trip, members: [...trip.members, person('lee')] };
    expect(unanswered(withLee, hunt)).toEqual(['lee']);
    expect(unanswered(trip, trip.items[0] ?? item(0))).toEqual([]);
  });
});

describe('who changes what', () => {
  const trip = example();
  const [dale, marcus, sam] = trip.members;
  const [camp, , station, together] = trip.items;

  it('lets the maker and editors change the trip and its plans for everyone', () => {
    expect([dale, marcus, sam].map((m) => canEditTrip(m ?? null))).toEqual([true, true, false]);
    expect(canChangeItem(sam ?? null, camp ?? item(0))).toBe(false);
    expect(canChangeItem(marcus ?? null, camp ?? item(0))).toBe(true);
    expect(canAddItem(sam ?? null, 'everyone')).toBe(false);
    expect(canAddItem(sam ?? null, 'some')).toBe(true);
  });

  it('lets only its owner change a plan for some or one, even an editor’s', () => {
    expect(canChangeItem(dale ?? null, station ?? item(0))).toBe(true);
    expect(canChangeItem(marcus ?? null, station ?? item(0))).toBe(false);
    expect(canChangeItem(dale ?? null, together ?? item(0))).toBe(false);
  });

  it('leaves who may edit, removing and deleting to the maker', () => {
    expect([dale, marcus, sam].map((m) => isMaker(m ?? null))).toEqual([true, false, false]);
    expect(canEditTrip(null)).toBe(false);
  });
});

describe('handOver', () => {
  it('passes the trip to who joined first when the maker leaves; their own plans go, everyone’s pass on', () => {
    const plan = handOver(example(), 'dale');
    expect(plan).toEqual({
      deleteTrip: false,
      newMaker: 'sam',
      deleteItems: [3],
      reassign: [
        { itemId: 1, to: 'sam' },
        { itemId: 2, to: 'sam' },
      ],
    });
  });

  it('passes a plan for some to the next person on it', () => {
    expect(handOver(example(), 'marcus')).toEqual({
      deleteTrip: false,
      newMaker: null,
      deleteItems: [5],
      reassign: [{ itemId: 4, to: 'sam' }],
    });
  });

  it('deletes a trip with nobody else going', () => {
    const trip = example();
    const alone = { ...trip, members: trip.members.filter((m) => m.user.id === 'dale' || m.status !== 'going') };
    expect(handOver(alone, 'dale').deleteTrip).toBe(true);
  });
});

describe('days', () => {
  it('keeps a member’s days on a hunt inside their own dates, and the hunt’s', () => {
    const dates = { from: '2026-09-28', to: '2026-10-03' };
    expect(daysOnHunt(null, deer, dates)).toEqual([{ from: '2026-10-01', to: '2026-10-03' }]);
    expect(daysOnHunt([{ from: '2026-10-02', to: '2026-10-02' }], deer, dates)).toEqual([
      { from: '2026-10-02', to: '2026-10-02' },
    ]);
    expect(daysOnHunt(null, { startDate: null, endDate: null }, dates)).toEqual([]);
  });

  it('gives someone joining the days the others are on a hunt, inside their own dates', () => {
    const dates = { from: '2026-10-03', to: '2026-10-08' };
    const theirs = [
      { from: '2026-10-01', to: '2026-10-04' },
      { from: '2026-10-04', to: '2026-10-05' },
    ];
    expect(joiningDays(theirs, '2026-10-01', '2026-10-31', dates)).toEqual([{ from: '2026-10-03', to: '2026-10-05' }]);
    // Nobody on it yet: the whole hunt inside their dates.
    expect(joiningDays([], '2026-10-05', '2026-10-31', dates)).toEqual([{ from: '2026-10-05', to: '2026-10-08' }]);
    expect(joiningDays([{ from: '2026-10-20', to: '2026-10-21' }], '2026-10-01', '2026-10-31', dates)).toEqual([]);
    expect(joiningDays([], null, null, dates)).toEqual([]);
  });

  it('lets own dates run at most 30 days past the trip’s', () => {
    const trip = { from: '2026-10-10', to: '2026-10-14' };
    expect(ownDatesFit(trip, { from: '2026-09-10', to: '2026-11-13' })).toBe(true);
    expect(ownDatesFit(trip, { from: '2026-09-09', to: '2026-10-12' })).toBe(false);
    expect(ownDatesFit(trip, { from: '2026-10-12', to: '2026-11-14' })).toBe(false);
  });
});

describe('bodies and names', () => {
  it('names a new trip after its places', () => {
    expect(tripName([])).toBe('New trip');
    expect(tripName(['Seminole', 'Seminole'])).toBe('Seminole');
    expect(tripName(['Seminole', 'Silver Lake'])).toBe('Seminole and Silver Lake');
    expect(tripName(['A', 'B', 'C'])).toBe('A, B and C');
    expect(tripName(['A', 'B', 'C', 'D'])).toBe('A and 3 more');
  });

  it('refuses a trip of more than 60 days, and a general area of an odd size', () => {
    const body = { name: 'Long', from: '2026-10-01', to: '2026-11-29', hunts: [] };
    expect(TripCreateBodySchema.safeParse(body).success).toBe(true);
    expect(TripCreateBodySchema.safeParse({ ...body, to: '2026-11-30' }).success).toBe(false);
    const pin = { kind: 'tent', audience: 'everyone', spot: { lat: 30, lon: -84, radius_m: 805 } };
    expect(TripItemBodySchema.safeParse(pin).success).toBe(true);
    expect(TripItemBodySchema.safeParse({ ...pin, spot: { lat: 30, lon: -84, radius_m: 500 } }).success).toBe(false);
  });
});

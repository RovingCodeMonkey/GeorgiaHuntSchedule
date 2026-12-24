import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HuntInput, SeasonImport, Stores, TripSpot } from '../../../src/domain/stores.js';
import { visibleTrip } from '../../../src/domain/trips.js';
import { placeOf, type CountyOutlines } from '../../../src/services/trips/place.js';
import { authApp, inviteVia, type AuthApp } from '../../helpers/auth.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { listAll } from '../../helpers/stores.js';

const square = (minLon: number, minLat: number, maxLon: number, maxLat: number): number[][] => [
  [minLon, minLat],
  [maxLon, minLat],
  [maxLon, maxLat],
  [minLon, maxLat],
  [minLon, minLat],
];

const spot = (over: Partial<TripSpot> = {}): TripSpot => ({
  lat: 33.0,
  lon: -84.0,
  radiusM: null,
  publicLandId: null,
  county: null,
  ...over,
});

describe('SqliteTripStore', () => {
  let ctx: AuthApp;
  let stores: Stores;
  let ann: string;
  let bob: string;
  let cal: string;
  let stranger: string;
  let labels: Map<string, number>;
  const TODAY = '2026-09-01';
  const archery = (): number => labels.get('nearDeerArchery') ?? 0; // Sep 12 – Oct 16
  const firearms = (): number => labels.get('nearDeerFirearms') ?? 0; // Oct 17 – 31

  const friends = async (a: string, b: string): Promise<void> => {
    await stores.friends.request(a, b);
    await stores.friends.accept(b, a);
  };

  /** Ann's trip from her two Going hunts, with Bob and Cal invited. */
  const annTrip = async (): Promise<number> => {
    await stores.marks.set(ann, archery(), 'going', [{ from: '2026-10-01', to: '2026-10-10' }]);
    await stores.marks.set(ann, firearms(), 'going');
    const { id, invited } = await stores.trips.create(
      ann,
      {
        name: 'Near and back',
        from: '2026-10-08',
        to: '2026-10-20',
        hunts: [{ huntId: archery() }, { huntId: firearms() }],
        invite: [bob, cal],
        note: '',
      },
      TODAY,
    );
    expect(invited).toEqual([bob, cal]);
    return id;
  };

  const view = async (tripId: number, userId: string) => {
    const state = await stores.trips.get(tripId, userId);
    return state && visibleTrip(state, { userId });
  };

  beforeEach(async () => {
    ctx = authApp();
    stores = ctx.stores;
    labels = await seedHunts(stores);
    ann = (await inviteVia(ctx.auth, 'ann@example.org', 'user')).userId;
    bob = (await inviteVia(ctx.auth, 'bob@example.org', 'user')).userId;
    cal = (await inviteVia(ctx.auth, 'cal@example.org', 'user')).userId;
    stranger = (await inviteVia(ctx.auth, 'dan@example.org', 'user')).userId;
    await friends(ann, bob);
    await friends(ann, cal);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('makes a trip from Going hunts; a Going hunt keeps its own days', async () => {
    const id = await annTrip();
    const trip = await view(id, ann);
    expect(trip?.me).toMatchObject({ role: 'maker', status: 'going' });
    expect(trip?.plans.map((p) => [p.kind, p.hunt?.id, p.people])).toEqual([
      ['hunt', archery(), [ann]],
      ['hunt', firearms(), [ann]],
    ]);
    // Her own days on the archery hunt, inside the trip's dates; the whole firearms hunt inside them.
    expect(trip?.plans.map((p) => p.huntDays)).toEqual([
      [{ userId: ann, days: [{ from: '2026-10-08', to: '2026-10-10' }] }],
      [{ userId: ann, days: [{ from: '2026-10-17', to: '2026-10-20' }] }],
    ]);
    expect((await stores.marks.list(ann)).find((m) => m.huntId === archery())?.days).toEqual([
      { from: '2026-10-01', to: '2026-10-10' },
    ]);
  });

  it('marks a hunt Going for its days inside the trip when it wasn’t yet', async () => {
    const { id } = await stores.trips.create(
      ann,
      { name: 'T', from: '2026-10-10', to: '2026-10-12', hunts: [{ huntId: archery() }], invite: [], note: '' },
      TODAY,
    );
    expect(await stores.marks.list(ann)).toMatchObject([
      { huntId: archery(), status: 'going', days: [{ from: '2026-10-10', to: '2026-10-12' }] },
    ]);
    expect((await view(id, ann))?.plans).toHaveLength(1);
  });

  it('invites friends only; an invite shows on the list and the count', async () => {
    const id = await annTrip();
    await expect(stores.trips.invite(id, ann, [stranger])).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await stores.userBootstrap(bob, TODAY)).waiting.tripInvites).toBe(1);
    const lists = await stores.trips.list(bob, TODAY);
    expect(lists.invites).toMatchObject([{ id, status: 'invited', invitedBy: { id: ann }, areas: ['Near WMA'] }]);
    expect((await stores.trips.list(ann, TODAY)).coming.map((t) => t.id)).toEqual([id]);
    expect((await stores.userBootstrap(ann, '2026-10-09')).tripNow).toEqual({
      id,
      name: 'Near and back',
      from: '2026-10-08',
      to: '2026-10-20',
      state: null,
      place: null,
      backBy: null,
      question: null,
    });
    expect((await stores.userBootstrap(bob, '2026-10-09')).tripNow).toBeNull();
  });

  it('says which trip is on by one’s own dates, from noon the day before', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', from: '2026-10-12', to: '2026-10-22' });
    const on = async (who: string, today: string, startsBy?: string) =>
      (await stores.userBootstrap(who, today, startsBy)).tripNow?.id ?? null;
    expect(await on(bob, '2026-10-11')).toBeNull();
    expect(await on(bob, '2026-10-11', '2026-10-12')).toBe(id);
    expect(await on(bob, '2026-10-22')).toBe(id);
    expect(await on(bob, '2026-10-23')).toBeNull();
    expect(await on(ann, '2026-10-21')).toBeNull();
  });

  it('answers a stranger as for a trip that doesn’t exist', async () => {
    const id = await annTrip();
    expect(await stores.trips.get(id, stranger)).toBeNull();
    expect(await stores.trips.changes(id, stranger, 0)).toBeNull();
    await expect(stores.trips.setMe(id, stranger, { status: 'going' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(stores.trips.remove(id, stranger)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('joins for own dates with one hunt unticked: only the ticked one is marked, and its hunt invite accepted', async () => {
    const id = await annTrip();
    await ctx.stores.invites.send(ann, archery(), [bob], null, '', TODAY);
    const before = await view(id, bob);
    const [first, second] = before?.plans ?? [];
    await stores.trips.setMe(id, bob, {
      status: 'going',
      from: '2026-10-09',
      to: '2026-10-12',
      stay: 'own',
      hunts: [first?.id ?? 0],
    });
    // Ann is on it Oct 8 to 10: Bob gets those of her days that are inside his.
    expect(await stores.marks.list(bob)).toMatchObject([
      { huntId: archery(), status: 'going', days: [{ from: '2026-10-09', to: '2026-10-10' }] },
    ]);
    expect((await stores.invites.list(bob, TODAY)).incoming).toEqual([]);
    const after = await view(id, ann);
    expect(after?.people.find((p) => p.user.id === bob)).toMatchObject({
      status: 'going',
      from: '2026-10-09',
      to: '2026-10-12',
      stay: 'own',
    });
    expect(after?.plans.find((p) => p.id === first?.id)?.people).toEqual([ann, bob]);
    expect(after?.plans.find((p) => p.id === second?.id)?.people).toEqual([ann]);
    expect(after?.plans.find((p) => p.id === second?.id)?.unanswered).toEqual([]);
    // Own dates more than 30 days off the trip's are refused.
    await expect(
      stores.trips.setMe(id, cal, { status: 'going', from: '2026-09-01', to: '2026-10-12' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('keeps a camp for everyone and a stand for one person; a stand seen by followers only is a private spot', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going' });
    const camp = await stores.trips.addItem(id, ann, {
      kind: 'tent',
      audience: 'everyone',
      people: [],
      seenBy: 'trip',
      note: '',
      name: 'Camp',
      spot: spot({ publicLandId: null }),
      days: null,
    });
    await stores.trips.addItem(id, bob, {
      kind: 'spot',
      audience: 'one',
      people: [],
      seenBy: 'followers',
      note: '',
      name: 'Ridge stand',
      spot: spot({ lat: 33.01 }),
      days: [{ from: '2026-10-10', to: '2026-10-10' }],
    });
    // A member who can't edit adds only plans of their own.
    await expect(
      stores.trips.addItem(id, bob, {
        kind: 'tent',
        audience: 'everyone',
        people: [],
        seenBy: 'trip',
        note: '',
        name: '',
        spot: spot(),
        days: null,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const annSees = await view(id, ann);
    expect(annSees?.plans.map((p) => p.name)).toContain('Camp');
    expect(JSON.stringify(annSees)).not.toContain('Ridge stand');
    expect(annSees?.privateSpots).toHaveLength(1);
    expect((await view(id, bob))?.plans.find((p) => p.name === 'Ridge stand')?.days).toEqual([
      { from: '2026-10-10', to: '2026-10-10' },
    ]);
    // Someone invited sees the plans for everyone only.
    expect((await view(id, cal))?.plans.map((p) => p.id)).toContain(camp);
    expect((await view(id, cal))?.privateSpots).toEqual([]);
  });

  it('sends a note with an invite; it is the friend’s to read, and gone once they join', async () => {
    const { id } = await stores.trips.create(
      ann,
      { name: 'T', from: '2026-10-10', to: '2026-10-12', hunts: [], invite: [bob], note: 'Room for one more' },
      TODAY,
    );
    await stores.trips.invite(id, ann, [cal], 'Bring a chair');
    expect((await view(id, bob))?.me.note).toBe('Room for one more');
    expect((await view(id, cal))?.me).toMatchObject({ note: 'Bring a chair', invitedBy: { id: ann } });
    expect((await view(id, ann))?.me.note).toBe('');
    await stores.trips.setMe(id, bob, { status: 'going' });
    expect((await view(id, bob))?.me.note).toBe('');
    expect((await view(id, bob))?.people.find((p) => p.user.id === cal)?.note).toBe('');
  });

  it('lists who hasn’t answered, and the hunts for everyone or this user, never another’s own', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', hunts: [] });
    const far = labels.get('farBearArchery') ?? 0;
    await stores.trips.addItem(id, bob, {
      kind: 'hunt',
      huntId: far,
      audience: 'one',
      people: [],
      seenBy: 'me',
      note: '',
    });
    const [annsList] = (await stores.trips.list(ann, TODAY)).coming;
    expect(annsList?.waiting.map((p) => p.id)).toEqual([cal]);
    expect(annsList?.people.map((p) => p.id)).toEqual([ann, bob]);
    expect(annsList?.huntIds).toEqual([archery(), firearms()]);
    expect((await stores.trips.list(bob, TODAY)).coming[0]?.huntIds).toEqual([archery(), firearms(), far]);
    expect((await stores.trips.list(cal, TODAY)).invites[0]?.huntIds).toEqual([archery(), firearms()]);
  });

  it('adding a hunt someone has there for themselves joins it, or makes it everyone’s', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', hunts: [] });
    await stores.trips.setMe(id, cal, { status: 'going', hunts: [] });
    const own = { kind: 'hunt', huntId: labels.get('farBearArchery') ?? 0, people: [], note: '' } as const;
    const item = await stores.trips.addItem(id, bob, { ...own, audience: 'one', seenBy: 'trip' });
    expect(await stores.trips.addItem(id, cal, { ...own, audience: 'one', seenBy: 'trip' })).toBe(item);
    const seen = async () => (await view(id, ann))?.plans.find((p) => p.id === item);
    expect(await seen()).toMatchObject({ audience: 'some', addedBy: bob, people: [bob, cal] });
    await expect(stores.trips.addItem(id, cal, { ...own, audience: 'one', seenBy: 'trip' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await stores.trips.addItem(id, ann, { ...own, audience: 'everyone', seenBy: 'trip' });
    expect(await seen()).toMatchObject({ audience: 'everyone', addedBy: ann, unanswered: [] });
    await expect(stores.trips.addItem(id, ann, { ...own, audience: 'everyone', seenBy: 'trip' })).rejects.toMatchObject(
      {
        code: 'CONFLICT',
      },
    );
  });

  it('adding a hunt someone keeps to themselves goes through, and tells nobody that they do', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', hunts: [] });
    const far = labels.get('statewideSquirrel') ?? 0;
    const own = { kind: 'hunt', huntId: far, people: [], note: '' } as const;
    const bobs = await stores.trips.addItem(id, bob, { ...own, audience: 'one', seenBy: 'me' });
    const shared = await stores.trips.addItem(id, ann, { ...own, audience: 'everyone', seenBy: 'trip' });
    expect(shared).not.toBe(bobs);
    // Bob is marked Going on it, but the others see him as someone who hasn't answered.
    const plan = async (who: string) => (await view(id, who))?.plans.find((p) => p.id === shared);
    expect(await plan(ann)).toMatchObject({ people: [ann], unanswered: [bob], huntDays: [{ userId: ann }] });
    expect((await view(id, bob))?.plans.map((p) => p.id)).toContain(bobs);
    expect((await stores.trips.list(bob, TODAY)).coming[0]?.huntIds.filter((h) => h === far)).toEqual([far]);
    await stores.trips.setItemMe(id, shared, bob, true);
    expect((await plan(ann))?.people).toEqual([ann, bob]);
  });

  it('keeps one’s hidden hunt apart from another’s visible one, and never opens someone else’s to everyone', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', hunts: [] });
    await stores.trips.setMe(id, cal, { status: 'going', hunts: [] });
    await stores.trips.setPerson(id, ann, cal, true);
    const own = { kind: 'hunt', huntId: labels.get('farBearArchery') ?? 0, note: '' } as const;
    const seen = await stores.trips.addItem(id, ann, { ...own, audience: 'one', people: [], seenBy: 'trip' });
    // Bob and Cal keep it to themselves: it doesn't join Ann's, which everyone sees.
    const hidden = await stores.trips.addItem(id, bob, { ...own, audience: 'some', people: [cal], seenBy: 'me' });
    expect(hidden).not.toBe(seen);
    expect((await view(id, ann))?.plans.find((p) => p.id === seen)?.people).toEqual([ann]);
    // Cal, only on Bob's, adds it for everyone: Ann's becomes the trip's and Bob's stays hidden.
    expect(await stores.trips.addItem(id, cal, { ...own, audience: 'everyone', people: [], seenBy: 'trip' })).toBe(
      seen,
    );
    const annSees = await view(id, ann);
    expect(annSees?.plans.map((p) => p.id)).not.toContain(hidden);
    expect(annSees?.plans.find((p) => p.id === seen)?.people).not.toContain(bob);
  });

  it('gives a plan to the next person who hasn’t the same hunt themselves', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going', hunts: [] });
    await stores.trips.setMe(id, cal, { status: 'going', hunts: [] });
    const own = { kind: 'hunt', huntId: labels.get('farBearArchery') ?? 0, note: '' } as const;
    const bobs = await stores.trips.addItem(id, bob, { ...own, audience: 'one', people: [], seenBy: 'me' });
    const anns = await stores.trips.addItem(id, ann, { ...own, audience: 'some', people: [bob, cal], seenBy: 'me' });
    await stores.trips.setItemMe(id, anns, ann, false);
    expect((await view(id, cal))?.plans.find((p) => p.id === anns)?.addedBy).toBe(cal);
    await stores.trips.setItemMe(id, anns, cal, false);
    // Only Bob is left, who has his own.
    expect((await view(id, bob))?.plans.filter((p) => p.hunt?.id === own.huntId).map((p) => p.id)).toEqual([bobs]);
  });

  it('“I’m in” with none of the others’ days in one’s dates gives the hunt’s own days there; outside them it is refused', async () => {
    const id = await annTrip(); // Ann is on the archery hunt Oct 8–10 here; it runs to Oct 16.
    await stores.trips.setMe(id, bob, { status: 'going', from: '2026-10-12', to: '2026-10-14', hunts: [] });
    const [first, second] = (await view(id, bob))?.plans ?? [];
    await stores.trips.setItemMe(id, first?.id ?? 0, bob, true);
    expect(await stores.marks.list(bob)).toMatchObject([
      { huntId: archery(), status: 'going', days: [{ from: '2026-10-12', to: '2026-10-14' }] },
    ]);
    await expect(stores.trips.setItemMe(id, second?.id ?? 0, bob, true)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    // The refused answer isn't kept.
    expect((await view(id, bob))?.plans[1]?.people).toEqual([ann]);
    expect(await stores.marks.list(bob)).toHaveLength(1);
  });

  it('leaves the trip’s camp when someone stays elsewhere, and comes back to it', async () => {
    const id = await annTrip();
    const camp = await stores.trips.addItem(id, ann, {
      kind: 'tent',
      audience: 'everyone',
      people: [],
      seenBy: 'trip',
      note: '',
      name: 'Camp',
      spot: spot(),
      days: null,
    });
    const atCamp = async (): Promise<readonly string[] | undefined> =>
      (await view(id, ann))?.plans.find((p) => p.id === camp)?.people;
    await stores.trips.setMe(id, bob, { status: 'going', stay: 'own' });
    expect(await atCamp()).toEqual([ann]);
    await stores.trips.setItemMe(id, camp, bob, true);
    expect(await atCamp()).toEqual([ann, bob]);
    // Saving the same choice again keeps that answer; another choice starts afresh.
    await stores.trips.setMe(id, bob, { status: 'going', stay: 'own', from: '2026-10-09', to: '2026-10-20' });
    expect(await atCamp()).toEqual([ann, bob]);
    await stores.trips.setMe(id, bob, { status: 'going', stay: 'none' });
    expect(await atCamp()).toEqual([ann]);
    await stores.trips.setMe(id, bob, { status: 'going', stay: 'camp' });
    expect(await atCamp()).toEqual([ann, bob]);
  });

  it('refuses a change made on an older rev; a fresh one goes through', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going' });
    await stores.trips.setPerson(id, ann, bob, true);
    const camp = await stores.trips.addItem(id, ann, {
      kind: 'tent',
      audience: 'everyone',
      people: [],
      seenBy: 'trip',
      note: '',
      name: 'Camp',
      spot: spot(),
      days: null,
    });
    const rev = (await view(id, bob))?.plans.find((p) => p.id === camp)?.rev ?? 0;
    await stores.trips.updateItem(id, camp, ann, { rev, name: 'Upper camp' });
    await expect(stores.trips.updateItem(id, camp, bob, { rev, name: 'Lower camp' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const now = (await view(id, bob))?.plans.find((p) => p.id === camp);
    expect(now?.name).toBe('Upper camp');
    await stores.trips.updateItem(id, camp, bob, { rev: now?.rev ?? 0, name: 'Lower camp' });
    const tripRev = (await view(id, ann))?.rev ?? 0;
    await stores.trips.update(id, bob, { rev: tripRev, name: 'Renamed' });
    // A pin added after the rename doesn't make the next rename stale; another rename does.
    await expect(stores.trips.update(id, ann, { rev: tripRev, name: 'Again' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await stores.trips.changes(id, ann, tripRev)).toMatchObject({ planChanged: true });
  });

  it('passes the trip on when the maker leaves, and gives a removed person a 404', async () => {
    const id = await annTrip();
    await stores.trips.setMe(id, bob, { status: 'going' });
    await stores.trips.setMe(id, cal, { status: 'going' });
    await stores.trips.addItem(id, ann, {
      kind: 'spot',
      audience: 'one',
      people: [],
      seenBy: 'me',
      note: '',
      name: 'Mine',
      spot: spot(),
      days: null,
    });
    await stores.trips.setMe(id, ann, { status: 'left' });
    expect(await stores.trips.get(id, ann)).toBeNull();
    const bobSees = await view(id, bob);
    expect(bobSees?.me.role).toBe('maker');
    expect(bobSees?.plans.every((p) => p.addedBy === bob)).toBe(true);
    expect(bobSees?.plans.map((p) => p.name)).not.toContain('Mine');
    await stores.trips.removePerson(id, bob, cal);
    expect(await stores.trips.get(id, cal)).toBeNull();
    // The last one leaving deletes the trip.
    await stores.trips.setMe(id, bob, { status: 'left' });
    expect((await stores.trips.list(bob, TODAY)).coming).toEqual([]);
  });

  it('leaves every trip before an account is deleted', async () => {
    const shared = await annTrip();
    await stores.trips.setMe(shared, bob, { status: 'going' });
    const alone = (
      await stores.trips.create(
        ann,
        { name: 'Alone', from: '2026-10-01', to: '2026-10-02', hunts: [], invite: [], note: '' },
        TODAY,
      )
    ).id;
    await stores.trips.leaveAll(ann);
    expect((await view(shared, bob))?.me.role).toBe('maker');
    expect(await stores.trips.get(alone, ann)).toBeNull();
    expect((await stores.trips.list(ann, TODAY)).coming).toEqual([]);
  });

  it('moves a plan when a re-import merges its hunt into another, merging its people', async () => {
    const hunt = (over: Partial<HuntInput>): HuntInput => ({
      location_type: 'WMA',
      location_name: 'Merge WMA',
      counties: [],
      animal: 'Deer',
      weapon_type: 'Archery',
      start_date: '2026-11-01',
      end_date: '2026-11-05',
      specifications: [],
      bag_limit_notes: '',
      source_page: 1,
      source_text: 'short',
      publicLandKey: null,
      ...over,
    });
    const season = (records: HuntInput[]): SeasonImport => ({
      seasonStartYear: 2026,
      sourceFile: 'm.pdf',
      fileSha256: 'm',
      llmCalls: 0,
      warnings: [],
      records,
    });
    await stores.hunts.importSeason(
      season([hunt({}), hunt({ start_date: '2026-11-06', end_date: '2026-11-30', source_text: 'long' })]),
    );
    const all = await listAll(stores);
    const short = all.find((h) => h.source_text === 'short')?.id ?? 0;
    const long = all.find((h) => h.source_text === 'long')?.id ?? 0;
    const { id } = await stores.trips.create(
      ann,
      {
        name: 'Nov',
        from: '2026-11-01',
        to: '2026-11-20',
        hunts: [{ huntId: short }, { huntId: long }],
        invite: [],
        note: '',
      },
      TODAY,
    );
    await stores.hunts.importSeason(season([hunt({ start_date: '2026-11-01', end_date: '2026-11-30' })]));
    const left = (await listAll(stores)).filter((h) => h.id === short || h.id === long).map((h) => h.id);
    expect(left).toHaveLength(1);
    const trip = await view(id, ann);
    expect(trip?.plans.map((p) => p.hunt?.id)).toEqual(left);
    expect(trip?.plans[0]?.people).toEqual([ann]);
  });
});

describe('placeOf', () => {
  let stores: Stores;
  const counties: CountyOutlines = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Bibb' },
        geometry: { type: 'Polygon', coordinates: [square(-84.5, 32.5, -83.5, 33.5)] },
      },
    ],
  };

  beforeEach(async () => {
    const ctx = authApp();
    stores = ctx.stores;
    await seedHunts(stores);
    // Near WMA: a big square with a hole; Far WMA: a small square inside it.
    await stores.publicLands.replaceGeometries('NEAR WMA', 'shapes.geojson', [
      { type: 'Polygon', coordinates: [square(-84.2, 32.8, -83.8, 33.2), square(-84.05, 33.05, -84.0, 33.1)] },
    ]);
    await stores.publicLands.replaceGeometries('FAR WMA', 'shapes.geojson', [
      { type: 'Polygon', coordinates: [square(-84.15, 32.85, -84.1, 32.9)] },
    ]);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('finds the land and county under a pin; the smaller land wins', async () => {
    expect(await placeOf(stores, counties, 32.95, -83.9)).toEqual({
      publicLandId: expect.any(Number) as number,
      landName: 'Near WMA',
      county: 'Bibb',
    });
    expect((await placeOf(stores, counties, 32.87, -84.12)).landName).toBe('Far WMA');
  });

  it('finds no land in a hole, and nothing at all in Florida', async () => {
    expect((await placeOf(stores, counties, 33.07, -84.02)).landName).toBeNull();
    expect(await placeOf(stores, counties, 30.4, -84.3)).toEqual({ publicLandId: null, landName: null, county: null });
  });

  it('counts a point on the border as inside', async () => {
    expect((await placeOf(stores, counties, 32.8, -84.0)).landName).toBe('Near WMA');
  });
});

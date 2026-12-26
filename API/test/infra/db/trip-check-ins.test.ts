import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckInInput, Stores, TripItemInput, TripSpot } from '../../../src/domain/stores.js';
import type * as TripEvents from '../../../src/domain/trip-events.js';
import { MAX_CHECK_INS } from '../../../src/domain/trip-events.js';
import { visibleLog, visibleTrip } from '../../../src/domain/trips.js';
import { authApp, inviteVia, type AuthApp } from '../../helpers/auth.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';

// The real limit takes seconds to reach.
vi.mock('../../../src/domain/trip-events.js', async (importOriginal) => ({
  ...(await importOriginal<typeof TripEvents>()),
  MAX_CHECK_INS: 12,
}));

const START = '2026-10-10T12:00:00.000Z';
const HOUR = 60 * 60_000;

const spot = (over: Partial<TripSpot> = {}): TripSpot => ({
  lat: 33.0,
  lon: -84.0,
  radiusM: null,
  publicLandId: null,
  county: null,
  ...over,
});

describe('check-ins (SqliteTripStore)', () => {
  let ctx: AuthApp;
  let stores: Stores;
  let ann: string;
  let bob: string;
  let cal: string;
  let trip: number;
  let sent = 0;

  /** Moves the clock, as time passing on the server. */
  const later = (ms: number): void => {
    vi.setSystemTime(Date.now() + ms);
  };
  const input = (over: Partial<CheckInInput> = {}): CheckInInput => ({
    clientId: `check-in-${String(++sent)}`,
    what: 'leaving',
    where: null,
    at: new Date().toISOString(),
    sentAt: null,
    backBy: null,
    vehicle: null,
    note: '',
    phone: null,
    ...over,
  });
  const pin = (over: Partial<Exclude<TripItemInput, { kind: 'hunt' }>> = {}): TripItemInput => ({
    kind: 'spot',
    audience: 'one',
    people: [],
    seenBy: 'trip',
    note: '',
    name: 'Food plot stand',
    spot: spot({ lat: 33.0123, lon: -84.0456 }),
    days: null,
    ...over,
  });
  const view = async (who: string) => {
    const state = await stores.trips.get(trip, who);
    return state && visibleTrip(state, { userId: who });
  };
  const statusSeenBy = async (who: string, of: string) => (await view(who))?.now.find((s) => s.userId === of);
  const log = async (who: string, after = 0) => {
    const changes = await stores.trips.changes(trip, who, after);
    return changes?.log ? visibleLog(changes.log.trip, changes.log.events, { userId: who }, after) : null;
  };
  const home = (who: string) => stores.trips.checkIn(trip, who, input({ what: 'home' }));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(START) });
    ctx = authApp();
    stores = ctx.stores;
    await seedHunts(stores);
    ann = (await inviteVia(ctx.auth, 'ann@example.org', 'user')).userId;
    bob = (await inviteVia(ctx.auth, 'bob@example.org', 'user')).userId;
    cal = (await inviteVia(ctx.auth, 'cal@example.org', 'user')).userId;
    for (const friend of [bob, cal]) {
      await stores.friends.request(ann, friend);
      await stores.friends.accept(friend, ann);
    }
    trip = (
      await stores.trips.create(
        ann,
        { name: 'Weekend', from: '2026-10-10', to: '2026-10-12', hunts: [], invite: [bob, cal], note: '' },
        '2026-10-10',
      )
    ).id;
    await stores.trips.setMe(trip, bob, { status: 'going' });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await stores.close();
  });

  it('checks in, once for each client id, and everyone going sees it', async () => {
    const stand = await stores.trips.addItem(trip, bob, pin());
    const first = input({
      what: 'arrived',
      where: { itemId: stand },
      backBy: '2026-10-10T22:30:00.000Z',
      note: 'Good wind',
    });
    const before = (await view(ann))?.rev ?? 0;
    const id = await stores.trips.checkIn(trip, bob, first);
    expect(await stores.trips.checkIn(trip, bob, first)).toBe(id);
    expect((await view(ann))?.rev).toBe(before + 1);
    expect(await statusSeenBy(ann, bob)).toMatchObject({
      state: 'arrived',
      place: { kind: 'plan', itemId: stand, name: 'Food plot stand' },
      since: START,
      backBy: '2026-10-10T22:30:00.000Z',
      heard: null,
    });
    expect(await log(ann)).toMatchObject({ events: [{ id, kind: 'arrived', note: 'Good wind' }], removed: [] });
    // Only new lines after a `rev`, and none at all without a change; the plan itself didn't change.
    expect(await stores.trips.changes(trip, ann, before)).toMatchObject({ planChanged: false });
    expect(await stores.trips.changes(trip, ann, before + 1)).toEqual({
      rev: before + 1,
      planChanged: false,
      hasMore: false,
      log: null,
    });
    // Someone invited sees no check-ins until they join.
    expect((await view(cal))?.now).toEqual([]);
    expect(await log(cal)).toEqual({ events: [], removed: [] });
    await expect(stores.trips.checkIn(trip, cal, input())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('orders check-ins by when they were tapped, and never takes a time ahead of the clock', async () => {
    later(6 * HOUR);
    await home(bob);
    await stores.trips.checkIn(trip, bob, input({ at: START }));
    expect((await statusSeenBy(ann, bob))?.state).toBe('home');
    expect((await log(ann))?.events.map((e) => e.kind)).toEqual(['leaving', 'home']);
    const now = new Date().toISOString();
    await stores.trips.checkIn(trip, ann, input({ at: '2027-01-01T00:00:00.000Z' }));
    expect((await statusSeenBy(bob, ann))?.since).toBe(now);
  });

  it('says when a check-in waited for a signal, to everyone on the trip', async () => {
    const tapped = new Date().toISOString();
    later(2 * HOUR);
    const got = new Date().toISOString();
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { words: 'the lake' }, at: tapped }));
    for (const who of [ann, bob]) {
      expect(await statusSeenBy(who, bob)).toMatchObject({ since: tapped, receivedAt: got });
      expect((await log(who))?.events.at(-1)).toMatchObject({ at: tapped, receivedAt: got });
    }
    // One that comes at once waited for nothing.
    later(HOUR);
    await stores.trips.checkIn(trip, bob, input({ at: new Date(Date.now() - 60_000).toISOString() }));
    expect((await statusSeenBy(ann, bob))?.receivedAt).toBeNull();
  });

  it('takes the phone’s place with a check-in, once, and never refuses the check-in for it', async () => {
    const phone = { lat: 33.4567, lon: -84.1, accuracyM: 9, at: START, county: 'Henry' };
    const HAS_ONE = 'This check-in has a place';
    const again = (id: number) => stores.trips.savePhonePlace(trip, id, bob, phone);
    later(3 * HOUR);
    const first = input({ at: START, phone });
    const id = await stores.trips.checkIn(trip, bob, first);
    await expect(again(id)).rejects.toThrow(HAS_ONE);
    expect(await stores.trips.checkIn(trip, bob, { ...first, phone: { ...phone, lat: 34 } })).toBe(id);
    expect(JSON.stringify([await view(ann), await log(ann), await view(bob)])).not.toContain('33.4567');

    // Sent again with the place it didn't have yet: added soon after.
    const second = input();
    const added = await stores.trips.checkIn(trip, bob, second);
    expect(await stores.trips.checkIn(trip, bob, { ...second, phone })).toBe(added);
    await expect(again(added)).rejects.toThrow(HAS_ONE);
    // Not later, and not to one taken back.
    const third = input();
    const late = await stores.trips.checkIn(trip, bob, third);
    later(HOUR);
    expect(await stores.trips.checkIn(trip, bob, { ...third, phone })).toBe(late);
    await expect(again(late)).rejects.toThrow('too late');
    const fourth = input();
    const undone = await stores.trips.checkIn(trip, bob, fourth);
    await stores.trips.undoCheckIn(trip, undone, bob);
    expect(await stores.trips.checkIn(trip, bob, { ...fourth, phone })).toBe(undone);
    await expect(again(undone)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('names the trips a phone keeps: a week either side of one’s own dates, or still out', async () => {
    const kept = async (who: string, today: string) =>
      (await stores.userBootstrap(who, today)).phoneTrips.map((t) => t.id);
    expect(await kept(bob, '2026-10-02')).toEqual([]);
    expect(await kept(bob, '2026-10-03')).toEqual([trip]);
    expect(await kept(bob, '2026-10-19')).toEqual([trip]);
    expect(await kept(bob, '2026-10-20')).toEqual([]);
    // Someone only invited has none.
    expect(await kept(cal, '2026-10-10')).toEqual([]);
    const before = (await stores.userBootstrap(bob, '2026-10-10')).phoneTrips[0]?.rev ?? 0;
    await stores.trips.checkIn(trip, bob, input());
    expect((await stores.userBootstrap(bob, '2026-10-20')).phoneTrips).toEqual([{ id: trip, rev: before + 1 }]);
    await home(bob);
    await home(ann);
    expect(await kept(bob, '2026-10-20')).toEqual([]);
  });

  it('refuses a time to be back that is before the check-in, or weeks away', async () => {
    for (const backBy of ['2026-10-10T11:00:00.000Z', '2026-10-30T12:00:00.000Z']) {
      await expect(stores.trips.checkIn(trip, bob, input({ backBy }))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
  });

  it('says where someone left from, also after the pin is renamed and removed', async () => {
    const stand = await stores.trips.addItem(trip, bob, pin());
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { itemId: stand } }));
    later(HOUR);
    await stores.trips.checkIn(trip, bob, input({ where: { words: 'the truck' } }));
    const rev = (await view(bob))?.plans.find((p) => p.id === stand)?.rev ?? 0;
    await stores.trips.updateItem(trip, stand, bob, { rev, name: 'Old stand' });
    await stores.trips.removeItem(trip, stand, bob, (await view(bob))?.rev ?? 0);
    expect((await log(ann))?.events.at(-1)).toMatchObject({
      from: { name: 'Food plot stand', itemId: null },
      place: { kind: 'words', name: 'the truck' },
    });
  });

  it('shows a place kept from someone only as a private spot, in every part of the answer', async () => {
    await stores.trips.setMe(trip, cal, { status: 'going' });
    const stand = await stores.trips.addItem(
      trip,
      bob,
      pin({ audience: 'some', people: [cal], seenBy: 'followers', name: 'Secret ridge' }),
    );
    await stores.trips.checkIn(
      trip,
      bob,
      input({ what: 'arrived', where: { itemId: stand }, vehicle: { here: true } }),
    );
    later(HOUR);
    await stores.trips.checkIn(trip, bob, input({ where: { home: true } }));
    const annReads = JSON.stringify([await view(ann), await log(ann)]);
    expect(annReads).not.toContain('Secret ridge');
    expect(annReads).not.toContain('33.0123');
    expect((await statusSeenBy(ann, bob))?.vehicle).toMatchObject({ place: { kind: 'private' }, spot: null, note: '' });
    expect((await log(ann))?.events.at(-1)?.from).toEqual({ kind: 'private', itemId: null, name: null, area: null });
    expect((await log(cal))?.events.at(-1)?.from?.name).toBe('Secret ridge');
    expect((await statusSeenBy(cal, bob))?.vehicle?.spot).toEqual({ lat: 33.0123, lon: -84.0456 });
  });

  it('keeps a place hidden after its pin is hidden, then removed', async () => {
    await stores.trips.setMe(trip, cal, { status: 'going' });
    const stand = await stores.trips.addItem(trip, bob, pin({ audience: 'some', people: [cal], name: 'Secret ridge' }));
    await stores.trips.checkIn(
      trip,
      bob,
      input({ what: 'arrived', where: { itemId: stand }, vehicle: { here: true } }),
    );
    expect((await statusSeenBy(ann, bob))?.place?.name).toBe('Secret ridge');
    const rev = (await view(bob))?.plans.find((p) => p.id === stand)?.rev ?? 0;
    await stores.trips.updateItem(trip, stand, bob, { rev, seenBy: 'me' });
    const annReads = async () => JSON.stringify([await view(ann), await log(ann)]);
    expect(await annReads()).not.toContain('Secret ridge');
    await stores.trips.removeItem(trip, stand, bob, (await view(bob))?.rev ?? 0);
    expect(await annReads()).not.toContain('Secret ridge');
    expect(await annReads()).not.toContain('33.0123');
    for (const who of [bob, cal]) {
      expect(await statusSeenBy(who, bob)).toMatchObject({
        place: { name: 'Secret ridge' },
        vehicle: { spot: { lat: 33.0123, lon: -84.0456 } },
      });
    }
  });

  it('puts a phone’s wrong clock right, so its owner’s own check-in wins', async () => {
    await stores.trips.heard(trip, ann, bob, { clientId: 'heard-bob-1', how: 'home', backBy: null });
    later(60_000);
    const slow = new Date(Date.now() - 120_000).toISOString();
    await stores.trips.checkIn(trip, bob, input({ where: { words: 'the lake' }, at: slow, sentAt: slow }));
    expect(await statusSeenBy(ann, bob)).toMatchObject({ state: 'leaving', since: new Date().toISOString() });
  });

  it('someone who was home safe, left and joined again isn’t home from it yet', async () => {
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { words: 'the lake' } }));
    later(HOUR);
    await home(bob);
    await stores.trips.setMe(trip, bob, { status: 'left' });
    // Nobody going has checked in: the trip hasn't begun for them.
    later(HOUR);
    await stores.trips.invite(trip, ann, [bob]);
    await stores.trips.setMe(trip, bob, { status: 'going' });
    expect(await statusSeenBy(ann, bob)).toBeUndefined();
    await home(ann);
    expect((await view(ann))?.endedAt).toBeNull();
    // The log keeps what was said before.
    expect((await log(ann))?.events).toHaveLength(3);
  });

  it('a trip on which only someone who left had checked in can be deleted', async () => {
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { words: 'the lake' } }));
    await home(bob);
    await stores.trips.setMe(trip, bob, { status: 'left' });
    await stores.trips.remove(trip, ann);
    expect(await view(ann)).toBeNull();
  });

  it('answers for someone else’s hidden plan as for one that isn’t there', async () => {
    const hidden = await stores.trips.addItem(trip, bob, pin({ seenBy: 'me' }));
    for (const itemId of [hidden, 99_999]) {
      await expect(
        stores.trips.checkIn(trip, ann, input({ what: 'arrived', where: { itemId } })),
      ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'No such plan on this trip' });
    }
  });

  it('takes a check-in back for 10 seconds, with its vehicle, and only for whoever sent it', async () => {
    const gate = await stores.trips.addItem(trip, bob, pin({ kind: 'parking', name: 'Gate 4' }));
    await stores.trips.checkIn(
      trip,
      bob,
      input({ what: 'arrived', where: { words: 'Gas station' }, vehicle: { itemId: gate } }),
    );
    later(HOUR);
    const wrong = input({ what: 'arrived', where: { words: 'Wrong place' }, vehicle: { elsewhere: 'The church' } });
    const id = await stores.trips.checkIn(trip, bob, wrong);
    expect((await statusSeenBy(ann, bob))?.vehicle?.place.name).toBe('The church');
    const rev = (await view(ann))?.rev ?? 0;
    await expect(stores.trips.undoCheckIn(trip, id, ann)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    later(9_000);
    await stores.trips.undoCheckIn(trip, id, bob);
    expect(await statusSeenBy(ann, bob)).toMatchObject({
      place: { name: 'Gas station' },
      vehicle: { place: { name: 'Gate 4' }, spot: { lat: 33.0123 } },
    });
    expect(await log(ann, rev)).toEqual({ events: [], removed: [id] });
    expect(JSON.stringify(await stores.trips.changes(trip, ann, 0))).not.toContain('Wrong place');
    // Sending it again doesn't bring it back.
    expect(await stores.trips.checkIn(trip, bob, wrong)).toBe(id);
    expect((await statusSeenBy(ann, bob))?.place?.name).toBe('Gas station');

    const kept = await stores.trips.checkIn(trip, bob, input());
    later(20_000);
    await expect(stores.trips.undoCheckIn(trip, kept, bob)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('lets someone else say a person is OK or home, and the person’s next check-in wins', async () => {
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { words: 'the creek' } }));
    later(HOUR);
    const heard = (how: 'out' | 'home') => ({ clientId: `heard-${String(++sent)}`, how, backBy: null });
    await stores.trips.heard(trip, ann, bob, heard('out'));
    expect(await statusSeenBy(ann, bob)).toMatchObject({
      state: 'arrived',
      place: { name: 'the creek' },
      heard: { by: { id: ann } },
    });
    await stores.trips.heard(trip, ann, bob, heard('home'));
    expect(await statusSeenBy(bob, bob)).toMatchObject({ state: 'home', heard: { by: { id: ann } } });
    later(HOUR);
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { words: 'the creek' } }));
    expect(await statusSeenBy(ann, bob)).toMatchObject({ state: 'arrived', heard: null });
    await expect(stores.trips.heard(trip, bob, bob, heard('home'))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(stores.trips.heard(trip, bob, cal, heard('home'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('ends when everyone going is home safe, and comes back with a new check-in', async () => {
    const on = async (who: string) => (await stores.userBootstrap(who, '2026-10-11')).tripNow;
    expect((await on(bob))?.state).toBeNull();
    await stores.trips.checkIn(trip, bob, input({ where: { words: 'the lease' } }));
    expect(await on(bob)).toMatchObject({ state: 'leaving', place: 'the lease' });
    later(HOUR);
    await home(bob);
    expect(await on(bob)).toBeNull();
    // Ann never checked in, so the trip is still open.
    expect((await view(ann))?.endedAt).toBeNull();
    const last = await home(ann);
    expect((await view(ann))?.endedAt).toBe(new Date().toISOString());
    await stores.trips.undoCheckIn(trip, last, ann);
    expect((await view(ann))?.endedAt).toBeNull();
    await home(ann);
    later(HOUR);
    await stores.trips.checkIn(trip, bob, input());
    expect((await view(ann))?.endedAt).toBeNull();
    expect((await on(bob))?.state).toBe('leaving');
  });

  it('someone out can’t leave, be taken off or have the trip deleted; home safe they can', async () => {
    await stores.trips.checkIn(trip, bob, input());
    for (const refused of [
      stores.trips.setMe(trip, bob, { status: 'left' }),
      stores.trips.removePerson(trip, ann, bob),
      stores.trips.remove(trip, ann),
    ]) {
      await expect(refused).rejects.toMatchObject({ code: 'CONFLICT' });
    }
    later(HOUR);
    await home(bob);
    await home(ann);
    await stores.trips.setMe(trip, bob, { status: 'left' });
    expect((await view(ann))?.people.map((p) => p.user.id)).toEqual([ann, cal]);
    // What Bob said stays in the log.
    expect((await log(ann))?.events.map((e) => e.about.id)).toEqual([bob, bob, ann]);
    await stores.trips.remove(trip, ann);
    expect(await view(ann)).toBeNull();
  });

  it('ends when the last one not home leaves, and their account can go while they are out', async () => {
    await stores.trips.checkIn(
      trip,
      bob,
      input({ what: 'arrived', where: { words: 'camp' }, vehicle: { here: true } }),
    );
    await home(ann);
    expect((await view(ann))?.endedAt).toBeNull();
    await stores.trips.leaveAll(bob);
    expect((await view(ann))?.endedAt).not.toBeNull();
    expect((await stores.trips.get(trip, ann))?.vehicles).toEqual([]);
  });

  it('takes a phone’s place once, soon after a check-in, and shows it to nobody', async () => {
    const place = { lat: 31.4159, lon: -85.2718, accuracyM: 12, at: null, county: null };
    const id = await stores.trips.checkIn(trip, bob, input());
    const rev = (await view(ann))?.rev;
    await expect(stores.trips.savePhonePlace(trip, id, ann, place)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await stores.trips.savePhonePlace(trip, id, bob, place);
    // Nobody is told that there is one.
    expect((await view(ann))?.rev).toBe(rev);
    await expect(stores.trips.savePhonePlace(trip, id, bob, place)).rejects.toMatchObject({ code: 'CONFLICT' });
    for (const who of [ann, bob]) {
      const all = JSON.stringify([
        await stores.trips.get(trip, who),
        await stores.trips.changes(trip, who, 0),
        await stores.trips.list(who, '2026-10-10'),
        await stores.userBootstrap(who, '2026-10-10'),
      ]);
      expect(all).not.toContain('31.4159');
      expect(all).not.toContain('85.2718');
    }
    const late = await stores.trips.checkIn(trip, bob, input());
    later(11 * 60_000);
    await expect(stores.trips.savePhonePlace(trip, late, bob, place)).rejects.toMatchObject({ code: 'CONFLICT' });
    const safe = await home(bob);
    await expect(stores.trips.savePhonePlace(trip, safe, bob, place)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('deletes phone places an hour after everyone is home, and not while someone is out', async () => {
    const place = { lat: 31.4159, lon: -85.2718, accuracyM: null, at: null, county: null };
    const saved = await stores.trips.checkIn(trip, bob, input());
    await stores.trips.savePhonePlace(trip, saved, bob, place);
    later(48 * HOUR);
    expect(await stores.trips.clearPhonePlaces(new Date())).toBe(0);
    await home(bob);
    await home(ann);
    later(HOUR - 60_000);
    expect(await stores.trips.clearPhonePlaces(new Date())).toBe(0);
    later(2 * 60_000);
    expect(await stores.trips.clearPhonePlaces(new Date())).toBe(1);
    expect(await stores.trips.clearPhonePlaces(new Date())).toBe(0);
  });

  it('deletes the phone places of whoever takes a check-in back or leaves', async () => {
    const place = { lat: 31.4159, lon: -85.2718, accuracyM: null, at: null, county: null };
    const undone = await stores.trips.checkIn(trip, bob, input());
    await stores.trips.savePhonePlace(trip, undone, bob, place);
    await stores.trips.undoCheckIn(trip, undone, bob);
    const kept = await stores.trips.checkIn(trip, bob, input());
    await stores.trips.savePhonePlace(trip, kept, bob, place);
    await home(bob);
    await stores.trips.setMe(trip, bob, { status: 'left' });
    await home(ann);
    later(2 * HOUR);
    expect(await stores.trips.clearPhonePlaces(new Date())).toBe(0);
  });

  it('puts a vehicle on the map, for those its owner lets see it, until they are home', async () => {
    const vehicle = {
      spot: { lat: 32.5, lon: -84.5 },
      area: 'Near WMA',
      seenBy: 'trip',
      note: 'Key on the tire',
    } as const;
    await stores.trips.setVehicle(trip, bob, vehicle);
    expect(await statusSeenBy(ann, bob)).toMatchObject({
      state: null,
      vehicle: { spot: { lat: 32.5, lon: -84.5 }, note: 'Key on the tire', place: { area: 'Near WMA' } },
    });
    later(1_000);
    await stores.trips.setVehicle(trip, bob, { ...vehicle, seenBy: 'me' });
    expect((await statusSeenBy(ann, bob))?.vehicle).toMatchObject({
      spot: null,
      note: '',
      place: { kind: 'private', name: null, area: 'Near WMA' },
    });
    expect((await statusSeenBy(bob, bob))?.vehicle?.spot).toEqual({ lat: 32.5, lon: -84.5 });
    await home(bob);
    expect((await statusSeenBy(bob, bob))?.vehicle).toBeNull();
  });

  it('gives no exact spot for a vehicle at a general area', async () => {
    const area = await stores.trips.addItem(trip, bob, pin({ spot: spot({ radiusM: 805 }) }));
    await stores.trips.checkIn(trip, bob, input({ what: 'arrived', where: { itemId: area }, vehicle: { here: true } }));
    expect((await statusSeenBy(ann, bob))?.vehicle).toMatchObject({ spot: null, place: { name: 'Food plot stand' } });
  });

  it('keeps when someone expects to be home to themselves, within reach of the trip', async () => {
    await stores.trips.setMe(trip, bob, { status: 'going', homeBy: '2026-10-13T00:00:00.000Z' });
    expect((await view(bob))?.homeBy).toBe('2026-10-13T00:00:00.000Z');
    expect(JSON.stringify(await view(ann))).not.toContain('2026-10-13T00:00');
    // Another change leaves it alone; null takes it back.
    await stores.trips.setMe(trip, bob, { status: 'going', stay: 'own' });
    expect((await view(bob))?.homeBy).not.toBeNull();
    await stores.trips.setMe(trip, bob, { status: 'going', homeBy: null });
    expect((await view(bob))?.homeBy).toBeNull();
    await expect(
      stores.trips.setMe(trip, bob, { status: 'going', homeBy: '2027-10-13T00:00:00.000Z' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('never refuses home safe, however many check-ins there are', async () => {
    for (let n = 0; n < MAX_CHECK_INS; n++) await stores.trips.checkIn(trip, bob, input());
    await expect(stores.trips.checkIn(trip, bob, input())).rejects.toMatchObject({ code: 'CONFLICT' });
    later(1_000);
    await home(bob);
    expect((await statusSeenBy(ann, bob))?.state).toBe('home');
  });
});

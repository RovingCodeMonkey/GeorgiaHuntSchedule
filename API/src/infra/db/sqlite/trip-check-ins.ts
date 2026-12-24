/**
 * Check-ins, where vehicles are, and where phones were (inside `SqliteTripStore`'s transactions). The rules and words
 * are `domain/trip-events.ts`'s. A phone's place is only ever written and deleted here: nothing reads one yet.
 */
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { CheckInInput, HeardInput, PhonePlace, TripNow, TripVehicleInput } from '../../../domain/stores.js';
import {
  CHECK_IN_UNDO_GRACE_MS,
  CHECK_IN_UNDO_MS,
  MAX_BACK_BY_DAYS,
  MAX_CHECK_INS,
  PHONE_PLACE_WINDOW_MS,
  PHONE_PLACES_KEPT_MS,
  placeWords,
  statusOf,
  tappedAt,
  tripIsOn,
  type PlaceState,
  type TripEventState,
  type TripVehicleState,
} from '../../../domain/trip-events.js';
import { canSeeItem, everyoneHome, goingMember, type TripItemState, type TripState } from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import type { SqliteTx } from './lookups.js';
import { tripEvents, tripMembers, tripPhonePlaces, trips, tripVehicles, user } from './schema.js';
import type { TripDb } from './trip-state.js';

type PlaceColumns = Pick<
  typeof tripEvents.$inferSelect,
  'placeKind' | 'itemId' | 'placeName' | 'placeArea' | 'placeSeenBy' | 'placePeople'
>;

const NO_PLACE: PlaceColumns = {
  placeKind: null,
  itemId: null,
  placeName: null,
  placeArea: null,
  placeSeenBy: 'trip',
  placePeople: null,
};

const toColumns = (place: PlaceState | null): PlaceColumns =>
  place === null
    ? NO_PLACE
    : {
        placeKind: place.kind,
        itemId: place.itemId,
        placeName: place.name,
        placeArea: place.area,
        placeSeenBy: place.seenBy,
        placePeople: place.people,
      };

const toPlace = (row: PlaceColumns): PlaceState | null =>
  row.placeKind === null
    ? null
    : {
        kind: row.placeKind,
        itemId: row.itemId,
        name: row.placeName ?? '',
        area: row.placeArea,
        seenBy: row.placeSeenBy,
        people: row.placePeople,
      };

const about = alias(user, 'about');
const by = alias(user, 'by_user');

/** Joins a line to the person it is about, when it is from after they joined (again). */
const sinceJoining = and(
  eq(tripMembers.tripId, tripEvents.tripId),
  eq(tripMembers.userId, tripEvents.aboutId),
  sql`${tripEvents.createdAt} >= coalesce(${tripMembers.joinedAt}, '')`,
);

/** Lines of a trip's log: all of them, or those with these ids. */
export function loadTripEvents(db: TripDb, tripId: number, ids?: readonly number[]): TripEventState[] {
  if (ids?.length === 0) return [];
  return db
    .select({
      e: tripEvents,
      about: { id: about.id, name: about.name, image: about.image },
      by: { id: by.id, name: by.name, image: by.image },
    })
    .from(tripEvents)
    .innerJoin(about, eq(about.id, tripEvents.aboutId))
    .leftJoin(by, eq(by.id, tripEvents.byId))
    .where(and(eq(tripEvents.tripId, tripId), ids ? inArray(tripEvents.id, [...ids]) : undefined))
    .all()
    .map((r) => ({
      id: r.e.id,
      about: r.about,
      by: r.by,
      kind: r.e.kind,
      place: toPlace(r.e),
      note: r.e.note,
      backBy: r.e.backBy,
      at: r.e.at,
      createdAt: r.e.createdAt,
      rev: r.e.rev,
      removed: r.e.removedAt !== null,
    }));
}

/**
 * The lines that say where each person is (`statusOf`): their latest check-in, and the latest "is OK" about them, since they
 * joined. Someone who was home safe, left and joined again isn't home from it yet.
 */
export function loadLatestEvents(db: TripDb, tripId: number): TripEventState[] {
  const ranked = db
    .select({
      id: tripEvents.id,
      n: sql<number>`row_number() over (partition by ${tripEvents.aboutId}, ${tripEvents.kind} = 'out' order by ${tripEvents.at} desc, ${tripEvents.id} desc)`.as(
        'n',
      ),
    })
    .from(tripEvents)
    .innerJoin(tripMembers, sinceJoining)
    .where(
      and(
        eq(tripEvents.tripId, tripId),
        isNull(tripEvents.removedAt),
        inArray(tripEvents.kind, ['leaving', 'arrived', 'home', 'out']),
      ),
    )
    .as('ranked');
  const ids = db.select({ id: ranked.id }).from(ranked).where(eq(ranked.n, 1)).all();
  return loadTripEvents(
    db,
    tripId,
    ids.map((r) => r.id),
  );
}

/** Where each person's vehicle is: the latest row of each. */
export function loadVehicles(db: TripDb, tripId: number): TripVehicleState[] {
  const seen = new Set<string>();
  return db
    .select()
    .from(tripVehicles)
    .where(eq(tripVehicles.tripId, tripId))
    .orderBy(desc(tripVehicles.since), desc(tripVehicles.id))
    .all()
    .flatMap((r) => {
      const place = toPlace(r);
      if (seen.has(r.userId) || !place) return [];
      seen.add(r.userId);
      return [{ userId: r.userId, place, lat: r.lat, lon: r.lon, note: r.note, since: r.since }];
    });
}

const kindNames: Readonly<Record<string, string>> = {
  tent: 'Tent',
  rv: 'RV',
  hotel: 'Hotel',
  cabin: 'Cabin',
  spot: 'Hunting spot',
  hike: 'Hike',
  parking: 'Parking',
  meet: 'Meet up',
};

/** A plan as a place someone names: a copy of its name, its area and who may see it. */
function placeOfItem(item: TripItemState): PlaceState {
  return {
    kind: 'plan',
    itemId: item.id,
    name: item.name.trim() || (item.hunt?.locationName ?? kindNames[item.kind] ?? item.kind),
    area: item.landName,
    seenBy: item.audience === 'everyone' ? 'trip' : item.seenBy,
    people: item.audience === 'everyone' ? null : item.people.filter((p) => p.on).map((p) => p.userId),
  };
}

const wordsPlace = (kind: 'home' | 'words', name: string): PlaceState => ({
  kind,
  itemId: null,
  name,
  area: null,
  seenBy: 'trip',
  people: null,
});

/** A plan this user may see; another's hidden one is a 404, as one that isn't there: its id says nothing. */
function seenItem(state: TripState, itemId: number, userId: string): TripItemState {
  const item = state.items.find((i) => i.id === itemId);
  if (!item || !canSeeItem(item, userId)) throw new NotFoundError('No such plan on this trip');
  return item;
}

/** An exact pin's spot. A general area gives none: its middle would read as the spot. */
const spotOfItem = (item: TripItemState): { lat: number | null; lon: number | null } =>
  item.radiusM === null ? { lat: item.lat, lon: item.lon } : { lat: null, lon: null };

/** The line this person already sent with this id, if any. */
function sentBefore(tx: SqliteTx, tripId: number, userId: string, clientId: string): number | null {
  const row = tx
    .select({ id: tripEvents.id, tripId: tripEvents.tripId })
    .from(tripEvents)
    .where(and(eq(tripEvents.byId, userId), eq(tripEvents.clientId, clientId)))
    .get();
  if (!row) return null;
  if (row.tripId !== tripId) throw new ConflictError('This check-in was sent for another trip');
  return row.id;
}

function checkBackBy(at: string, backBy: string | null): void {
  if (backBy === null) return;
  const ahead = Date.parse(backBy) - Date.parse(at);
  if (ahead <= 0) throw new ValidationError('Pick a time after this one');
  if (ahead > MAX_BACK_BY_DAYS * 24 * 60 * 60_000) {
    throw new ValidationError(`Pick a time within ${String(MAX_BACK_BY_DAYS)} days`);
  }
}

function checkRoom(tx: SqliteTx, tripId: number, aboutId: string): void {
  const n =
    tx
      .select({ n: count() })
      .from(tripEvents)
      .where(and(eq(tripEvents.tripId, tripId), eq(tripEvents.aboutId, aboutId)))
      .get()?.n ?? 0;
  if (n >= MAX_CHECK_INS)
    throw new ConflictError(`A trip can have at most ${String(MAX_CHECK_INS)} check-ins a person`);
}

/**
 * Ends the write: one more `rev` (the plan didn't change), and the trip ends when its last member is home safe, or is on
 * again when someone isn't after all. `now` is when the server learned it, so phone places stay an hour from then.
 */
export function settleTrip(tx: SqliteTx, state: TripState, rev: number, now: string): void {
  tx.update(trips).set({ rev }).where(eq(trips.id, state.id)).run();
  settleEnd(tx, state.id, now);
}

/** Sets or clears `ended_at` by who is home now. Call after any change to who is going or where they are. */
export function settleEnd(tx: SqliteTx, tripId: number, now: string): void {
  const ended = tx.select({ at: trips.endedAt }).from(trips).where(eq(trips.id, tripId)).get();
  if (!ended) return;
  const going = tx
    .select({ id: tripMembers.userId })
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.status, 'going')))
    .all()
    .map((m) => m.id);
  const home = everyoneHome({ latest: loadLatestEvents(tx, tripId) }, going);
  if (home && ended.at === null) tx.update(trips).set({ endedAt: now }).where(eq(trips.id, tripId)).run();
  if (!home && ended.at !== null) tx.update(trips).set({ endedAt: null }).where(eq(trips.id, tripId)).run();
}

/** Writes where someone's vehicle is. Of their earlier rows only the latest stays, for Undo. */
function writeVehicle(
  tx: SqliteTx,
  tripId: number,
  userId: string,
  row: PlaceColumns & { eventId: number | null; lat: number | null; lon: number | null; note: string; since: string },
): void {
  const [, ...older] = tx
    .select({ id: tripVehicles.id })
    .from(tripVehicles)
    .where(and(eq(tripVehicles.tripId, tripId), eq(tripVehicles.userId, userId)))
    .orderBy(desc(tripVehicles.since), desc(tripVehicles.id))
    .all()
    .map((r) => r.id);
  if (older.length > 0) tx.delete(tripVehicles).where(inArray(tripVehicles.id, older)).run();
  tx.insert(tripVehicles)
    .values({ tripId, userId, ...row })
    .run();
}

/** One check-in, with its vehicle. Sent twice with one `clientId`, the second changes nothing and gives the first's id. */
export function checkInTx(tx: SqliteTx, state: TripState, userId: string, input: CheckInInput): number {
  const before = sentBefore(tx, state.id, userId, input.clientId);
  if (before !== null) return before;
  const received = new Date();
  const now = received.toISOString();
  const at = tappedAt(input.at, input.sentAt, received);
  checkBackBy(at, input.backBy);
  if (input.what !== 'home') checkRoom(tx, state.id, userId);
  const { where, vehicle } = input;
  const item = where && 'itemId' in where ? seenItem(state, where.itemId, userId) : null;
  const place: PlaceState | null = item
    ? placeOfItem(item)
    : where === null || 'itemId' in where
      ? null
      : 'home' in where
        ? wordsPlace('home', 'Home')
        : wordsPlace('words', where.words);
  const rev = state.rev + 1;
  const id = tx
    .insert(tripEvents)
    .values({
      tripId: state.id,
      aboutId: userId,
      byId: userId,
      kind: input.what,
      ...toColumns(place),
      note: input.note,
      backBy: input.backBy,
      at,
      createdAt: now,
      clientId: input.clientId,
      rev,
    })
    .returning({ id: tripEvents.id })
    .get().id;
  if (vehicle !== null) {
    // "Right here" is the place they named, never where the phone is.
    const parked = 'itemId' in vehicle ? seenItem(state, vehicle.itemId, userId) : 'here' in vehicle ? item : null;
    const spot = parked ? placeOfItem(parked) : 'elsewhere' in vehicle ? wordsPlace('words', vehicle.elsewhere) : place;
    writeVehicle(tx, state.id, userId, {
      ...toColumns(spot),
      ...(parked ? spotOfItem(parked) : { lat: null, lon: null }),
      eventId: id,
      note: '',
      since: at,
    });
  }
  settleTrip(tx, state, rev, now);
  return id;
}

/** "Dale says Sam is home safe", or OK and still out. It counts from now; the person's own next check-in wins. */
export function heardTx(tx: SqliteTx, state: TripState, userId: string, aboutId: string, input: HeardInput): number {
  if (aboutId === userId) throw new ValidationError('Check in instead');
  const before = sentBefore(tx, state.id, userId, input.clientId);
  if (before !== null) return before;
  if (!goingMember(state, aboutId)) throw new NotFoundError('They are not on this trip');
  const now = new Date().toISOString();
  checkBackBy(now, input.backBy);
  if (input.how !== 'home') checkRoom(tx, state.id, aboutId);
  const rev = state.rev + 1;
  const id = tx
    .insert(tripEvents)
    .values({
      tripId: state.id,
      aboutId,
      byId: userId,
      kind: input.how,
      backBy: input.backBy,
      at: now,
      createdAt: now,
      clientId: input.clientId,
      rev,
    })
    .returning({ id: tripEvents.id })
    .get().id;
  settleTrip(tx, state, rev, now);
  return id;
}

/** Whoever sent a line takes it back, within the undo time. Its row stays without content; its phone place goes. */
export function undoTx(tx: SqliteTx, state: TripState, eventId: number, userId: string): void {
  const row = tx
    .select({ createdAt: tripEvents.createdAt, removedAt: tripEvents.removedAt })
    .from(tripEvents)
    .where(and(eq(tripEvents.id, eventId), eq(tripEvents.tripId, state.id), eq(tripEvents.byId, userId)))
    .get();
  if (!row) throw new NotFoundError('No such check-in');
  if (row.removedAt !== null) return;
  const now = new Date();
  if (now.getTime() - Date.parse(row.createdAt) > CHECK_IN_UNDO_MS + CHECK_IN_UNDO_GRACE_MS) {
    throw new ConflictError('It’s too late to undo this. Check in again to correct it.');
  }
  const rev = state.rev + 1;
  tx.update(tripEvents)
    .set({ ...NO_PLACE, note: '', backBy: null, removedAt: now.toISOString(), rev })
    .where(eq(tripEvents.id, eventId))
    .run();
  tx.delete(tripPhonePlaces).where(eq(tripPhonePlaces.eventId, eventId)).run();
  tx.delete(tripVehicles).where(eq(tripVehicles.eventId, eventId)).run();
  settleTrip(tx, state, rev, now.toISOString());
}

/** Someone's vehicle, put on the map. */
export function setVehicleTx(tx: SqliteTx, state: TripState, userId: string, input: TripVehicleInput): void {
  const now = new Date().toISOString();
  writeVehicle(tx, state.id, userId, {
    placeKind: 'spot',
    itemId: null,
    placeName: input.area ? `a spot in ${input.area}` : 'a spot on the map',
    placeArea: input.area,
    placeSeenBy: input.seenBy,
    // Theirs alone: only `seenBy` opens it to the others.
    placePeople: [userId],
    lat: input.spot.lat,
    lon: input.spot.lon,
    eventId: null,
    note: input.note,
    since: now,
  });
  tx.update(trips)
    .set({ rev: state.rev + 1 })
    .where(eq(trips.id, state.id))
    .run();
}

/**
 * Where the phone was at someone's own check-in: once, soon after it, and never at home. It changes no `rev`, so nobody
 * is told that there is one.
 */
export function savePhonePlaceTx(
  tx: SqliteTx,
  tripId: number,
  eventId: number,
  userId: string,
  place: PhonePlace,
): void {
  const row = tx
    .select({ kind: tripEvents.kind, createdAt: tripEvents.createdAt, saved: tripPhonePlaces.eventId })
    .from(tripEvents)
    .leftJoin(tripPhonePlaces, eq(tripPhonePlaces.eventId, tripEvents.id))
    .where(
      and(
        eq(tripEvents.id, eventId),
        eq(tripEvents.tripId, tripId),
        eq(tripEvents.byId, userId),
        eq(tripEvents.aboutId, userId),
        isNull(tripEvents.removedAt),
      ),
    )
    .get();
  if (!row) throw new NotFoundError('No such check-in');
  if (row.kind !== 'leaving' && row.kind !== 'arrived') throw new ValidationError('Home safe has no place');
  if (row.saved !== null) throw new ConflictError('This check-in has a place');
  const now = new Date();
  if (now.getTime() - Date.parse(row.createdAt) > PHONE_PLACE_WINDOW_MS) {
    throw new ConflictError('It’s too late for this check-in’s place');
  }
  const at = place.at !== null && place.at < now.toISOString() ? place.at : now.toISOString();
  tx.insert(tripPhonePlaces).values({ eventId, lat: place.lat, lon: place.lon, accuracyM: place.accuracyM, at }).run();
}

/** Someone is off the trip: nothing can need their phone's places or their vehicle's any more. */
export function forgetPerson(tx: SqliteTx, tripId: number, userId: string): void {
  const theirs = tx
    .select({ id: tripEvents.id })
    .from(tripEvents)
    .where(and(eq(tripEvents.tripId, tripId), eq(tripEvents.aboutId, userId)));
  tx.delete(tripPhonePlaces).where(inArray(tripPhonePlaces.eventId, theirs)).run();
  tx.delete(tripVehicles)
    .where(and(eq(tripVehicles.tripId, tripId), eq(tripVehicles.userId, userId)))
    .run();
}

/** Deletes the phone places of trips that ended an hour or more before `now`. Returns how many. */
export function clearPhonePlaces(db: SqliteDb, now: Date): number {
  const before = new Date(now.getTime() - PHONE_PLACES_KEPT_MS).toISOString();
  const over = db
    .select({ id: tripEvents.id })
    .from(tripEvents)
    .innerJoin(trips, eq(trips.id, tripEvents.tripId))
    .where(and(isNotNull(trips.endedAt), lt(trips.endedAt, before)));
  return db.delete(tripPhonePlaces).where(inArray(tripPhonePlaces.eventId, over)).run().changes;
}

/** Whether anyone going has checked in on the trip: it has begun, so it can't be deleted until everyone is home safe. */
export function hasBegun(tx: SqliteTx, tripId: number): boolean {
  return (
    tx
      .select({ id: tripEvents.id })
      .from(tripEvents)
      .innerJoin(tripMembers, sinceJoining)
      .where(and(eq(tripEvents.tripId, tripId), isNull(tripEvents.removedAt), eq(tripMembers.status, 'going')))
      .limit(1)
      .get() !== undefined
  );
}

/** The trip that is on for this user (`tripIsOn`), by their own dates: one they are out on first, then the latest to start. */
export function tripNow(
  db: SqliteDb,
  userId: string,
  window: { readonly today: string; readonly startsBy: string },
): TripNow | null {
  const from = sql<string>`coalesce(${tripMembers.fromDate}, ${trips.fromDate})`;
  const to = sql<string>`coalesce(${tripMembers.toDate}, ${trips.toDate})`;
  const checkedIn = sql`exists (select 1 from trip_events e where e.trip_id = ${trips.id} and e.about_id = ${userId} and e.removed_at is null)`;
  const rows = db
    .select({ id: trips.id, name: trips.name, from, to })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .where(
      and(
        eq(tripMembers.userId, userId),
        eq(tripMembers.status, 'going'),
        isNull(trips.endedAt),
        sql`((${from} <= ${window.startsBy} and ${to} >= ${window.today}) or ${checkedIn})`,
      ),
    )
    .all()
    .flatMap((trip) => {
      const status = statusOf(loadLatestEvents(db, trip.id).filter((e) => e.about.id === userId));
      return tripIsOn(trip, status?.state ?? null, window) ? [{ trip, status }] : [];
    })
    .sort(
      (a, b) =>
        (b.status?.since ?? '').localeCompare(a.status?.since ?? '') ||
        b.trip.from.localeCompare(a.trip.from) ||
        a.trip.id - b.trip.id,
    );
  const [first] = rows;
  if (!first) return null;
  const { trip, status } = first;
  return {
    ...trip,
    state: status && status.state !== 'home' ? status.state : null,
    place: status?.place ? placeWords(status.place) : null,
    backBy: status?.backBy ?? null,
  };
}

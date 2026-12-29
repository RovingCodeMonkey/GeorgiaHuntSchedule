/**
 * Check-ins, where vehicles are, and where phones were (inside `SqliteTripStore`'s transactions). The rules and words
 * are `domain/trip-events.ts`'s. A phone's place is only ever written and deleted here: `trip-due-state.ts` reads it.
 */
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, sql, type SQL } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import { phoneHomeMove, type PhoneHomeEffect } from '../../../domain/home-shortcut.js';
import type {
  CheckInInput,
  DueAnswerInput,
  HeardInput,
  PhonePlace,
  PhoneTrip,
  TripNow,
  TripVehicleInput,
} from '../../../domain/stores.js';
import { DUE_STEP, HOME_PLACE, isAlarm, LATER_MS } from '../../../domain/trip-due.js';
import {
  CHECK_IN_UNDO_GRACE_MS,
  CHECK_IN_UNDO_MS,
  isBack,
  MAX_BACK_BY_DAYS,
  MAX_CHECK_INS,
  PHONE_HOME_UNDO_MS,
  PHONE_PLACE_WINDOW_MS,
  PHONE_PLACES_KEPT_MS,
  PHONE_TRIP_DAYS,
  placeWords,
  statusOf,
  tappedAt,
  TRIP_STATES,
  tripIsOn,
  type PlaceState,
  type TripStateKind,
} from '../../../domain/trip-events.js';
import {
  addDays,
  canSeeItem,
  dueIn,
  duePlace,
  everyoneHome,
  goingMember,
  neverLeft,
  placeOfItem,
  statusIn,
  visibleTrip,
  type TripItemState,
  type TripState,
} from '../../../domain/trips.js';
import { mayHaveHeard } from '../../../domain/trip-followers.js';
import type { SqliteDb } from './client.js';
import type { SqliteTx } from './lookups.js';
import {
  outbox,
  tripDue,
  tripEvents,
  tripFollowers,
  tripMembers,
  tripPhonePlaces,
  trips,
  tripVehicles,
} from './schema.js';
import { afterLine, askPhoneHome, correctNotices, forgetDue, settleDue, type Sayer } from './trip-due.js';
import { loadLatestEvents, loadTripEvents, NO_PLACE, sinceJoining, toColumns, type PlaceColumns } from './trip-log.js';
import { loadTripState } from './trip-state.js';

const wordsPlace = (name: string): PlaceState => ({
  kind: 'words',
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

/** The columns that say who said a line. */
const saidBy = (by: Sayer): { byId: string | null; fromFollower: boolean; followerId: number | null } =>
  'userId' in by
    ? { byId: by.userId, fromFollower: false, followerId: null }
    : { byId: null, fromFollower: true, followerId: by.followerId };

const isFrom = (by: Sayer): SQL =>
  'userId' in by ? eq(tripEvents.byId, by.userId) : eq(tripEvents.followerId, by.followerId);

/** The line this person already sent with this id, if any. */
function sentBefore(tx: SqliteTx, tripId: number, by: Sayer, clientId: string): number | null {
  const row = tx
    .select({ id: tripEvents.id, tripId: tripEvents.tripId })
    .from(tripEvents)
    .where(and(isFrom(by), eq(tripEvents.clientId, clientId)))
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

/**
 * Sets or clears `ended_at` by who is home now. Call after any change to who is going or where they are. A trip whose log is
 * gone (90 days after it ended) stays ended: there is nothing left to say who was home.
 */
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
  if (home || ended.at === null) return;
  const log = tx
    .select({ id: tripEvents.id })
    .from(tripEvents)
    .where(and(eq(tripEvents.tripId, tripId), ne(tripEvents.kind, 'message')))
    .limit(1)
    .get();
  if (log) tx.update(trips).set({ endedAt: null }).where(eq(trips.id, tripId)).run();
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

/**
 * One check-in, with its vehicle and where the phone was. Sent twice with one `clientId`, the second adds at most the phone's
 * place, when the first came without one, and gives the first's id. `byPhone`: nobody tapped it (`domain/home-shortcut.ts`).
 */
export function checkInTx(
  tx: SqliteTx,
  state: TripState,
  userId: string,
  input: CheckInInput,
  { byPhone }: { readonly byPhone: boolean } = { byPhone: false },
): number {
  const by = { userId };
  const received = new Date();
  // Never a reason to refuse the check-in itself.
  const withPhone = (id: number): number => {
    const { phone } = input;
    if (!phone || phoneRefusal(phoneRow(tx, state.id, id, userId), received) !== null) return id;
    const taken = phone.at === null ? null : tappedAt(phone.at, input.sentAt, received);
    writePhonePlace(tx, state.id, id, userId, { ...phone, at: taken }, received);
    return id;
  };
  const before = sentBefore(tx, state.id, by, input.clientId);
  if (before !== null) return withPhone(before);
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
        ? HOME_PLACE
        : wordsPlace(where.words);
  const rev = state.rev + 1;
  const id = writeLine(tx, state, {
    aboutId: userId,
    by,
    kind: input.what,
    byPhone,
    place,
    note: input.note,
    backBy: input.backBy,
    at,
    createdAt: now,
    clientId: input.clientId,
  });
  if (vehicle !== null) {
    // "Right here" is the place they named, never where the phone is.
    const parked = 'itemId' in vehicle ? seenItem(state, vehicle.itemId, userId) : 'here' in vehicle ? item : null;
    const spot = parked ? placeOfItem(parked) : 'elsewhere' in vehicle ? wordsPlace(vehicle.elsewhere) : place;
    writeVehicle(tx, state.id, userId, {
      ...toColumns(spot),
      ...(parked ? spotOfItem(parked) : { lat: null, lon: null }),
      eventId: id,
      note: '',
      since: at,
    });
  }
  settleTrip(tx, state, rev, now);
  afterLine(tx, state, { id, aboutId: userId, by }, received);
  return withPhone(id);
}

interface NewLine {
  readonly aboutId: string;
  readonly by: Sayer;
  readonly kind: TripStateKind | 'phone_wrong';
  readonly byPhone?: boolean;
  readonly place: PlaceState | null;
  readonly note?: string;
  readonly backBy: string | null;
  readonly at: string;
  readonly createdAt: string;
  readonly clientId: string;
}

/** Writes a line of the log with the trip's next `rev`; returns its id. */
function writeLine(tx: SqliteTx, state: TripState, { place, by, ...line }: NewLine): number {
  return tx
    .insert(tripEvents)
    .values({ tripId: state.id, ...line, ...saidBy(by), ...toColumns(place), rev: state.rev + 1 })
    .returning({ id: tripEvents.id })
    .get().id;
}

/**
 * Answers "Are you back?": back at the place they were due (or home), an hour more from the tap, or they never left. Only
 * while the site is asking: after someone else answered, a stale page must not check them in.
 */
export function answerDueTx(tx: SqliteTx, state: TripState, userId: string, input: DueAnswerInput): number {
  const by = { userId };
  const before = sentBefore(tx, state.id, by, input.clientId);
  if (before !== null) return before;
  const due = dueIn(state, userId);
  if (!isAlarm(due) || (input.nonce !== undefined && input.nonce !== due.nonce)) {
    throw new ConflictError('This question is over. Check in instead.');
  }
  const received = new Date();
  const now = received.toISOString();
  // Nobody answers before they are asked: a phone's odd clock must not put the answer before what it answers.
  const tapped = tappedAt(input.at, input.sentAt, received);
  const at = due.askedAt !== null && tapped < due.askedAt ? due.askedAt : tapped;
  const home = due.what === 'home';
  const line = { aboutId: userId, by, at, createdAt: now, clientId: input.clientId, backBy: null };
  let id: number;
  if (input.answer === 'later') {
    checkRoom(tx, state.id, userId);
    const backBy = new Date(Date.parse(at) + LATER_MS).toISOString();
    id = writeLine(tx, state, { ...line, kind: 'out', place: home ? HOME_PLACE : null, backBy });
  } else if (input.answer === 'back') {
    id = writeLine(
      tx,
      state,
      home ? { ...line, kind: 'home', place: null } : { ...line, kind: 'arrived', place: duePlace(state, userId, due) },
    );
  } else {
    if (!neverLeft(statusIn(state, userId)))
      throw new ConflictError('You checked in on this trip. Say you’re home instead.');
    id = writeLine(tx, state, { ...line, kind: 'not_going', place: null });
  }
  settleTrip(tx, state, state.rev + 1, now);
  afterLine(tx, state, { id, aboutId: userId, by }, received);
  return id;
}

/**
 * "Dale says Sam is home safe", or OK and still out. It counts from now; the person's own next check-in wins. A follower may
 * say it once they were told, and has to have been checked as one.
 */
export function heardTx(tx: SqliteTx, state: TripState, by: Sayer, aboutId: string, input: HeardInput): number {
  if ('userId' in by && aboutId === by.userId) throw new ValidationError('Check in instead');
  const before = sentBefore(tx, state.id, by, input.clientId);
  if (before !== null) return before;
  if (!goingMember(state, aboutId)) throw new NotFoundError('They are not on this trip');
  if ('followerId' in by && !mayHaveHeard(state, aboutId)) {
    throw new ConflictError('Someone heard from them already');
  }
  const received = new Date();
  const now = received.toISOString();
  checkBackBy(now, input.backBy);
  if (input.how !== 'home') checkRoom(tx, state.id, aboutId);
  // The new time is for what they were asked about: home, or back at a place.
  const due = dueIn(state, aboutId);
  const toHome = input.how === 'out' && input.backBy !== null && isAlarm(due) && due.what === 'home';
  const id = writeLine(tx, state, {
    aboutId,
    by,
    kind: input.how,
    place: toHome ? HOME_PLACE : null,
    backBy: input.backBy,
    at: now,
    createdAt: now,
    clientId: input.clientId,
  });
  settleTrip(tx, state, state.rev + 1, now);
  afterLine(tx, state, { id, aboutId, by }, received);
  return id;
}

/**
 * Whoever sent a line takes it back, within the undo time. Its row stays without content; its phone place goes. "Home safe"
 * from someone's phone by itself they can take back for a day: by then the others have heard it, so they hear that it was
 * wrong, and the time they are expected counts again from the top.
 */
export function undoTx(tx: SqliteTx, state: TripState, eventId: number, by: Sayer): void {
  const row = tx
    .select({
      aboutId: tripEvents.aboutId,
      byPhone: tripEvents.byPhone,
      createdAt: tripEvents.createdAt,
      removedAt: tripEvents.removedAt,
    })
    .from(tripEvents)
    .where(and(eq(tripEvents.id, eventId), eq(tripEvents.tripId, state.id), isFrom(by)))
    .get();
  if (!row) throw new NotFoundError('No such check-in');
  if (row.removedAt !== null) return;
  const now = new Date();
  const age = now.getTime() - Date.parse(row.createdAt);
  const heardByNow = age > CHECK_IN_UNDO_MS + CHECK_IN_UNDO_GRACE_MS;
  // Once there is a later word, that one counts, and taking this back would only confuse.
  const phoneWrong = row.byPhone && age <= PHONE_HOME_UNDO_MS && statusIn(state, row.aboutId)?.latest.id === eventId;
  if (heardByNow && !phoneWrong) {
    throw new ConflictError('It’s too late to undo this. Check in again to correct it.');
  }
  const rev = state.rev + 1;
  tx.update(tripEvents)
    .set({ ...NO_PLACE, note: '', backBy: null, removedAt: now.toISOString(), rev })
    .where(eq(tripEvents.id, eventId))
    .run();
  tx.delete(tripPhonePlaces).where(eq(tripPhonePlaces.eventId, eventId)).run();
  tx.delete(tripVehicles).where(eq(tripVehicles.eventId, eventId)).run();
  if (heardByNow) {
    const at = now.toISOString();
    const id = writeLine(tx, state, {
      aboutId: row.aboutId,
      by,
      kind: 'phone_wrong',
      place: null,
      backBy: null,
      at,
      createdAt: at,
      clientId: `phone-wrong-${String(eventId)}`,
    });
    correctNotices(tx, state.id, row.aboutId, { wrong: eventId, id }, now);
  } else {
    // Its notices wait longer than the undo time (`NOTICE_HOLD_MS`): none has gone out.
    tx.delete(outbox).where(eq(outbox.eventId, eventId)).run();
  }
  settleTrip(tx, state, rev, now.toISOString());
  settleDue(tx, state.id, row.aboutId, now, heardByNow ? { afresh: true } : { undone: true });
}

/**
 * Someone's phone got home by itself: what that means on each trip they are out on, or overdue on (`phoneHomeMove`). Gives
 * what it did on each.
 */
export function phoneHomeTx(tx: SqliteTx, userId: string, now: Date): PhoneHomeEffect[] {
  const theirs = tx
    .select({ id: tripMembers.tripId, joinedAt: tripMembers.joinedAt })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .where(
      and(
        eq(tripMembers.userId, userId),
        eq(tripMembers.status, 'going'),
        isNull(trips.endedAt),
        sql`(exists (select 1 from trip_events e where e.trip_id = ${trips.id} and e.about_id = ${userId} and e.removed_at is null) or exists (select 1 from trip_due d where d.trip_id = ${trips.id} and d.user_id = ${userId} and d.due_at is not null))`,
      ),
    )
    .all();
  return theirs.flatMap(({ id, joinedAt }) => {
    const state = loadTripState(tx, id);
    if (!state) return [];
    const lines = loadTripEvents(tx, id).filter((e) => e.about.id === userId && e.createdAt >= (joinedAt ?? ''));
    const move = phoneHomeMove(lines, dueIn(state, userId), now);
    if (move === 'ask') {
      const latest = statusIn(state, userId)?.latest;
      if (latest) askPhoneHome(tx, id, userId, latest.id, now);
    }
    if (move === 'home') {
      const at = now.toISOString();
      const said = {
        what: 'home',
        where: null,
        at,
        sentAt: null,
        backBy: null,
        vehicle: null,
        note: '',
        phone: null,
      } as const;
      checkInTx(tx, state, userId, { ...said, clientId: `phone-home-${randomUUID()}` }, { byPhone: true });
    }
    if (move === null) return [];
    const rev = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, id)).get()?.rev ?? state.rev;
    return { tripId: id, move, rev };
  });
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
 * is told that there is one; once the others are looking for them, it does.
 */
export function savePhonePlaceTx(
  tx: SqliteTx,
  tripId: number,
  eventId: number,
  userId: string,
  place: PhonePlace,
): void {
  const now = new Date();
  const refusal = phoneRefusal(phoneRow(tx, tripId, eventId, userId), now);
  if (refusal) throw refusal;
  writePhonePlace(tx, tripId, eventId, userId, place, now);
}

interface PhoneRow {
  readonly kind: string;
  readonly createdAt: string;
  readonly saved: number | null;
}

/** Someone's own check-in, not taken back, and whether it has a place already. */
function phoneRow(tx: SqliteTx, tripId: number, eventId: number, userId: string): PhoneRow | undefined {
  return tx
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
}

/** Why a check-in can't have the phone's place (any more), or null when it can. */
function phoneRefusal(row: PhoneRow | undefined, now: Date): Error | null {
  if (!row) return new NotFoundError('No such check-in');
  if (row.kind !== 'leaving' && row.kind !== 'arrived') return new ValidationError('Home safe has no place');
  if (row.saved !== null) return new ConflictError('This check-in has a place');
  return now.getTime() - Date.parse(row.createdAt) > PHONE_PLACE_WINDOW_MS
    ? new ConflictError('It’s too late for this check-in’s place')
    : null;
}

function writePhonePlace(
  tx: SqliteTx,
  tripId: number,
  eventId: number,
  userId: string,
  place: PhonePlace,
  now: Date,
): void {
  const at = place.at !== null && place.at < now.toISOString() ? place.at : now.toISOString();
  tx.insert(tripPhonePlaces)
    .values({ eventId, lat: place.lat, lon: place.lon, accuracyM: place.accuracyM, county: place.county, at })
    .run();
  const told = tx
    .select({ step: tripDue.step })
    .from(tripDue)
    .where(and(eq(tripDue.tripId, tripId), eq(tripDue.userId, userId), eq(tripDue.step, DUE_STEP.told)))
    .get();
  if (told) {
    tx.update(trips)
      .set({ rev: sql`${trips.rev} + 1` })
      .where(eq(trips.id, tripId))
      .run();
  }
}

/**
 * Someone is off the trip: nothing can need their phone's places, their vehicle's or the time they gave any more, and there
 * is nothing left to follow.
 */
export function forgetPerson(tx: SqliteTx, tripId: number, userId: string): void {
  forgetDue(tx, tripId, userId);
  tx.delete(tripFollowers)
    .where(and(eq(tripFollowers.tripId, tripId), eq(tripFollowers.userId, userId)))
    .run();
  const theirs = tx
    .select({ id: tripEvents.id })
    .from(tripEvents)
    .where(and(eq(tripEvents.tripId, tripId), eq(tripEvents.aboutId, userId)));
  tx.delete(tripPhonePlaces).where(inArray(tripPhonePlaces.eventId, theirs)).run();
  tx.delete(tripVehicles)
    .where(and(eq(tripVehicles.tripId, tripId), eq(tripVehicles.userId, userId)))
    .run();
  tx.update(tripMembers)
    .set({ lastOnlineAt: null })
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .run();
}

/** Deletes the phone places of trips that ended an hour or more before `now`. Returns how many. */
export function clearPhonePlaces(db: SqliteDb, now: Date): number {
  const before = new Date(now.getTime() - PHONE_PLACES_KEPT_MS).toISOString();
  const endedTrips = db
    .select({ id: trips.id })
    .from(trips)
    .where(and(isNotNull(trips.endedAt), lt(trips.endedAt, before)));
  db.update(tripMembers).set({ lastOnlineAt: null }).where(inArray(tripMembers.tripId, endedTrips)).run();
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
      .where(
        and(
          eq(tripEvents.tripId, tripId),
          isNull(tripEvents.removedAt),
          inArray(tripEvents.kind, [...TRIP_STATES]),
          eq(tripMembers.status, 'going'),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

/** Trips to keep on the phone at most: the soonest first. */
const MAX_PHONE_TRIPS = 10;

/**
 * The trips the user's phone keeps for when it has no signal: those they are going on that start within a week, are on, or were
 * over less than a week ago by their own dates, and any they are still out on. With each one's `rev`, so the phone knows
 * whether what it has is the latest.
 */
export function phoneTrips(db: SqliteDb, userId: string, today: string): PhoneTrip[] {
  const from = sql<string>`coalesce(${tripMembers.fromDate}, ${trips.fromDate})`;
  const to = sql<string>`coalesce(${tripMembers.toDate}, ${trips.toDate})`;
  const out = sql`(${trips.endedAt} is null and exists (select 1 from trip_events e where e.trip_id = ${trips.id} and e.about_id = ${userId} and e.removed_at is null and e.kind <> 'message'))`;
  return db
    .select({ id: trips.id, rev: trips.rev })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .where(
      and(
        eq(tripMembers.userId, userId),
        eq(tripMembers.status, 'going'),
        sql`((${from} <= ${addDays(today, PHONE_TRIP_DAYS)} and ${to} >= ${addDays(today, -PHONE_TRIP_DAYS)}) or ${out})`,
      ),
    )
    .orderBy(from, trips.id)
    .limit(MAX_PHONE_TRIPS)
    .all();
}

/**
 * The trip that is on for this user (`tripIsOn`), by their own dates, or that asks them whether they are back: one that asks
 * first, then one they are out on, then the latest to start.
 */
export function tripNow(
  db: SqliteDb,
  userId: string,
  window: { readonly today: string; readonly startsBy: string },
): TripNow | null {
  const from = sql<string>`coalesce(${tripMembers.fromDate}, ${trips.fromDate})`;
  const to = sql<string>`coalesce(${tripMembers.toDate}, ${trips.toDate})`;
  const checkedIn = sql`exists (select 1 from trip_events e where e.trip_id = ${trips.id} and e.about_id = ${userId} and e.removed_at is null and e.kind <> 'message')`;
  const rows = db
    .select({ id: trips.id, name: trips.name, from, to, step: tripDue.step })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .leftJoin(tripDue, and(eq(tripDue.tripId, trips.id), eq(tripDue.userId, tripMembers.userId)))
    .where(
      and(
        eq(tripMembers.userId, userId),
        eq(tripMembers.status, 'going'),
        isNull(trips.endedAt),
        sql`((${from} <= ${window.startsBy} and ${to} >= ${window.today}) or ${checkedIn})`,
      ),
    )
    .all()
    .flatMap(({ step, ...trip }) => {
      const status = statusOf(loadLatestEvents(db, trip.id).filter((e) => e.about.id === userId));
      const asking = step !== null && step !== DUE_STEP.waiting;
      return asking || tripIsOn(trip, status?.state ?? null, window) ? [{ trip, status, asking }] : [];
    })
    .sort(
      (a, b) =>
        Number(b.asking) - Number(a.asking) ||
        (b.status?.since ?? '').localeCompare(a.status?.since ?? '') ||
        b.trip.from.localeCompare(a.trip.from) ||
        a.trip.id - b.trip.id,
    );
  const [first] = rows;
  if (!first) return null;
  const { trip, status, asking } = first;
  const state = asking ? loadTripState(db, trip.id) : null;
  const question = state && visibleTrip(state, { userId })?.question;
  return {
    ...trip,
    state: status && !isBack(status.state) ? (status.state as TripNow['state']) : null,
    place: status?.place ? placeWords(status.place) : null,
    backBy: status?.backBy ?? null,
    question: question
      ? {
          what: question.due.what,
          at: question.due.at,
          place: question.place && placeWords(question.place),
          step: question.step,
        }
      : null,
  };
}

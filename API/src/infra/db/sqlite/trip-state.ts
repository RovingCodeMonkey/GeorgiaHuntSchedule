/**
 * Trip state loading, revision bumping, and lookup guards for `SqliteTripStore`.
 */
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { ForbiddenError, NotFoundError } from '../../../domain/errors.js';
import type { DayRange } from '../../../domain/mark-days.js';
import {
  goingMember,
  tripMarkKey,
  type TripFollowerState,
  type TripHuntState,
  type TripItemKind,
  type TripItemState,
  type TripMemberState,
  type TripState,
} from '../../../domain/trips.js';
import { devicesOf } from './device-store.js';
import { friendsNow, usable } from './friend-store.js';
import { markDayRows, markKey } from './hunt-mark-store.js';
import type { SqliteTx } from './lookups.js';
import {
  animals,
  huntMarkDays,
  huntMarks,
  hunts,
  publicLands,
  tripFollowers,
  tripItemDays,
  tripItemPeople,
  tripItems,
  tripEvents,
  tripMembers,
  trips,
  user,
  userSettings,
  weaponTypes,
} from './schema.js';
import { loadDues, loadSearches } from './trip-due-state.js';
import { followerName, loadLatestEvents, loadVehicles, type TripDb } from './trip-log.js';
import { countUploadedPhotos } from './trip-photos.js';

export const nowIso = (): string => new Date().toISOString();

export function missing(): never {
  throw new NotFoundError('No such trip');
}

/** The trip, when this user is going or invited: anyone else gets a 404, as for a trip that doesn't exist. */
export function onTrip(tx: SqliteTx, tripId: number, userId: string): TripState {
  const state = loadTripState(tx, tripId);
  const me = state?.members.find((m) => m.user.id === userId);
  if (!state || !me || (me.status !== 'going' && me.status !== 'invited')) missing();
  return state;
}

export function goingOrForbidden(state: TripState, userId: string): TripMemberState {
  const me = goingMember(state, userId);
  if (!me) throw new ForbiddenError('Join the trip first');
  return me;
}

export function itemOf(state: TripState, itemId: number): TripItemState {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) throw new NotFoundError('No such plan on this trip');
  return item;
}

/** Ends the write: one more `rev`, and the plan changed with it. */
export function bumpTripRev(tx: SqliteTx, tripId: number, rev: number): void {
  tx.update(trips).set({ rev, planRev: rev }).where(eq(trips.id, tripId)).run();
}

export function huntRow(tx: SqliteTx, huntId: number): TripHuntState {
  const hunt = huntsById(tx, [huntId]).get(huntId);
  if (!hunt) throw new NotFoundError(`No hunt ${String(huntId)}`);
  return hunt;
}

export function huntsById(db: TripDb, ids: readonly number[]): Map<number, TripHuntState> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({
      id: hunts.id,
      seasonStartYear: hunts.seasonStartYear,
      publicLandId: hunts.publicLandId,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(inArray(hunts.id, [...ids]))
    .all();
  return new Map(rows.map((r) => [r.id, r]));
}

/** Everyone who follows a member of the trip from home, the first asked first. */
function loadFollowers(db: TripDb, tripId: number): TripFollowerState[] {
  return db
    .select({
      f: tripFollowers,
      friend: { id: user.id, name: user.name, image: user.image },
      usable: sql<number>`${usable()}`,
    })
    .from(tripFollowers)
    .leftJoin(user, eq(user.id, tripFollowers.friendId))
    .where(eq(tripFollowers.tripId, tripId))
    .orderBy(asc(tripFollowers.id))
    .all()
    .map(({ f, friend, usable: ok }) => ({
      id: f.id,
      userId: f.userId,
      friend,
      name: followerName(f.label, friend?.name ?? null),
      nonce: f.nonce,
      email: f.email,
      emailsStopped: f.emailsStoppedAt !== null,
      byPhone: friend !== null && devicesOf(db, friend.id).length > 0,
      lastOpenedAt: f.lastOpenedAt,
      works: friend === null || (Boolean(ok) && friendsNow(db, f.userId, friend.id)),
    }));
}

/** Everything of one trip, for the rules in `domain/trips.ts`. */
export function loadTripState(db: TripDb, tripId: number): TripState | null {
  const trip = db.select().from(trips).where(eq(trips.id, tripId)).get();
  if (!trip) return null;
  const members: TripMemberState[] = db
    .select({
      m: tripMembers,
      id: user.id,
      name: user.name,
      image: user.image,
      allowNearbyAsks: userSettings.allowNearbyAsks,
    })
    .from(tripMembers)
    .innerJoin(user, eq(user.id, tripMembers.userId))
    .leftJoin(userSettings, eq(userSettings.userId, tripMembers.userId))
    .where(eq(tripMembers.tripId, tripId))
    // Insertion order: who was asked first (the maker), then the others as they were invited.
    .orderBy(sql`${tripMembers}.rowid`)
    .all()
    .map(({ m, id, name, image, allowNearbyAsks }) => ({
      user: { id, name, image },
      role: m.role,
      status: m.status,
      invitedBy: m.invitedBy,
      invitedAt: m.invitedAt,
      note: m.note,
      from: m.fromDate,
      to: m.toDate,
      stay: m.stay,
      joinedAt: m.joinedAt,
      homeBy: m.homeBy,
      contact: { phone: m.phone, vehicle: m.vehicle, tag: m.tag },
      seenRev: m.seenRev,
      lastOnlineAt: m.lastOnlineAt,
      muted: m.muted,
      allowNearbyAsks: allowNearbyAsks ?? false,
    }));
  const rows = db.select().from(tripItems).where(eq(tripItems.tripId, tripId)).orderBy(asc(tripItems.id)).all();
  const huntMap = huntsById(
    db,
    rows.flatMap((r) => (r.huntId !== null ? [r.huntId] : [])),
  );
  const landIds = [
    ...new Set(
      rows.flatMap((r) => {
        const id = r.huntId !== null ? (huntMap.get(r.huntId)?.publicLandId ?? null) : r.publicLandId;
        return id !== null ? [id] : [];
      }),
    ),
  ];
  const landNames = new Map(
    landIds.length === 0
      ? []
      : db
          .select({ id: publicLands.id, name: publicLands.name })
          .from(publicLands)
          .where(inArray(publicLands.id, landIds))
          .all()
          .map((l) => [l.id, l.name]),
  );
  const ids = rows.map((r) => r.id);
  const people = new Map<number, { userId: string; on: boolean }[]>();
  const days = new Map<number, DayRange[]>();
  if (ids.length > 0) {
    for (const p of db
      .select()
      .from(tripItemPeople)
      .where(inArray(tripItemPeople.itemId, ids))
      .orderBy(sql`${tripItemPeople}.rowid`)
      .all()) {
      people.set(p.itemId, [...(people.get(p.itemId) ?? []), { userId: p.userId, on: p.on }]);
    }
    for (const d of db
      .select()
      .from(tripItemDays)
      .where(inArray(tripItemDays.itemId, ids))
      .orderBy(asc(tripItemDays.fromDate))
      .all()) {
      days.set(d.itemId, [...(days.get(d.itemId) ?? []), { from: d.fromDate, to: d.toDate }]);
    }
  }
  const items: TripItemState[] = rows.map((r) => {
    const hunt = r.huntId !== null ? (huntMap.get(r.huntId) ?? null) : null;
    const landId = hunt ? hunt.publicLandId : r.publicLandId;
    return {
      id: r.id,
      addedBy: r.addedBy,
      audience: r.audience,
      kind: r.kind as TripItemKind,
      hunt,
      lat: r.lat,
      lon: r.lon,
      radiusM: r.radiusM,
      name: r.name,
      note: r.note,
      publicLandId: landId,
      landName: (landId !== null ? landNames.get(landId) : undefined) ?? hunt?.locationName ?? null,
      county: r.county,
      seenBy: r.seenBy,
      rev: r.rev,
      people: people.get(r.id) ?? [],
      days: days.get(r.id) ?? null,
    };
  });
  const userIds = members.map((m) => m.user.id);
  const huntIds = [...huntMap.keys()];
  const marks = new Map<string, { status: string; days: readonly DayRange[] | null }>();
  if (userIds.length > 0 && huntIds.length > 0) {
    const where = and(inArray(huntMarkDays.userId, userIds), inArray(huntMarkDays.huntId, huntIds));
    const stored = markDayRows(db, where);
    for (const m of db
      .select({ userId: huntMarks.userId, huntId: huntMarks.huntId, status: huntMarks.status })
      .from(huntMarks)
      .where(and(inArray(huntMarks.userId, userIds), inArray(huntMarks.huntId, huntIds), isNotNull(huntMarks.status)))
      .all()) {
      marks.set(tripMarkKey(m.userId, m.huntId), {
        status: m.status,
        days: stored.get(markKey(m.userId, m.huntId)) ?? null,
      });
    }
  }
  const latest = loadLatestEvents(db, tripId);
  const vehicles = loadVehicles(db, tripId);
  const dues = loadDues(db, tripId);
  const messages = db
    .select({ id: tripEvents.id, rev: tripEvents.rev, byId: tripEvents.byId })
    .from(tripEvents)
    .where(and(eq(tripEvents.tripId, tripId), eq(tripEvents.kind, 'message'), sql`${tripEvents.removedAt} IS NULL`))
    .all();
  return {
    id: trip.id,
    ownerId: trip.ownerId,
    name: trip.name,
    from: trip.fromDate,
    to: trip.toDate,
    endedAt: trip.endedAt,
    rev: trip.rev,
    planRev: trip.planRev,
    infoRev: trip.infoRev,
    members,
    items,
    marks,
    latest,
    vehicles,
    dues,
    searches: loadSearches(db, tripId, { dues, latest, items, vehicles, members }),
    followers: loadFollowers(db, tripId),
    messages,
    photoCount: countUploadedPhotos(db, tripId),
  };
}

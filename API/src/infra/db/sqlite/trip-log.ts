/** Reads a trip's log and where its vehicles are, and turns places into columns and back. */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
  TRIP_STATES,
  type PlaceState,
  type TripEventState,
  type TripVehicleState,
} from '../../../domain/trip-events.js';
import type { SqliteDb } from './client.js';
import type { SqliteTx } from './lookups.js';
import { tripEvents, tripFollowers, tripMembers, tripVehicles, user } from './schema.js';
import { loadEventPhotos } from './trip-photos.js';

export type TripDb = SqliteDb | SqliteTx;

export type PlaceColumns = Pick<
  typeof tripEvents.$inferSelect,
  'placeKind' | 'itemId' | 'placeName' | 'placeArea' | 'placeSeenBy' | 'placePeople'
>;

export const NO_PLACE: PlaceColumns = {
  placeKind: null,
  itemId: null,
  placeName: null,
  placeArea: null,
  placeSeenBy: 'trip',
  placePeople: null,
};

export const toColumns = (place: PlaceState | null): PlaceColumns =>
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
const friend = alias(user, 'follower_user');

/** What a follower is called: a friend's own name, or what the member called them. */
export const followerName = (label: string, friendName: string | null): string => friendName ?? label;

/** Joins a line to the person it is about, when it is from after they joined (again). */
export const sinceJoining = and(
  eq(tripMembers.tripId, tripEvents.tripId),
  eq(tripMembers.userId, tripEvents.aboutId),
  sql`${tripEvents.createdAt} >= coalesce(${tripMembers.joinedAt}, '')`,
);

/** Lines of a trip's log: all of them, or those with these ids. */
export function loadTripEvents(db: TripDb, tripId: number, ids?: readonly number[]): TripEventState[] {
  if (ids?.length === 0) return [];
  const rows = db
    .select({
      e: tripEvents,
      about: { id: about.id, name: about.name, image: about.image },
      by: { id: by.id, name: by.name, image: by.image },
      followerLabel: tripFollowers.label,
      friendName: friend.name,
    })
    .from(tripEvents)
    .innerJoin(about, eq(about.id, tripEvents.aboutId))
    .leftJoin(by, eq(by.id, tripEvents.byId))
    .leftJoin(tripFollowers, eq(tripFollowers.id, tripEvents.followerId))
    .leftJoin(friend, eq(friend.id, tripFollowers.friendId))
    .where(and(eq(tripEvents.tripId, tripId), ids ? inArray(tripEvents.id, [...ids]) : undefined))
    .all();
  const messageIds = rows.filter((r) => r.e.kind === 'message' && r.e.removedAt === null).map((r) => r.e.id);
  const photoMap = loadEventPhotos(db, messageIds);
  return rows.map((r) => ({
    id: r.e.id,
    about: r.about,
    by: r.by,
    follower: r.e.fromFollower
      ? {
          id: r.e.followerId,
          name: r.followerLabel === null ? null : followerName(r.followerLabel, r.friendName),
        }
      : null,
    kind: r.e.kind,
    byPhone: r.e.byPhone,
    place: toPlace(r.e),
    note: r.e.note,
    backBy: r.e.backBy,
    at: r.e.at,
    createdAt: r.e.createdAt,
    rev: r.e.rev,
    removed: r.e.removedAt !== null,
    photos: r.e.kind === 'message' && r.e.removedAt === null ? (photoMap.get(r.e.id) ?? []) : [],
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
    .where(and(eq(tripEvents.tripId, tripId), isNull(tripEvents.removedAt), inArray(tripEvents.kind, [...TRIP_STATES])))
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

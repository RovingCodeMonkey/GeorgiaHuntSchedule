/** Reads the times being watched on a trip, and where those three hours overdue were last. */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { DUE_STEP, type TripDueState, type TripSearchState, type TripSightingState } from '../../../domain/trip-due.js';
import { statusOf, type TripEventState, type TripVehicleState } from '../../../domain/trip-events.js';
import type { TripItemState, TripMemberState } from '../../../domain/trips.js';
import { canAskNearbyFor, loadNearbyAskSummary } from './nearby-store.js';
import {
  counties,
  nearbyAnswers,
  nearbyAsks,
  publicLandCounties,
  tripDue,
  tripEvents,
  tripMembers,
  tripPhonePlaces,
} from './schema.js';
import { sinceJoining, type TripDb } from './trip-log.js';

type DueRow = typeof tripDue.$inferSelect;

/** A row as the rules read it; null while nothing is watched. */
export const toDue = (row: DueRow): TripDueState | null =>
  row.dueAt === null
    ? null
    : {
        id: row.id,
        userId: row.userId,
        what: row.what,
        at: row.dueAt,
        setAt: row.setAt,
        step: row.step,
        nextAt: row.nextAt,
        nonce: row.nonce,
        askedAt: row.askedAt,
        overdueAt: row.overdueAt,
        toldAt: row.toldAt,
      };

export function loadDues(db: TripDb, tripId: number): TripDueState[] {
  return db
    .select()
    .from(tripDue)
    .where(and(eq(tripDue.tripId, tripId), isNotNull(tripDue.dueAt)))
    .all()
    .flatMap((row) => toDue(row) ?? []);
}

type PhonePlaceRow = Pick<typeof tripPhonePlaces.$inferSelect, 'lat' | 'lon' | 'accuracyM' | 'at' | 'county'>;

/** The latest place saved for someone's phone since they last were home; `saidAt` is when that check-in was tapped. */
function lastPhonePlace(
  db: TripDb,
  tripId: number,
  userId: string,
): (PhonePlaceRow & { readonly saidAt: string }) | undefined {
  const lastHome = sql`(select max(h.at) from trip_events h where h.trip_id = ${tripId} and h.about_id = ${userId} and h.kind in ('home', 'not_going') and h.removed_at is null)`;
  return db
    .select({
      lat: tripPhonePlaces.lat,
      lon: tripPhonePlaces.lon,
      accuracyM: tripPhonePlaces.accuracyM,
      at: tripPhonePlaces.at,
      county: tripPhonePlaces.county,
      saidAt: tripEvents.at,
    })
    .from(tripPhonePlaces)
    .innerJoin(tripEvents, eq(tripEvents.id, tripPhonePlaces.eventId))
    .innerJoin(tripMembers, sinceJoining)
    .where(
      and(
        eq(tripEvents.tripId, tripId),
        eq(tripEvents.aboutId, userId),
        isNull(tripEvents.removedAt),
        sql`${tripEvents.at} > coalesce(${lastHome}, '')`,
      ),
    )
    .orderBy(desc(tripEvents.at), desc(tripEvents.id))
    .limit(1)
    .get();
}

/** The counties a plan is in: the one under a pin, or those of a hunt's area. */
function countiesOf(db: TripDb, item: TripItemState | undefined): string[] {
  if (!item) return [];
  if (item.county !== null) return [item.county];
  if (item.hunt?.publicLandId == null) return [];
  return db
    .select({ name: counties.name })
    .from(publicLandCounties)
    .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
    .where(inArray(publicLandCounties.publicLandId, [item.hunt.publicLandId]))
    .orderBy(counties.name)
    .all()
    .map((c) => c.name);
}

/** The counties of each plan of a trip, by its id, for the followers' page and emails. */
export const loadItemCounties = (db: TripDb, items: readonly TripItemState[]): Map<number, string[]> =>
  new Map(items.map((item) => [item.id, countiesOf(db, item)]));

/**
 * The only place that reads where phones were. For those the others have been told about, and nobody else: before that, and
 * after the all-clear, a trip's state has no phone's place in it at all, so no answer can hold one.
 */
export function loadSearches(
  db: TripDb,
  tripId: number,
  trip: {
    readonly dues: readonly TripDueState[];
    readonly latest: readonly TripEventState[];
    readonly items: readonly TripItemState[];
    readonly vehicles: readonly TripVehicleState[];
    readonly members: readonly TripMemberState[];
  },
): Map<string, TripSearchState> {
  const goingMembersCount = trip.members.filter((m) => m.status === 'going').length;
  const searches = new Map<string, TripSearchState>();
  for (const due of trip.dues) {
    if (due.step !== DUE_STEP.told) continue;
    const { userId } = due;
    const phone = lastPhonePlace(db, tripId, userId);
    const status = statusOf(trip.latest.filter((e) => e.about.id === userId));
    const vehicle = trip.vehicles.find((v) => v.userId === userId);
    const underPhone = phone?.county ? [phone.county] : [];
    const ofPlans = [status?.place?.itemId, vehicle?.place.itemId].map((itemId) =>
      countiesOf(
        db,
        trip.items.find((i) => i.id === itemId),
      ),
    );
    // The phone's place first, unless they checked in somewhere without one since.
    const latest = phone !== undefined && (status === null || phone.saidAt >= status.since);
    const named = (latest ? [underPhone, ...ofPlans] : [...ofPlans, underPhone]).find((c) => c.length > 0);
    const member = db
      .select({ lastOnlineAt: tripMembers.lastOnlineAt })
      .from(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
      .get();
    const sightings: TripSightingState[] = db
      .select({
        id: nearbyAnswers.id,
        askId: nearbyAnswers.askId,
        saw: nearbyAnswers.saw,
        who: nearbyAnswers.responderFirstName,
        at: nearbyAnswers.at,
        lat: nearbyAnswers.lat,
        lon: nearbyAnswers.lon,
        placeWords: nearbyAnswers.placeWords,
        note: nearbyAnswers.note,
      })
      .from(nearbyAnswers)
      .innerJoin(nearbyAsks, eq(nearbyAsks.id, nearbyAnswers.askId))
      .where(
        and(
          eq(nearbyAsks.tripId, tripId),
          eq(nearbyAsks.aboutId, userId),
          eq(nearbyAsks.dueNonce, due.nonce),
          sql`${nearbyAnswers.saw} != 'neither'`,
        ),
      )
      .orderBy(desc(nearbyAnswers.at), desc(nearbyAnswers.id))
      .all()
      .map((r) => ({
        id: r.id,
        askId: r.askId,
        saw: r.saw === 'person' ? 'person' : 'vehicle',
        who: r.who,
        at: r.at,
        lat: r.lat,
        lon: r.lon,
        placeWords: r.placeWords,
        note: r.note,
      }));
    searches.set(userId, {
      phone: phone ? { lat: phone.lat, lon: phone.lon, accuracyM: phone.accuracyM, at: phone.at } : null,
      // A phone outside Georgia: its coordinates say where, and a Georgia county would send help to the wrong place.
      counties: latest && !phone.county ? [] : (named ?? []),
      lastOnlineAt: member?.lastOnlineAt ?? null,
      nearbyAsk: loadNearbyAskSummary(db, tripId, userId, due.nonce, due.toldAt),
      sightings,
      canAskNearby: canAskNearbyFor(
        db,
        tripId,
        userId,
        due.nonce,
        goingMembersCount,
        phone !== undefined,
        new Date(),
        true,
      ),
    });
  }
  return searches;
}

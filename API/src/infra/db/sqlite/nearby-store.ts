/**
 * SQLite store for "Have you seen Sam?" nearby asks (trips, stage 4).
 * Enforces every privacy and anti-stalking safeguard inside transactions:
 * - Explicit opt-in on both sides (`allow_nearby_asks` and `receive_nearby_asks`, default false).
 * - Requires >= 2 confirmed going trip members (never solo trips).
 * - 10-mile radius cap when the last check-in is not on public land (no county-wide fallback).
 * - Account >= 7 days old, own check-in phone place in area, 24h cooldown, max 3/day per recipient, max 100 recipients.
 * - One ask for each time someone is overdue, also after it was stopped.
 * - A preview for someone who can't be asked about says why, and nothing else: no place is looked up and nobody counted.
 * - Answers with `saw !== 'neither'` append a `sighting` line to `trip_events` without ever ending an alarm. Once an ask is
 *   closed it takes no more.
 */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon } from 'geojson';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../domain/errors.js';
import { newNonce } from '../../../domain/link-keys.js';
import {
  ASK_COOLDOWN_MS,
  AUTO_ASK_AFTER_TOLD_MS,
  MAX_NEARBY_PER_DAY,
  MAX_NEARBY_RECIPIENTS,
  NEARBY_RADIUS_MILES,
  checkNearbyEligibility,
  distanceMiles,
  encodeSightingMeta,
  formatNearbyVehicle,
  type NearbyEligibilityResult,
  type NearbyReportStatus,
} from '../../../domain/nearby.js';
import type {
  AuditActor,
  CreatedNearbyAsk,
  NearbyAnswerInput,
  NearbyAskPreview,
  NearbyAskReportResult,
  NearbyAskView,
  NearbyStore,
  ReportedNearbyAsk,
} from '../../../domain/stores.js';
import { DUE_STEP, type TripNearbyAskSummary } from '../../../domain/trip-due.js';
import { easternTime, firstName, isBack } from '../../../domain/trip-events.js';
import { followersTold } from '../../../domain/trip-followers.js';
import { NOTICE_HOLD_MS } from '../../../domain/trip-notices.js';
import { dueIn, goingMember, statusIn, type TripState } from '../../../domain/trips.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { usable } from './friend-store.js';
import { settle, type SqliteTx } from './lookups.js';
import {
  huntMarkDays,
  huntMarks,
  hunts,
  nearbyAnswers,
  nearbyAskReports,
  nearbyAsks,
  nearbyRecipients,
  outbox,
  publicLandGeometries,
  publicLands,
  tripDue,
  tripEvents,
  tripFollowers,
  tripItems,
  tripMembers,
  tripPhonePlaces,
  trips,
  user,
  userSettings,
} from './schema.js';
import { enqueue } from './trip-due.js';
import { sinceJoining } from './trip-log.js';
import { goingOrForbidden, loadTripState, onTrip } from './trip-state.js';

const IMMEDIATE = { behavior: 'immediate' } as const;
const DAY_MS = 24 * 60 * 60_000;

interface OwnPhonePlace {
  readonly lat: number;
  readonly lon: number;
  readonly county: string | null;
  readonly at: string;
  readonly itemId: number | null;
}

interface AreaInfo {
  readonly publicLandId: number | null;
  readonly areaLabel: string;
}

interface CandidateRecipient {
  readonly userId: string;
  readonly source: 'trip' | 'hunt';
  readonly tripId: number | null;
}

/** What an ask tells others about someone, and where its recipients are looked for. */
interface AskSubject {
  readonly phone: OwnPhonePlace;
  readonly area: AreaInfo;
  readonly vehicleLine: string;
}

interface EvaluatedAsk {
  readonly trip: TripState;
  readonly aboutId: string;
  readonly aboutName: string;
  readonly aboutEmail: string;
  readonly first: string;
  readonly dueNonce: string | null;
  readonly overdueSince: string | null;
  /** Null unless `eligibility.ok`. */
  readonly subject: AskSubject | null;
  readonly existingAskId: number | null;
  readonly eligibility: NearbyEligibilityResult;
}

/**
 * Closes any open nearby asks for a member and queues `nearby_clear` to the exact `nearby_recipients` list. `cleared` was
 * someone's tap, so its notices wait until the tap can't be undone (`reopenForPersonTx`). `stopped` can't be undone.
 */
export function closeForPersonTx(
  tx: SqliteTx,
  tripId: number,
  aboutId: string,
  status: 'cleared' | 'stopped',
  now: Date,
): number {
  const open = tx
    .select({ id: nearbyAsks.id, nonce: nearbyAsks.nonce })
    .from(nearbyAsks)
    .where(and(eq(nearbyAsks.tripId, tripId), eq(nearbyAsks.aboutId, aboutId), eq(nearbyAsks.status, 'open')))
    .all();
  if (open.length === 0) return 0;
  const at = now.toISOString();
  const ids = open.map((r) => r.id);
  tx.update(nearbyAsks).set({ status, closedAt: at }).where(inArray(nearbyAsks.id, ids)).run();
  const recipients = tx
    .select({ askId: nearbyRecipients.askId, userId: nearbyRecipients.userId })
    .from(nearbyRecipients)
    .where(inArray(nearbyRecipients.askId, ids))
    .all();
  const nonceByAsk = new Map(open.map((r) => [r.id, r.nonce]));
  const deliverAfter = status === 'cleared' ? new Date(now.getTime() + NOTICE_HOLD_MS).toISOString() : at;
  return enqueue(
    tx,
    recipients.flatMap((r) => {
      const nonce = nonceByAsk.get(r.askId);
      if (nonce === undefined) return [];
      return [
        {
          kind: 'nearby_clear' as const,
          tripId,
          aboutId,
          to: { toId: r.userId, followerId: null },
          of: String(r.askId),
          nonce,
          createdAt: at,
          deliverAfter,
        },
      ];
    }),
  );
}

/**
 * The tap that ended an alarm was taken back: the asks it closed are open again, for whoever was asked. One that was
 * stopped stays stopped. `dueNonce` is the alarm's own, which the undo puts back.
 */
export function reopenForPersonTx(tx: SqliteTx, tripId: number, aboutId: string, dueNonce: string, now: Date): void {
  const reopened = tx
    .update(nearbyAsks)
    .set({ status: 'open', closedAt: null })
    .where(
      and(
        eq(nearbyAsks.tripId, tripId),
        eq(nearbyAsks.aboutId, aboutId),
        eq(nearbyAsks.dueNonce, dueNonce),
        eq(nearbyAsks.status, 'cleared'),
      ),
    )
    .returning({ nonce: nearbyAsks.nonce })
    .all();
  if (reopened.length === 0) return;
  const ofAsks = and(
    eq(outbox.tripId, tripId),
    inArray(
      outbox.nonce,
      reopened.map((r) => r.nonce),
    ),
  );
  // None has gone out yet. Deleted and not dropped: the real all-clear later has the same key, and must be written then.
  tx.delete(outbox)
    .where(and(ofAsks, eq(outbox.kind, 'nearby_clear'), isNull(outbox.outcome)))
    .run();
  // An ask still waiting to go was dropped if it came up meanwhile.
  tx.update(outbox)
    .set({ outcome: null, deliverAfter: now.toISOString() })
    .where(and(ofAsks, eq(outbox.kind, 'nearby_ask'), eq(outbox.outcome, 'dropped')))
    .run();
}

/** Loads the latest/open ask summary for an overdue member (used by `loadSearches`). */
export function loadNearbyAskSummary(
  db: SqliteDb | SqliteTx,
  tripId: number,
  userId: string,
  dueNonce: string,
  toldAt: string | null,
): TripNearbyAskSummary | null {
  const row = db
    .select()
    .from(nearbyAsks)
    .where(and(eq(nearbyAsks.tripId, tripId), eq(nearbyAsks.aboutId, userId), eq(nearbyAsks.dueNonce, dueNonce)))
    .orderBy(desc(nearbyAsks.id))
    .limit(1)
    .get();
  if (!row) return null;
  const recRow = db
    .select({ count: sql<number>`count(*)` })
    .from(nearbyRecipients)
    .where(eq(nearbyRecipients.askId, row.id))
    .get();
  const ansRow = db
    .select({
      answered: sql<number>`count(*)`,
      sightings: sql<number>`sum(case when ${nearbyAnswers.saw} != 'neither' then 1 else 0 end)`,
    })
    .from(nearbyAnswers)
    .where(eq(nearbyAnswers.askId, row.id))
    .get();
  return {
    id: row.id,
    status: row.status,
    requestedByKind: row.requestedByKind,
    requestedAt: row.createdAt,
    recipientCount: recRow?.count ?? 0,
    answeredCount: ansRow?.answered ?? 0,
    sightingCount: ansRow?.sightings ?? 0,
    autoAskAt: toldAt ? new Date(Date.parse(toldAt) + AUTO_ASK_AFTER_TOLD_MS).toISOString() : null,
  };
}

/**
 * Checks whether the overdue person is eligible for a nearby ask WITHOUT calling `loadTripState`
 * (called from `loadSearches` inside `loadTripState`).
 */
export function canAskNearbyFor(
  db: SqliteDb | SqliteTx,
  tripId: number,
  aboutId: string,
  dueNonce: string,
  goingMembersCount: number,
  hasOwnPhonePlace: boolean,
  now: Date,
  enabled: boolean,
): boolean {
  const account = db
    .select({
      createdAt: user.createdAt,
      allowNearbyAsks: userSettings.allowNearbyAsks,
    })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, aboutId))
    .get();
  if (!account) return false;
  const createdMs =
    account.createdAt instanceof Date ? account.createdAt.getTime() : Date.parse(String(account.createdAt));
  const accountAgeMs = Number.isFinite(createdMs) ? Math.max(0, now.getTime() - createdMs) : 0;
  return checkNearbyEligibility({
    enabled,
    isTold: true,
    optedIn: account.allowNearbyAsks ?? false,
    goingMembersCount,
    accountAgeMs,
    hasOwnPhonePlaceInArea: hasOwnPhonePlace,
    askedWithin24h: askedRecently(db, aboutId, now),
    askedForThisOverdue: latestAskFor(db, tripId, aboutId, dueNonce) !== null,
  }).ok;
}

/** Whether anyone was asked about this person in the last 24 hours, on any trip. */
function askedRecently(db: SqliteDb | SqliteTx, aboutId: string, now: Date): boolean {
  const cutoff = new Date(now.getTime() - ASK_COOLDOWN_MS).toISOString();
  const row = db
    .select({ id: nearbyAsks.id })
    .from(nearbyAsks)
    .where(and(eq(nearbyAsks.aboutId, aboutId), gte(nearbyAsks.createdAt, cutoff)))
    .limit(1)
    .get();
  return row !== undefined;
}

/** The latest ask about this person for the time watched as `dueNonce`, open or closed. */
function latestAskFor(db: SqliteDb | SqliteTx, tripId: number, aboutId: string, dueNonce: string): number | null {
  const row = db
    .select({ id: nearbyAsks.id })
    .from(nearbyAsks)
    .where(and(eq(nearbyAsks.tripId, tripId), eq(nearbyAsks.aboutId, aboutId), eq(nearbyAsks.dueNonce, dueNonce)))
    .orderBy(desc(nearbyAsks.id))
    .limit(1)
    .get();
  return row?.id ?? null;
}

function lastOwnPhonePlace(db: SqliteDb | SqliteTx, tripId: number, aboutId: string): OwnPhonePlace | null {
  const lastHome = sql`(select max(h.at) from trip_events h where h.trip_id = ${tripId} and h.about_id = ${aboutId} and h.kind in ('home', 'not_going') and h.removed_at is null)`;
  const row = db
    .select({
      lat: tripPhonePlaces.lat,
      lon: tripPhonePlaces.lon,
      county: tripPhonePlaces.county,
      at: tripPhonePlaces.at,
      itemId: tripEvents.itemId,
    })
    .from(tripPhonePlaces)
    .innerJoin(tripEvents, eq(tripEvents.id, tripPhonePlaces.eventId))
    .innerJoin(tripMembers, sinceJoining)
    .where(
      and(
        eq(tripEvents.tripId, tripId),
        eq(tripEvents.aboutId, aboutId),
        eq(tripEvents.byId, aboutId),
        isNull(tripEvents.removedAt),
        sql`${tripEvents.at} > coalesce(${lastHome}, '')`,
      ),
    )
    .orderBy(desc(tripEvents.at), desc(tripEvents.id))
    .limit(1)
    .get();
  return row ?? null;
}

function publicLandForPoint(db: SqliteDb | SqliteTx, trip: TripState, phone: OwnPhonePlace): AreaInfo {
  // First check the geometry table so any point actually inside a public land resolves to it.
  const rows = db
    .select({
      landId: publicLandGeometries.publicLandId,
      name: publicLands.name,
      geometryJson: publicLandGeometries.geojson,
    })
    .from(publicLandGeometries)
    .innerJoin(publicLands, eq(publicLands.id, publicLandGeometries.publicLandId))
    .where(
      and(
        lte(publicLandGeometries.minLat, phone.lat),
        gte(publicLandGeometries.maxLat, phone.lat),
        lte(publicLandGeometries.minLon, phone.lon),
        gte(publicLandGeometries.maxLon, phone.lon),
      ),
    )
    .all();
  for (const r of rows) {
    try {
      const geo = JSON.parse(r.geometryJson) as { type?: string };
      if (geo.type === 'Polygon' || geo.type === 'MultiPolygon') {
        if (booleanPointInPolygon([phone.lon, phone.lat], geo as Polygon | MultiPolygon)) {
          return { publicLandId: r.landId, areaLabel: r.name };
        }
      }
    } catch {
      // Skip malformed geometry rows.
    }
  }
  // Fallback: if the check-in explicitly named a trip plan on public land, use that land.
  if (phone.itemId !== null) {
    const item = trip.items.find((i) => i.id === phone.itemId);
    if (item?.publicLandId !== null && item?.publicLandId !== undefined && item.landName) {
      return { publicLandId: item.publicLandId, areaLabel: item.landName };
    }
  }
  return {
    publicLandId: null,
    areaLabel: phone.county ? `${phone.county} County` : 'this area',
  };
}

function evaluateWithDb(
  db: SqliteDb | SqliteTx,
  tripId: number,
  aboutId: string,
  enabled: boolean,
  now: Date,
): EvaluatedAsk | null {
  const trip = loadTripState(db, tripId);
  if (!trip) return null;
  const member = goingMember(trip, aboutId);
  if (!member) return null;
  const account = db
    .select({
      email: user.email,
      name: user.name,
      createdAt: user.createdAt,
      allowNearbyAsks: userSettings.allowNearbyAsks,
    })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, aboutId))
    .get();
  if (!account) return null;
  const due = dueIn(trip, aboutId);
  const isTold = due?.step === DUE_STEP.told;
  const goingMembersCount = trip.members.filter((m) => m.status === 'going').length;
  const createdMs =
    account.createdAt instanceof Date ? account.createdAt.getTime() : Date.parse(String(account.createdAt));
  const accountAgeMs = Number.isFinite(createdMs) ? Math.max(0, now.getTime() - createdMs) : 0;
  const existingAskId = due ? latestAskFor(db, tripId, aboutId, due.nonce) : null;
  const facts = {
    enabled,
    isTold,
    optedIn: account.allowNearbyAsks ?? false,
    goingMembersCount,
    accountAgeMs,
    askedWithin24h: askedRecently(db, aboutId, now),
    askedForThisOverdue: existingAskId !== null,
  };
  // Where they were is read last, and only when nothing else rules an ask out.
  const others = checkNearbyEligibility({ ...facts, hasOwnPhonePlaceInArea: true });
  const phone = others.ok ? lastOwnPhonePlace(db, tripId, aboutId) : null;
  const eligibility = others.ok ? checkNearbyEligibility({ ...facts, hasOwnPhonePlaceInArea: phone !== null }) : others;
  return {
    trip,
    aboutId,
    aboutName: account.name,
    aboutEmail: account.email,
    first: firstName(account.name),
    dueNonce: due?.nonce ?? null,
    overdueSince: due?.at ?? null,
    subject:
      eligibility.ok && phone
        ? {
            phone,
            area: publicLandForPoint(db, trip, phone),
            vehicleLine: formatNearbyVehicle(member.contact.vehicle, member.contact.tag),
          }
        : null,
    existingAskId,
    eligibility,
  };
}

/** Finds eligible, opted-in nearby recipients (enforcing the 10-mile radius cap outside public land). */
function findRecipients(
  db: SqliteDb | SqliteTx,
  trip: TripState,
  aboutId: string,
  phone: OwnPhonePlace,
  publicLandId: number | null,
  now: Date,
): { readonly recipients: CandidateRecipient[]; readonly otherGroups: number; readonly hunters: number } {
  const excluded = new Set<string>([
    aboutId,
    ...trip.members.filter((m) => m.status === 'going' || m.status === 'invited').map((m) => m.user.id),
    ...trip.followers.filter((f) => f.userId === aboutId && f.friend !== null).map((f) => f.friend?.id ?? ''),
  ]);
  const today = easternTime(now).day;
  const dayCutoff = new Date(now.getTime() - DAY_MS).toISOString();

  // Preload daily alert counts so we respect MAX_NEARBY_PER_DAY.
  const counts = new Map(
    db
      .select({ userId: nearbyRecipients.userId, c: sql<number>`count(*)` })
      .from(nearbyRecipients)
      .where(gte(nearbyRecipients.createdAt, dayCutoff))
      .groupBy(nearbyRecipients.userId)
      .all()
      .map((r) => [r.userId, r.c]),
  );

  // Eligible opted-in usable users.
  const optedIn = new Set(
    db
      .select({ id: user.id })
      .from(user)
      .innerJoin(userSettings, eq(userSettings.userId, user.id))
      .where(and(eq(userSettings.receiveNearbyAsks, true), usable()))
      .all()
      .map((r) => r.id),
  );

  const canReceive = (userId: string): boolean =>
    !excluded.has(userId) && optedIn.has(userId) && (counts.get(userId) ?? 0) < MAX_NEARBY_PER_DAY;

  // 1. Other active groups (trips overlapping today, not ended).
  const activeTripRows = db
    .select({
      tripId: trips.id,
      userId: tripMembers.userId,
      fromDate: sql<string>`coalesce(${tripMembers.fromDate}, ${trips.fromDate})`,
      toDate: sql<string>`coalesce(${tripMembers.toDate}, ${trips.toDate})`,
    })
    .from(trips)
    .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
    .where(and(ne(trips.id, trip.id), isNull(trips.endedAt), eq(tripMembers.status, 'going')))
    .all()
    .filter((r) => r.fromDate <= today && r.toDate >= today);

  const matchedTripIds = new Set<number>();
  if (activeTripRows.length > 0) {
    const candidateTripIds = [...new Set(activeTripRows.map((r) => r.tripId))];
    const items = db
      .select({
        tripId: tripItems.tripId,
        publicLandId: tripItems.publicLandId,
        huntId: tripItems.huntId,
        lat: tripItems.lat,
        lon: tripItems.lon,
        huntLandId: hunts.publicLandId,
      })
      .from(tripItems)
      .leftJoin(hunts, eq(hunts.id, tripItems.huntId))
      .where(inArray(tripItems.tripId, candidateTripIds))
      .all();

    for (const item of items) {
      const itemLandId = item.huntId !== null ? item.huntLandId : item.publicLandId;
      if (publicLandId !== null) {
        if (itemLandId === publicLandId) matchedTripIds.add(item.tripId);
      } else if (item.lat !== null && item.lon !== null) {
        // Dec 23 safeguard: 10-mile radius cap outside public land (no county-wide fallback).
        if (distanceMiles(phone, { lat: item.lat, lon: item.lon }) <= NEARBY_RADIUS_MILES) {
          matchedTripIds.add(item.tripId);
        }
      }
    }
  }

  const byUser = new Map<string, CandidateRecipient>();
  for (const r of activeTripRows) {
    if (!matchedTripIds.has(r.tripId) || !canReceive(r.userId)) continue;
    // Skip users already marked home on that other trip.
    const latest = db
      .select({ kind: tripEvents.kind })
      .from(tripEvents)
      .where(
        and(
          eq(tripEvents.tripId, r.tripId),
          eq(tripEvents.aboutId, r.userId),
          isNull(tripEvents.removedAt),
          inArray(tripEvents.kind, ['leaving', 'arrived', 'home', 'not_going']),
        ),
      )
      .orderBy(desc(tripEvents.at), desc(tripEvents.id))
      .limit(1)
      .get();
    if (latest && isBack(latest.kind)) continue;
    if (!byUser.has(r.userId)) byUser.set(r.userId, { userId: r.userId, source: 'trip', tripId: r.tripId });
  }

  // 2. Solo opted-in hunters marked Going on an active hunt covering today.
  const huntCandidates =
    publicLandId !== null
      ? db
          .select({
            userId: huntMarks.userId,
            huntId: huntMarks.huntId,
            startDate: hunts.startDate,
            endDate: hunts.endDate,
          })
          .from(huntMarks)
          .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
          .where(and(eq(huntMarks.status, 'going'), eq(hunts.publicLandId, publicLandId)))
          .all()
      : // Outside public land: no county-wide fallback; only match lands whose geometry bounding box center is within 10 miles.
        (() => {
          const nearbyLandIds = new Set(
            db
              .select({
                landId: publicLandGeometries.publicLandId,
                minLat: publicLandGeometries.minLat,
                maxLat: publicLandGeometries.maxLat,
                minLon: publicLandGeometries.minLon,
                maxLon: publicLandGeometries.maxLon,
              })
              .from(publicLandGeometries)
              .all()
              .filter(
                (g) =>
                  distanceMiles(phone, { lat: (g.minLat + g.maxLat) / 2, lon: (g.minLon + g.maxLon) / 2 }) <=
                  NEARBY_RADIUS_MILES,
              )
              .map((g) => g.landId),
          );
          if (nearbyLandIds.size === 0) return [];
          return db
            .select({
              userId: huntMarks.userId,
              huntId: huntMarks.huntId,
              startDate: hunts.startDate,
              endDate: hunts.endDate,
            })
            .from(huntMarks)
            .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
            .where(and(eq(huntMarks.status, 'going'), inArray(hunts.publicLandId, [...nearbyLandIds])))
            .all();
        })();

  for (const h of huntCandidates) {
    if (!canReceive(h.userId) || byUser.has(h.userId)) continue;
    if (h.startDate !== null && h.startDate > today) continue;
    if (h.endDate !== null && h.endDate < today) continue;
    const customDays = db
      .select({ fromDate: huntMarkDays.fromDate, toDate: huntMarkDays.toDate })
      .from(huntMarkDays)
      .where(and(eq(huntMarkDays.userId, h.userId), eq(huntMarkDays.huntId, h.huntId)))
      .all();
    if (customDays.length > 0 && !customDays.some((d) => d.fromDate <= today && d.toDate >= today)) continue;
    byUser.set(h.userId, { userId: h.userId, source: 'hunt', tripId: null });
  }

  const ordered = [...byUser.values()]
    .sort((a, b) => (a.source === b.source ? a.userId.localeCompare(b.userId) : a.source === 'trip' ? -1 : 1))
    .slice(0, MAX_NEARBY_RECIPIENTS);

  const otherGroups = new Set(ordered.flatMap((r) => (r.tripId !== null ? [r.tripId] : []))).size;
  const hunters = ordered.filter((r) => r.source === 'hunt').length;
  return { recipients: ordered, otherGroups, hunters };
}

function authorizeRequester(
  tx: SqliteTx,
  tripId: number,
  aboutId: string,
  requester:
    { readonly kind: 'member'; readonly userId: string } | { readonly kind: 'follower'; readonly followerId: number },
): { readonly requestedBy: string | null; readonly requestedByKind: 'member' | 'follower'; readonly label: string } {
  if (requester.kind === 'member') {
    const trip = onTrip(tx, tripId, requester.userId);
    const me = goingOrForbidden(trip, requester.userId);
    if (requester.userId === aboutId) throw new ForbiddenError('You cannot ask other groups about yourself');
    return { requestedBy: requester.userId, requestedByKind: 'member', label: firstName(me.user.name) };
  }
  const f = tx
    .select({
      id: tripFollowers.id,
      tripId: tripFollowers.tripId,
      userId: tripFollowers.userId,
      friendId: tripFollowers.friendId,
      label: tripFollowers.label,
    })
    .from(tripFollowers)
    .where(eq(tripFollowers.id, requester.followerId))
    .get();
  if (f?.tripId !== tripId || f.userId !== aboutId) throw new NotFoundError('No such follower');
  const friendName =
    f.friendId === null
      ? null
      : (tx.select({ name: user.name }).from(user).where(eq(user.id, f.friendId)).get()?.name ?? null);
  return { requestedBy: f.friendId, requestedByKind: 'follower', label: friendName ? firstName(friendName) : f.label };
}

function createAskTx(
  tx: SqliteTx,
  tripId: number,
  aboutId: string,
  by: {
    readonly requestedBy: string | null;
    readonly requestedByKind: 'member' | 'follower' | 'auto';
    readonly label: string;
  },
  opts: { readonly enabled: boolean; readonly now: Date },
): CreatedNearbyAsk {
  const evalResult = evaluateWithDb(tx, tripId, aboutId, opts.enabled, opts.now);
  if (!evalResult) throw new NotFoundError('No such person on this trip');
  if (!evalResult.eligibility.ok) {
    if (evalResult.eligibility.code === 'DISABLED') throw new ForbiddenError(evalResult.eligibility.message);
    throw new ConflictError(evalResult.eligibility.message);
  }
  const { subject } = evalResult;
  if (!subject || !evalResult.dueNonce || !evalResult.overdueSince) {
    throw new ConflictError('No saved check-in location for this overdue person.');
  }
  const { recipients, otherGroups, hunters } = findRecipients(
    tx,
    evalResult.trip,
    aboutId,
    subject.phone,
    subject.area.publicLandId,
    opts.now,
  );
  const status = statusIn(evalResult.trip, aboutId);
  const nonce = newNonce();
  const at = opts.now.toISOString();
  const askId = tx
    .insert(nearbyAsks)
    .values({
      tripId,
      aboutId,
      dueNonce: evalResult.dueNonce,
      nonce,
      requestedBy: by.requestedBy,
      requestedByKind: by.requestedByKind,
      status: 'open',
      publicLandId: subject.area.publicLandId,
      areaName: subject.area.areaLabel,
      refLat: subject.phone.lat,
      refLon: subject.phone.lon,
      overdueSince: evalResult.overdueSince,
      lastHeardAt: status?.latest.at ?? null,
      vehicleSummary: subject.vehicleLine,
      otherGroupsCount: otherGroups,
      huntersCount: hunters,
      createdAt: at,
    })
    .returning({ id: nearbyAsks.id })
    .get().id;

  if (recipients.length > 0) {
    tx.insert(nearbyRecipients)
      .values(recipients.map((r) => ({ askId, userId: r.userId, source: r.source, createdAt: at })))
      .run();
    enqueue(
      tx,
      recipients.map((r) => ({
        kind: 'nearby_ask' as const,
        tripId,
        aboutId,
        to: { toId: r.userId, followerId: null },
        of: String(askId),
        nonce,
        createdAt: at,
        deliverAfter: at,
      })),
    );
  }

  tx.update(trips)
    .set({ rev: evalResult.trip.rev + 1 })
    .where(eq(trips.id, tripId))
    .run();

  return {
    id: askId,
    tripId,
    aboutId,
    recipientCount: recipients.length,
    otherGroups,
    hunters,
    ownerEmail: {
      askId,
      nonce,
      ownerEmail: evalResult.aboutEmail,
      ownerName: evalResult.aboutName,
      areaLabel: subject.area.areaLabel,
      recipientCount: recipients.length,
      requesterLabel: by.label,
      isAuto: by.requestedByKind === 'auto',
    },
  };
}

/** Reports for staff. Reads nothing of the trip, the vehicle, the answers or the coordinates. */
function loadReports(db: SqliteDb | SqliteTx, where?: SQL): ReportedNearbyAsk[] {
  const reporter = alias(user, 'reporter');
  const about = alias(user, 'about');
  const requester = alias(user, 'requester');
  const resolver = alias(user, 'resolver');
  return db
    .select({
      id: nearbyAskReports.id,
      status: nearbyAskReports.status,
      reason: nearbyAskReports.reason,
      createdAt: nearbyAskReports.createdAt,
      resolvedAt: nearbyAskReports.resolvedAt,
      resolvedByName: resolver.name,
      reporter: { id: reporter.id, name: reporter.name, email: reporter.email },
      about: { id: about.id, name: about.name, email: about.email },
      requestedBy: { id: requester.id, name: requester.name, email: requester.email },
      requestedByKind: nearbyAsks.requestedByKind,
      areaLabel: nearbyAsks.areaName,
      askedAt: nearbyAsks.createdAt,
      askStatus: nearbyAsks.status,
    })
    .from(nearbyAskReports)
    .innerJoin(nearbyAsks, eq(nearbyAsks.id, nearbyAskReports.askId))
    .leftJoin(reporter, eq(reporter.id, nearbyAskReports.userId))
    .leftJoin(about, eq(about.id, nearbyAsks.aboutId))
    .leftJoin(requester, eq(requester.id, nearbyAsks.requestedBy))
    .leftJoin(resolver, eq(resolver.id, nearbyAskReports.resolvedBy))
    .where(where)
    .orderBy(
      sql`CASE WHEN ${nearbyAskReports.status} = 'open' THEN 0 ELSE 1 END`,
      desc(nearbyAskReports.createdAt),
      desc(nearbyAskReports.id),
    )
    .all();
}

export class SqliteNearbyStore implements NearbyStore {
  constructor(private readonly db: SqliteDb) {}

  preview(
    tripId: number,
    aboutId: string,
    requester:
      { readonly kind: 'member'; readonly userId: string } | { readonly kind: 'follower'; readonly followerId: number },
    opts: { readonly enabled: boolean; readonly now: Date },
  ): Promise<NearbyAskPreview> {
    return settle(() =>
      this.db.transaction((tx) => {
        authorizeRequester(tx, tripId, aboutId, requester);
        const evalResult = evaluateWithDb(tx, tripId, aboutId, opts.enabled, opts.now);
        if (!evalResult) throw new NotFoundError('No such person on this trip');
        const { eligibility, subject } = evalResult;
        // Why not, and nothing more: the area, the vehicle or a count would each tell where they are.
        if (!eligibility.ok || !subject) {
          return {
            eligible: false,
            reason: eligibility.ok ? null : eligibility.message,
            code: eligibility.ok ? null : eligibility.code,
            firstName: evalResult.first,
            areaLabel: '',
            overdueSince: null,
            vehicleLine: '',
            otherGroups: 0,
            hunters: 0,
            recipientCount: 0,
            existingAskId: null,
          };
        }
        const found = findRecipients(tx, evalResult.trip, aboutId, subject.phone, subject.area.publicLandId, opts.now);
        return {
          eligible: true,
          reason: null,
          code: null,
          firstName: evalResult.first,
          areaLabel: subject.area.areaLabel,
          overdueSince: evalResult.overdueSince,
          vehicleLine: subject.vehicleLine,
          otherGroups: found.otherGroups,
          hunters: found.hunters,
          recipientCount: found.recipients.length,
          existingAskId: evalResult.existingAskId,
        };
      }),
    );
  }

  create(
    tripId: number,
    aboutId: string,
    requester:
      { readonly kind: 'member'; readonly userId: string } | { readonly kind: 'follower'; readonly followerId: number },
    opts: { readonly enabled: boolean; readonly now: Date },
  ): Promise<CreatedNearbyAsk> {
    return settle(() =>
      this.db.transaction((tx) => {
        const by = authorizeRequester(tx, tripId, aboutId, requester);
        return createAskTx(tx, tripId, aboutId, by, opts);
      }, IMMEDIATE),
    );
  }

  getForRecipient(askId: number, userId: string): Promise<NearbyAskView | null> {
    return settle(() => {
      const row = this.db
        .select({
          ask: nearbyAsks,
          aboutName: user.name,
        })
        .from(nearbyAsks)
        .innerJoin(
          nearbyRecipients,
          and(eq(nearbyRecipients.askId, nearbyAsks.id), eq(nearbyRecipients.userId, userId)),
        )
        .innerJoin(user, eq(user.id, nearbyAsks.aboutId))
        .where(eq(nearbyAsks.id, askId))
        .get();
      if (!row) return null;
      const ans = this.db
        .select()
        .from(nearbyAnswers)
        .where(and(eq(nearbyAnswers.askId, askId), eq(nearbyAnswers.userId, userId)))
        .get();
      const report = this.db
        .select({ id: nearbyAskReports.id })
        .from(nearbyAskReports)
        .where(and(eq(nearbyAskReports.askId, askId), eq(nearbyAskReports.userId, userId)))
        .get();
      return {
        id: row.ask.id,
        status: row.ask.status,
        firstName: firstName(row.aboutName),
        areaLabel: row.ask.areaName,
        overdueSince: row.ask.overdueSince,
        vehicleLine: row.ask.vehicleSummary,
        requestedByKind: row.ask.requestedByKind,
        requestedAt: row.ask.createdAt,
        closedAt: row.ask.closedAt,
        myAnswer: ans
          ? {
              saw: ans.saw,
              at: ans.at,
              placeWords: ans.placeWords,
              note: ans.note,
              answeredAt: ans.createdAt,
            }
          : null,
        reported: report !== undefined,
      };
    });
  }

  answer(
    askId: number,
    userId: string,
    input: NearbyAnswerInput,
    now: Date,
  ): Promise<{ readonly tripId: number; readonly eventId: number | null; readonly rev: number | null }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const rec = tx
          .select({ ask: nearbyAsks })
          .from(nearbyAsks)
          .innerJoin(
            nearbyRecipients,
            and(eq(nearbyRecipients.askId, nearbyAsks.id), eq(nearbyRecipients.userId, userId)),
          )
          .where(eq(nearbyAsks.id, askId))
          .get();
        if (!rec) throw new NotFoundError('No such request');
        const existing = tx
          .select({ id: nearbyAnswers.id })
          .from(nearbyAnswers)
          .where(and(eq(nearbyAnswers.askId, askId), eq(nearbyAnswers.userId, userId)))
          .get();
        if (existing) throw new ConflictError('You already answered this request');
        if (rec.ask.status !== 'open') throw new ConflictError('This request has ended');
        const responder = tx.select({ name: user.name }).from(user).where(eq(user.id, userId)).get();
        const responderFirst = firstName(responder?.name ?? 'Someone');
        const at = now.toISOString();
        const sawAt = input.at ?? at;
        const placeWords = (input.placeWords ?? '').trim();
        const note = (input.note ?? '').trim();
        let eventId: number | null = null;
        let rev: number | null = null;

        if (input.saw !== 'neither') {
          const trip = loadTripState(tx, rec.ask.tripId);
          if (trip) {
            rev = trip.rev + 1;
            const hasSpot = input.spot !== undefined;
            const inserted = tx
              .insert(tripEvents)
              .values({
                tripId: trip.id,
                aboutId: rec.ask.aboutId,
                byId: null,
                kind: 'sighting',
                placeKind: hasSpot ? 'spot' : placeWords ? 'words' : null,
                itemId: null,
                placeName: placeWords,
                placeArea: encodeSightingMeta(input.saw, responderFirst),
                placeSeenBy: 'trip',
                placePeople: null,
                note,
                backBy: null,
                at: sawAt,
                createdAt: at,
                rev,
              })
              .returning({ id: tripEvents.id })
              .get();
            eventId = inserted.id;
            tx.update(trips).set({ rev }).where(eq(trips.id, trip.id)).run();
            // Alert trip members (except overdue person) + told followers — never calls settleDue/settleEnd!
            const recipients = [
              ...trip.members
                .filter((m) => m.status === 'going' && m.user.id !== rec.ask.aboutId)
                .map((m) => ({ toId: m.user.id, followerId: null })),
              ...followersTold(trip, rec.ask.aboutId).map((f) => ({ toId: rec.ask.aboutId, followerId: f.id })),
            ];
            enqueue(
              tx,
              recipients.map((to) => ({
                kind: 'sighting' as const,
                tripId: trip.id,
                aboutId: rec.ask.aboutId,
                to,
                of: String(eventId),
                eventId: eventId ?? undefined,
                createdAt: at,
                deliverAfter: at,
              })),
            );
          }
        }

        tx.insert(nearbyAnswers)
          .values({
            askId,
            userId,
            responderFirstName: responderFirst,
            saw: input.saw,
            at: sawAt,
            lat: input.spot?.lat ?? null,
            lon: input.spot?.lon ?? null,
            placeWords,
            note,
            eventId,
            createdAt: at,
          })
          .run();

        return { tripId: rec.ask.tripId, eventId, rev };
      }, IMMEDIATE),
    );
  }

  report(askId: number, userId: string, reason: string, now: Date): Promise<NearbyAskReportResult> {
    return settle(() =>
      this.db.transaction((tx) => {
        const rec = tx
          .select({
            ask: nearbyAsks,
            ownerEmail: user.email,
            ownerName: user.name,
          })
          .from(nearbyAsks)
          .innerJoin(
            nearbyRecipients,
            and(eq(nearbyRecipients.askId, nearbyAsks.id), eq(nearbyRecipients.userId, userId)),
          )
          .innerJoin(user, eq(user.id, nearbyAsks.aboutId))
          .where(eq(nearbyAsks.id, askId))
          .get();
        if (!rec) throw new NotFoundError('No such request');
        const saved = tx
          .insert(nearbyAskReports)
          .values({ askId, userId, reason, status: 'open', createdAt: now.toISOString() })
          .onConflictDoNothing()
          .returning({ id: nearbyAskReports.id })
          .get() as { readonly id: number } | undefined;
        // Reported before: the person it is about has had this one's email.
        if (!saved) return { askId, reportId: null, ownerEmail: null };
        return {
          askId,
          reportId: saved.id,
          ownerEmail: {
            askId,
            nonce: rec.ask.nonce,
            ownerEmail: rec.ownerEmail,
            ownerName: rec.ownerName,
            areaLabel: rec.ask.areaName,
            reason,
          },
        };
      }, IMMEDIATE),
    );
  }

  listReports(status: NearbyReportStatus | 'all'): Promise<readonly ReportedNearbyAsk[]> {
    return settle(() => loadReports(this.db, status === 'all' ? undefined : eq(nearbyAskReports.status, status)));
  }

  openReportCount(): Promise<number> {
    return settle(
      () =>
        this.db.select({ n: count() }).from(nearbyAskReports).where(eq(nearbyAskReports.status, 'open')).get()?.n ?? 0,
    );
  }

  dismissReport(reportId: number, actor: AuditActor): Promise<ReportedNearbyAsk> {
    return settle(() =>
      this.db.transaction((tx) => {
        const target = tx
          .select({ status: nearbyAskReports.status })
          .from(nearbyAskReports)
          .where(eq(nearbyAskReports.id, reportId))
          .get();
        if (!target) throw new NotFoundError('No such report');
        if (target.status !== 'open') throw new ConflictError('This report is already closed');
        tx.update(nearbyAskReports)
          .set({ status: 'dismissed', resolvedAt: new Date().toISOString(), resolvedBy: actor.userId })
          .where(eq(nearbyAskReports.id, reportId))
          .run();
        recordAuditTx(tx, {
          actor,
          action: 'report.dismiss',
          entity: 'report',
          entityId: `nearby-${String(reportId)}`,
          after: { status: 'dismissed' },
        });
        const report = loadReports(tx, eq(nearbyAskReports.id, reportId))[0];
        if (!report) throw new NotFoundError('No such report');
        return report;
      }, IMMEDIATE),
    );
  }

  nonceOf(askId: number): Promise<string | null> {
    return settle(
      () =>
        this.db.select({ nonce: nearbyAsks.nonce }).from(nearbyAsks).where(eq(nearbyAsks.id, askId)).get()?.nonce ??
        null,
    );
  }

  stop(
    askId: number,
    nonce: string,
    now: Date,
  ): Promise<{
    readonly askId: number;
    readonly stopped: boolean;
    readonly tripId: number;
    readonly rev: number | null;
  } | null> {
    return settle(() =>
      this.db.transaction((tx) => {
        const ask = tx
          .select({
            id: nearbyAsks.id,
            tripId: nearbyAsks.tripId,
            aboutId: nearbyAsks.aboutId,
            nonce: nearbyAsks.nonce,
            status: nearbyAsks.status,
          })
          .from(nearbyAsks)
          .where(eq(nearbyAsks.id, askId))
          .get();
        if (ask?.nonce !== nonce) return null;
        if (ask.status !== 'open') {
          // Closed by a "home safe" that can still be taken back: that must not open it again now (`reopenForPersonTx`).
          tx.update(nearbyAsks)
            .set({ status: 'stopped' })
            .where(and(eq(nearbyAsks.id, askId), eq(nearbyAsks.status, 'cleared')))
            .run();
          return { askId: ask.id, stopped: false, tripId: ask.tripId, rev: null };
        }
        closeForPersonTx(tx, ask.tripId, ask.aboutId, 'stopped', now);
        const trip = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, ask.tripId)).get();
        const nextRev = (trip?.rev ?? 0) + 1;
        tx.update(trips).set({ rev: nextRev }).where(eq(trips.id, ask.tripId)).run();
        return { askId: ask.id, stopped: true, tripId: ask.tripId, rev: nextRev };
      }, IMMEDIATE),
    );
  }

  runDueAsks(now: Date, opts: { readonly enabled: boolean }): Promise<readonly CreatedNearbyAsk[]> {
    if (!opts.enabled) return Promise.resolve([]);
    return settle(() => {
      const cutoff = new Date(now.getTime() - AUTO_ASK_AFTER_TOLD_MS).toISOString();
      const dueRows = this.db
        .select({ tripId: tripDue.tripId, userId: tripDue.userId })
        .from(tripDue)
        .where(and(eq(tripDue.step, DUE_STEP.told), isNotNull(tripDue.toldAt), lte(tripDue.toldAt, cutoff)))
        .all();
      const created: CreatedNearbyAsk[] = [];
      for (const row of dueRows) {
        try {
          const made = this.db.transaction((tx) => {
            const evalResult = evaluateWithDb(tx, row.tripId, row.userId, opts.enabled, now);
            if (!evalResult?.eligibility.ok) return null;
            return createAskTx(
              tx,
              row.tripId,
              row.userId,
              { requestedBy: null, requestedByKind: 'auto', label: 'The site' },
              { enabled: opts.enabled, now },
            );
          }, IMMEDIATE);
          if (made) created.push(made);
        } catch {
          // One failing candidate never blocks others.
        }
      }
      return created;
    });
  }
}

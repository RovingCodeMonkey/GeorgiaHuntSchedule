import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { LinkedQuestion, OutboxStore, PendingPhotoDelete, TripDueStore } from '../../../domain/stores.js';
import { SAVE_PHOTOS_NOTICE_DAYS } from '../../../domain/photos.js';
import { isBack, TRIP_LOG_KEPT_DAYS } from '../../../domain/trip-events.js';
import {
  notHome,
  reminderAt,
  reminderWindow,
  remindsToday,
  type NoticeChannel,
  type NoticeFacts,
  type NoticeKind,
  type NoticeState,
} from '../../../domain/trip-notices.js';
import { followersOver } from '../../../domain/trip-followers.js';
import { statusIn, type TripFollowerState } from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { devicesOf } from './device-store.js';
import { usable } from './friend-store.js';
import { settle } from './lookups.js';
import { firstName } from '../../../domain/trip-events.js';
import {
  outbox,
  nearbyAsks,
  nearbyRecipients,
  photoDeletes,
  tripDue,
  tripEvents,
  tripFollowers,
  tripMembers,
  trips,
  tripVehicles,
  user,
  userSettings,
} from './schema.js';
import { loadItemCounties } from './trip-due-state.js';
import { dueNow, enqueue, putOff, takeStep } from './trip-due.js';
import { loadTripEvents } from './trip-log.js';
import { enqueueTripPhotosTx } from './trip-photos.js';
import { loadTripState } from './trip-state.js';

type OutboxRow = typeof outbox.$inferSelect;

const toNotice = (row: OutboxRow): NoticeState => ({
  id: row.id,
  channel: row.channel as NoticeChannel,
  kind: row.kind as NoticeKind,
  tripId: row.tripId,
  aboutId: row.aboutId,
  toId: row.toId,
  followerId: row.followerId,
  eventId: row.eventId,
  nonce: row.nonce,
  createdAt: row.createdAt,
  attempts: row.attempts,
});

/** The times being watched on every trip (`domain/trip-due.ts`), for the timer and the links in its emails. */
export class SqliteTripDueStore implements TripDueStore {
  constructor(private readonly db: SqliteDb) {}

  waiting(now: Date, limit: number): Promise<number[]> {
    return settle(() => dueNow(this.db, now, limit));
  }

  takeStep(id: number, now: Date): Promise<boolean> {
    return settle(() => takeStep(this.db, id, now));
  }

  putOff(id: number, now: Date): Promise<void> {
    return settle(() => {
      putOff(this.db, id, now);
    });
  }

  linkedQuestion(id: number): Promise<LinkedQuestion | null> {
    return settle(() => {
      const row = this.db.select().from(tripDue).where(eq(tripDue.id, id)).get();
      const trip = row && loadTripState(this.db, row.tripId);
      if (!trip) return null;
      return { userId: row.userId, nonce: row.nonce, answeredNonce: row.before?.nonce ?? null, trip };
    });
  }
}

/** Notices to send (`domain/trip-notices.ts`). They are written with what caused them (`trip-due.ts`). */
export class SqliteOutboxStore implements OutboxStore {
  constructor(private readonly db: SqliteDb) {}

  waiting(now: Date, limit: number): Promise<number[]> {
    return settle(() =>
      this.db
        .select({ id: outbox.id })
        .from(outbox)
        .where(and(isNotNull(outbox.deliverAfter), lte(outbox.deliverAfter, now.toISOString())))
        .orderBy(asc(outbox.deliverAfter), asc(outbox.id))
        .limit(limit)
        .all()
        .map((r) => r.id),
    );
  }

  facts(id: number): Promise<NoticeFacts | null> {
    return settle(() => {
      const row = this.db.select().from(outbox).where(eq(outbox.id, id)).get();
      if (typeof row?.deliverAfter !== 'string') return null;
      const trip = loadTripState(this.db, row.tripId);
      if (!trip) return null;
      const follower = trip.followers.find((f) => f.id === row.followerId) ?? null;
      const to = this.addressOf(row, follower);
      if (!to) return null;
      const event = row.eventId === null ? undefined : loadTripEvents(this.db, row.tripId, [row.eventId])[0];
      const told =
        row.nonce === null
          ? undefined
          : this.db
              .select({ id: outbox.id })
              .from(outbox)
              .where(
                and(
                  eq(outbox.tripId, row.tripId),
                  eq(outbox.nonce, row.nonce),
                  eq(outbox.toId, row.toId),
                  row.followerId === null ? isNull(outbox.followerId) : eq(outbox.followerId, row.followerId),
                  inArray(outbox.kind, ['told', 'outage']),
                  eq(outbox.outcome, 'sent'),
                ),
              )
              .get();
      const member = trip.members.find((m) => m.user.id === row.toId && m.status === 'going');
      const unreadMessages = member
        ? trip.messages.filter((m) => m.rev > member.seenRev && m.byId !== row.toId).length
        : 0;
      let nearby: NoticeFacts['nearby'] = null;
      if ((row.kind === 'nearby_ask' || row.kind === 'nearby_clear') && row.nonce !== null) {
        const ask = this.db
          .select({
            ask: nearbyAsks,
            aboutName: user.name,
            reqName: sql<string | null>`(select name from user where id = ${nearbyAsks.requestedBy})`,
          })
          .from(nearbyAsks)
          .innerJoin(user, eq(user.id, nearbyAsks.aboutId))
          .where(eq(nearbyAsks.nonce, row.nonce))
          .get();
        if (ask) {
          const recCount =
            this.db
              .select({ c: sql<number>`count(*)` })
              .from(nearbyRecipients)
              .where(eq(nearbyRecipients.askId, ask.ask.id))
              .get()?.c ?? 0;
          nearby = {
            askId: ask.ask.id,
            firstName: firstName(ask.aboutName),
            areaLabel: ask.ask.areaName,
            overdueSince: ask.ask.overdueSince,
            vehicleLine: ask.ask.vehicleSummary,
            requesterLabel:
              ask.ask.requestedByKind === 'auto'
                ? 'The site'
                : ask.reqName
                  ? firstName(ask.reqName)
                  : ask.ask.requestedByKind === 'follower'
                    ? 'Their family'
                    : 'Their group',
            recipientCount: recCount,
            status: ask.ask.status,
          };
        }
      }
      return {
        notice: toNotice(row),
        to,
        follower,
        counties: follower ? loadItemCounties(this.db, trip.items) : new Map(),
        trip,
        event: event && !event.removed ? event : null,
        wasTold: told !== undefined,
        muted: member?.muted ?? false,
        unreadMessages,
        photoCount: trip.photoCount ?? 0,
        nearby,
      };
    });
  }

  /** Where a notice goes: a member's or a friend's account, or the address a member gave for someone at home. */
  private addressOf(row: OutboxRow, follower: TripFollowerState | null): NoticeFacts['to'] | null {
    if (follower && !follower.friend) {
      const noPhone = { hasPhone: false, wantsCheckIns: false, device: null };
      return follower.email === null ? null : { email: follower.email, usable: true, wantsEmails: true, ...noPhone };
    }
    const id = follower?.friend?.id ?? row.toId;
    const account = this.db
      .select({
        email: user.email,
        usable: sql<number>`${usable()}`,
        wantsEmails: userSettings.emailNotices,
        wantsCheckIns: userSettings.pushCheckIns,
      })
      .from(user)
      .leftJoin(userSettings, eq(userSettings.userId, user.id))
      .where(eq(user.id, id))
      .get();
    if (!account) return null;
    const phones = devicesOf(this.db, id);
    return {
      email: account.email,
      usable: Boolean(account.usable),
      wantsEmails: account.wantsEmails ?? true,
      hasPhone: phones.length > 0,
      wantsCheckIns: account.wantsCheckIns ?? true,
      device: phones.find((d) => d.id === row.deviceId) ?? null,
    };
  }

  close(id: number, outcome: 'sent' | 'dropped' | 'failed'): Promise<void> {
    return settle(() => {
      this.db.update(outbox).set({ outcome, deliverAfter: null }).where(eq(outbox.id, id)).run();
    });
  }

  retry(id: number, at: string): Promise<void> {
    return settle(() => {
      this.db
        .update(outbox)
        .set({ attempts: sql`${outbox.attempts} + 1`, deliverAfter: at })
        .where(eq(outbox.id, id))
        .run();
    });
  }

  remindNotHome(today: string): Promise<number> {
    return settle(() => {
      const window = reminderWindow(today);
      const lastDay = sql<string>`max(${trips.toDate}, coalesce(max(case when ${tripMembers.status} = 'going' then ${tripMembers.toDate} end), ''))`;
      const over = this.db
        .select({ id: trips.id, lastDay })
        .from(trips)
        .innerJoin(tripMembers, eq(tripMembers.tripId, trips.id))
        .where(isNull(trips.endedAt))
        .groupBy(trips.id)
        .having(sql`${lastDay} between ${window.from} and ${window.to}`)
        .all()
        .filter((t) => remindsToday(t.lastDay, today));
      let written = 0;
      for (const { id } of over) {
        this.db.transaction((tx) => {
          const trip = loadTripState(tx, id);
          if (!trip || notHome(trip).length === 0) return;
          const createdAt = new Date().toISOString();
          written += enqueue(
            tx,
            trip.members
              .filter((m) => m.status === 'going')
              .filter((m) => m.role === 'maker' || isBack(statusIn(trip, m.user.id)?.state ?? null))
              .map((m) => ({
                kind: 'not_home' as const,
                tripId: id,
                aboutId: null,
                to: { toId: m.user.id, followerId: null },
                of: `${String(id)}:${today}`,
                createdAt,
                deliverAfter: reminderAt(today),
              })),
          );
        });
      }
      return written;
    });
  }

  clearOldTrips(now: Date): Promise<{
    readonly events: number;
    readonly people: number;
    readonly followers: number;
    readonly photos: number;
  }> {
    return settle(() => {
      const followed = this.db
        .selectDistinct({ id: tripFollowers.tripId })
        .from(tripFollowers)
        .all()
        .flatMap(({ id }) => {
          const trip = loadTripState(this.db, id);
          return trip && followersOver(trip, now) ? [id] : [];
        });
      const before = new Date(now.getTime() - TRIP_LOG_KEPT_DAYS * 24 * 60 * 60_000).toISOString();
      const overRows = this.db
        .select({ id: trips.id })
        .from(trips)
        .where(and(isNotNull(trips.endedAt), lte(trips.endedAt, before)))
        .all();
      const overIds = overRows.map((r) => r.id);
      return this.db.transaction((tx) => {
        // Their notices go with them, and what they said stays without a name.
        const followers =
          followed.length === 0
            ? 0
            : tx.delete(tripFollowers).where(inArray(tripFollowers.tripId, followed)).run().changes;
        if (overIds.length === 0) return { events: 0, people: 0, followers, photos: 0 };
        const photos = enqueueTripPhotosTx(tx, overIds);
        tx.delete(outbox).where(inArray(outbox.tripId, overIds)).run();
        tx.delete(nearbyAsks).where(inArray(nearbyAsks.tripId, overIds)).run();
        tx.delete(tripDue).where(inArray(tripDue.tripId, overIds)).run();
        tx.delete(tripVehicles).where(inArray(tripVehicles.tripId, overIds)).run();
        // Phone places and trip_photos go with their lines (photos queued above & by trigger).
        const events = tx.delete(tripEvents).where(inArray(tripEvents.tripId, overIds)).run().changes;
        const people = tx
          .update(tripMembers)
          .set({ homeBy: null, phone: '', vehicle: '', tag: '', lastOnlineAt: null })
          .where(
            and(
              inArray(tripMembers.tripId, overIds),
              or(
                isNotNull(tripMembers.homeBy),
                isNotNull(tripMembers.lastOnlineAt),
                ne(tripMembers.phone, ''),
                ne(tripMembers.vehicle, ''),
                ne(tripMembers.tag, ''),
              ),
            ),
          )
          .run().changes;
        return { events, people, followers, photos };
      });
    });
  }

  remindSavePhotos(now: Date): Promise<number> {
    return settle(() => {
      const warnFrom = new Date(now.getTime() - TRIP_LOG_KEPT_DAYS * 24 * 60 * 60_000).toISOString();
      const warnTo = new Date(
        now.getTime() - (TRIP_LOG_KEPT_DAYS - SAVE_PHOTOS_NOTICE_DAYS) * 24 * 60 * 60_000,
      ).toISOString();
      const candidates = this.db
        .select({ id: trips.id })
        .from(trips)
        .where(and(isNotNull(trips.endedAt), gte(trips.endedAt, warnFrom), lte(trips.endedAt, warnTo)))
        .all();
      let written = 0;
      for (const { id } of candidates) {
        this.db.transaction((tx) => {
          const trip = loadTripState(tx, id);
          if (!trip || (trip.photoCount ?? 0) === 0) return;
          const createdAt = now.toISOString();
          written += enqueue(
            tx,
            trip.members
              .filter((m) => m.status === 'going')
              .map((m) => ({
                kind: 'save_photos' as const,
                tripId: id,
                aboutId: null,
                to: { toId: m.user.id, followerId: null },
                of: `${String(id)}:save-photos`,
                createdAt,
                deliverAfter: createdAt,
              })),
          );
        });
      }
      return written;
    });
  }

  pendingPhotoDeletes(now: Date, limit: number): Promise<readonly PendingPhotoDelete[]> {
    return settle(() =>
      this.db
        .select({
          id: photoDeletes.id,
          storageKey: photoDeletes.storageKey,
          attempts: photoDeletes.attempts,
        })
        .from(photoDeletes)
        .where(lte(photoDeletes.deliverAfter, now.toISOString()))
        .orderBy(asc(photoDeletes.deliverAfter), asc(photoDeletes.id))
        .limit(limit)
        .all(),
    );
  }

  completePhotoDelete(id: number): Promise<void> {
    return settle(() => {
      this.db.delete(photoDeletes).where(eq(photoDeletes.id, id)).run();
    });
  }

  retryPhotoDelete(id: number, nextAt: string): Promise<void> {
    return settle(() => {
      this.db
        .update(photoDeletes)
        .set({ attempts: sql`${photoDeletes.attempts} + 1`, deliverAfter: nextAt })
        .where(eq(photoDeletes.id, id))
        .run();
    });
  }
}

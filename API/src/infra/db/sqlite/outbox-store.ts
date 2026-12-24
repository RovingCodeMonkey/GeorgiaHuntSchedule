import { and, asc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { LinkedQuestion, OutboxStore, TripDueStore } from '../../../domain/stores.js';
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
import { statusIn } from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { usable } from './friend-store.js';
import { settle } from './lookups.js';
import { outbox, tripDue, tripEvents, tripMembers, trips, tripVehicles, user, userSettings } from './schema.js';
import { dueNow, enqueue, putOff, takeStep } from './trip-due.js';
import { loadTripEvents } from './trip-log.js';
import { loadTripState } from './trip-state.js';

type OutboxRow = typeof outbox.$inferSelect;

const toNotice = (row: OutboxRow): NoticeState => ({
  id: row.id,
  channel: row.channel as NoticeChannel,
  kind: row.kind as NoticeKind,
  tripId: row.tripId,
  aboutId: row.aboutId,
  toId: row.toId,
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
      const to = this.db
        .select({
          email: user.email,
          usable: sql<number>`${usable()}`,
          wantsEmails: userSettings.emailNotices,
        })
        .from(user)
        .leftJoin(userSettings, eq(userSettings.userId, user.id))
        .where(eq(user.id, row.toId))
        .get();
      const trip = loadTripState(this.db, row.tripId);
      if (!to || !trip) return null;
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
                  inArray(outbox.kind, ['told', 'outage']),
                  eq(outbox.outcome, 'sent'),
                ),
              )
              .get();
      return {
        notice: toNotice(row),
        to: { email: to.email, usable: Boolean(to.usable), wantsEmails: to.wantsEmails ?? true },
        trip,
        event: event && !event.removed ? event : null,
        wasTold: told !== undefined,
      };
    });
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
                toId: m.user.id,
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

  clearOldTrips(now: Date): Promise<{ readonly events: number; readonly people: number }> {
    return settle(() => {
      const before = new Date(now.getTime() - TRIP_LOG_KEPT_DAYS * 24 * 60 * 60_000).toISOString();
      const over = this.db
        .select({ id: trips.id })
        .from(trips)
        .where(and(isNotNull(trips.endedAt), lte(trips.endedAt, before)));
      return this.db.transaction((tx) => {
        tx.delete(outbox).where(inArray(outbox.tripId, over)).run();
        tx.delete(tripDue).where(inArray(tripDue.tripId, over)).run();
        tx.delete(tripVehicles).where(inArray(tripVehicles.tripId, over)).run();
        // Phone places go with their lines; they went an hour after the trip ended anyway.
        const events = tx.delete(tripEvents).where(inArray(tripEvents.tripId, over)).run().changes;
        const people = tx
          .update(tripMembers)
          .set({ homeBy: null, phone: '', vehicle: '', tag: '' })
          .where(
            and(
              inArray(tripMembers.tripId, over),
              or(
                isNotNull(tripMembers.homeBy),
                ne(tripMembers.phone, ''),
                ne(tripMembers.vehicle, ''),
                ne(tripMembers.tag, ''),
              ),
            ),
          )
          .run().changes;
        return { events, people };
      });
    });
  }
}

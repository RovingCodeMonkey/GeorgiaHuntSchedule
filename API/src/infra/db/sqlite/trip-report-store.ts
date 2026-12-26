/**
 * SQLite store for reported trip messages (`trip_message_reports`).
 * Staff read methods deliberately query only the reported message, its attached photos, and the reporter/author —
 * never joining or selecting from `trips`, `trip_items`, `trip_members`, or any other log line.
 */
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type {
  AuditActor,
  RemovedReportedMessage,
  ReportedMessage,
  ReportedMessagePerson,
  ReportStatus,
  TripReportStore,
} from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { tripEvents, tripMessageReports, tripPhotos, trips, user } from './schema.js';
import { loadTripEvents, type TripDb } from './trip-log.js';
import { enqueueEventPhotosTx, loadEventPhotos } from './trip-photos.js';
import { goingOrForbidden, onTrip } from './trip-state.js';

interface RawReportRow {
  readonly id: number;
  readonly eventId: number;
  readonly reporterId: string | null;
  readonly reason: string;
  readonly status: ReportStatus;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly resolvedBy: string | null;
  readonly messageAt: string;
  readonly messageText: string;
  readonly messageRemovedAt: string | null;
  readonly authorId: string | null;
}

function hydrateReports(db: TripDb, rows: readonly RawReportRow[]): ReportedMessage[] {
  if (rows.length === 0) return [];
  const userIds = [
    ...new Set(rows.flatMap((r) => [r.reporterId, r.authorId, r.resolvedBy].filter((v): v is string => v !== null))),
  ];
  const people = new Map<string, ReportedMessagePerson>();
  if (userIds.length > 0) {
    for (const u of db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(inArray(user.id, userIds))
      .all()) {
      people.set(u.id, u);
    }
  }
  const eventIds = [...new Set(rows.map((r) => r.eventId))];
  const photosByEvent = loadEventPhotos(db, eventIds);
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    reason: r.reason,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
    resolvedByName: r.resolvedBy ? (people.get(r.resolvedBy)?.name ?? null) : null,
    reporter: r.reporterId ? (people.get(r.reporterId) ?? null) : null,
    author: r.authorId ? (people.get(r.authorId) ?? null) : null,
    message: {
      at: r.messageAt,
      text: r.messageRemovedAt !== null ? '' : r.messageText,
      removed: r.messageRemovedAt !== null,
      photos:
        r.messageRemovedAt !== null
          ? []
          : (photosByEvent.get(r.eventId) ?? []).map((p) => ({
              id: p.id,
              width: p.width,
              height: p.height,
              alt: p.alt,
              ready: p.ready,
            })),
    },
  }));
}

function selectReportRows(db: TripDb, where?: ReturnType<typeof eq>): RawReportRow[] {
  const base = db
    .select({
      id: tripMessageReports.id,
      eventId: tripMessageReports.eventId,
      reporterId: tripMessageReports.reporterId,
      reason: tripMessageReports.reason,
      status: tripMessageReports.status,
      createdAt: tripMessageReports.createdAt,
      resolvedAt: tripMessageReports.resolvedAt,
      resolvedBy: tripMessageReports.resolvedBy,
      messageAt: tripEvents.at,
      messageText: tripEvents.note,
      messageRemovedAt: tripEvents.removedAt,
      authorId: tripEvents.byId,
    })
    .from(tripMessageReports)
    .innerJoin(tripEvents, eq(tripEvents.id, tripMessageReports.eventId));
  return (where ? base.where(where) : base)
    .orderBy(
      sql`CASE WHEN ${tripMessageReports.status} = 'open' THEN 0 ELSE 1 END`,
      desc(tripMessageReports.createdAt),
      desc(tripMessageReports.id),
    )
    .all();
}

function loadOneReport(tx: SqliteTx, reportId: number): ReportedMessage | null {
  const rows = selectReportRows(tx, eq(tripMessageReports.id, reportId));
  return hydrateReports(tx, rows)[0] ?? null;
}

export class SqliteTripReportStore implements TripReportStore {
  constructor(private readonly db: SqliteDb) {}

  create(
    tripId: number,
    eventId: number,
    reporterId: string,
    reason: string,
  ): Promise<{ readonly id: number; readonly hasPhotos: boolean }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, reporterId);
        goingOrForbidden(state, reporterId);
        const event = tx
          .select({ id: tripEvents.id, byId: tripEvents.byId, removedAt: tripEvents.removedAt })
          .from(tripEvents)
          .where(and(eq(tripEvents.id, eventId), eq(tripEvents.tripId, tripId), eq(tripEvents.kind, 'message')))
          .get();
        if (event?.removedAt !== null) throw new NotFoundError('No such message');
        if (event.byId === reporterId) {
          throw new ValidationError('You can remove your own message instead');
        }
        const existing = tx
          .select({ id: tripMessageReports.id })
          .from(tripMessageReports)
          .where(
            and(
              eq(tripMessageReports.eventId, eventId),
              eq(tripMessageReports.reporterId, reporterId),
              eq(tripMessageReports.status, 'open'),
            ),
          )
          .get();
        if (existing) throw new ConflictError('You already reported this message');

        const created = tx
          .insert(tripMessageReports)
          .values({
            tripId,
            eventId,
            reporterId,
            reason,
            status: 'open',
            createdAt: new Date().toISOString(),
          })
          .returning({ id: tripMessageReports.id })
          .get();
        const photo = tx
          .select({ id: tripPhotos.id })
          .from(tripPhotos)
          .where(eq(tripPhotos.eventId, eventId))
          .limit(1)
          .get();
        return { id: created.id, hasPhotos: photo !== undefined };
      }),
    );
  }

  list(status: ReportStatus | 'all' = 'open'): Promise<readonly ReportedMessage[]> {
    return settle(() => {
      const rows = selectReportRows(this.db, status === 'all' ? undefined : eq(tripMessageReports.status, status));
      return hydrateReports(this.db, rows);
    });
  }

  get(reportId: number): Promise<ReportedMessage | null> {
    return settle(() => {
      const rows = selectReportRows(this.db, eq(tripMessageReports.id, reportId));
      return hydrateReports(this.db, rows)[0] ?? null;
    });
  }

  openCount(): Promise<number> {
    return settle(
      () =>
        this.db
          .select({ n: count() })
          .from(tripMessageReports)
          .where(eq(tripMessageReports.status, 'open'))
          .get()?.n ?? 0,
    );
  }

  getPhotoForRead(
    reportId: number,
    photoId: number,
  ): Promise<{
    readonly storageKey: string;
    readonly hasThumb: boolean;
    readonly bytes: number | null;
    readonly thumbBytes: number | null;
  } | null> {
    return settle(() => {
      const row = this.db
        .select({
          storageKey: tripPhotos.storageKey,
          bytes: tripPhotos.bytes,
          thumbBytes: tripPhotos.thumbBytes,
        })
        .from(tripMessageReports)
        .innerJoin(tripEvents, eq(tripEvents.id, tripMessageReports.eventId))
        .innerJoin(tripPhotos, eq(tripPhotos.eventId, tripMessageReports.eventId))
        .where(
          and(
            eq(tripMessageReports.id, reportId),
            eq(tripPhotos.id, photoId),
            isNotNull(tripPhotos.uploadedAt),
            isNull(tripEvents.removedAt),
          ),
        )
        .get();
      if (!row) return null;
      return {
        storageKey: row.storageKey,
        hasThumb: row.thumbBytes !== null,
        bytes: row.bytes,
        thumbBytes: row.thumbBytes,
      };
    });
  }

  removeMessage(reportId: number, actor: AuditActor): Promise<RemovedReportedMessage> {
    return settle(() =>
      this.db.transaction((tx) => {
        const target = tx
          .select({
            id: tripMessageReports.id,
            tripId: tripMessageReports.tripId,
            eventId: tripMessageReports.eventId,
            status: tripMessageReports.status,
            removedAt: tripEvents.removedAt,
          })
          .from(tripMessageReports)
          .innerJoin(tripEvents, eq(tripEvents.id, tripMessageReports.eventId))
          .where(eq(tripMessageReports.id, reportId))
          .get();
        if (!target) throw new NotFoundError('No such report');

        const trip = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, target.tripId)).get();
        if (!trip) throw new NotFoundError('No such report');

        const now = new Date().toISOString();
        let rev = trip.rev;
        let photoCount = 0;
        if (target.removedAt === null) {
          photoCount = enqueueEventPhotosTx(tx, target.eventId);
          rev = trip.rev + 1;
          tx.update(tripEvents)
            .set({ note: '', removedAt: now, rev })
            .where(eq(tripEvents.id, target.eventId))
            .run();
          tx.update(trips).set({ rev }).where(eq(trips.id, target.tripId)).run();
        }
        tx.update(tripMessageReports)
          .set({ status: 'removed', resolvedAt: now, resolvedBy: actor.userId })
          .where(and(eq(tripMessageReports.eventId, target.eventId), eq(tripMessageReports.status, 'open')))
          .run();

        recordAuditTx(tx, {
          actor,
          action: 'report.remove',
          entity: 'report',
          entityId: String(reportId),
          after: { status: 'removed', photoCount },
        });

        const report = loadOneReport(tx, reportId);
        const event = loadTripEvents(tx, target.tripId, [target.eventId])[0];
        if (!report || !event) throw new NotFoundError('No such report');
        return { report, tripId: target.tripId, eventId: target.eventId, rev, event };
      }),
    );
  }

  dismiss(reportId: number, actor: AuditActor): Promise<ReportedMessage> {
    return settle(() =>
      this.db.transaction((tx) => {
        const target = tx
          .select({ id: tripMessageReports.id, status: tripMessageReports.status })
          .from(tripMessageReports)
          .where(eq(tripMessageReports.id, reportId))
          .get();
        if (!target) throw new NotFoundError('No such report');
        if (target.status !== 'open') throw new ConflictError('This report is already closed');

        const now = new Date().toISOString();
        tx.update(tripMessageReports)
          .set({ status: 'dismissed', resolvedAt: now, resolvedBy: actor.userId })
          .where(eq(tripMessageReports.id, reportId))
          .run();

        recordAuditTx(tx, {
          actor,
          action: 'report.dismiss',
          entity: 'report',
          entityId: String(reportId),
          after: { status: 'dismissed' },
        });

        const report = loadOneReport(tx, reportId);
        if (!report) throw new NotFoundError('No such report');
        return report;
      }),
    );
  }
}

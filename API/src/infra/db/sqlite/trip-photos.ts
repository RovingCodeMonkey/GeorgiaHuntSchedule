/**
 * SQLite helpers for trip photos and the durable `photo_deletes` queue.
 * Personal data, never audited. `storage_key` is kept strictly inside the server and storage adapters.
 */
import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { AlreadyUploadedError, ConflictError, ForbiddenError, NotFoundError } from '../../../domain/errors.js';
import { MAX_PHOTOS_PER_TRIP, type PhotoSize, type TripPhotoState } from '../../../domain/photos.js';
import type { UploadedPhotoItem } from '../../../domain/stores.js';
import type { TripDb } from './trip-log.js';
import type { SqliteTx } from './lookups.js';
import { photoDeletes, tripEvents, tripMessageReports, tripPhotos, trips, user } from './schema.js';
import { goingOrForbidden, onTrip } from './trip-state.js';

export const randomPhotoKey = (): string => `photos/${randomBytes(16).toString('hex')}`;

/** Explicitly enqueues storage keys into `photo_deletes` (belt-and-suspenders alongside the SQLite AFTER DELETE trigger). */
export function enqueuePhotoDeletesTx(tx: SqliteTx, storageKeys: readonly string[]): void {
  if (storageKeys.length === 0) return;
  const now = new Date().toISOString();
  for (const storageKey of storageKeys) {
    tx.insert(photoDeletes)
      .values({ storageKey, createdAt: now, deliverAfter: now, attempts: 0 })
      .onConflictDoNothing({ target: photoDeletes.storageKey })
      .run();
  }
}

export function enqueueTripPhotosTx(tx: SqliteTx, tripIds: readonly number[]): number {
  if (tripIds.length === 0) return 0;
  const rows = tx
    .select({ storageKey: tripPhotos.storageKey })
    .from(tripPhotos)
    .where(inArray(tripPhotos.tripId, [...tripIds]))
    .all();
  enqueuePhotoDeletesTx(
    tx,
    rows.map((r) => r.storageKey),
  );
  return rows.length;
}

export function enqueueEventPhotosTx(tx: SqliteTx, eventId: number): number {
  const rows = tx
    .select({ storageKey: tripPhotos.storageKey })
    .from(tripPhotos)
    .where(eq(tripPhotos.eventId, eventId))
    .all();
  enqueuePhotoDeletesTx(
    tx,
    rows.map((r) => r.storageKey),
  );
  if (rows.length > 0) {
    tx.delete(tripPhotos).where(eq(tripPhotos.eventId, eventId)).run();
  }
  return rows.length;
}

export function deleteUserPhotosTx(tx: SqliteTx, tripId: number, userId: string): void {
  const rows = tx
    .select({ id: tripPhotos.id, eventId: tripPhotos.eventId, storageKey: tripPhotos.storageKey })
    .from(tripPhotos)
    .where(and(eq(tripPhotos.tripId, tripId), eq(tripPhotos.byId, userId)))
    .all();
  if (rows.length === 0) return;
  enqueuePhotoDeletesTx(
    tx,
    rows.map((r) => r.storageKey),
  );
  const eventIds = [...new Set(rows.map((r) => r.eventId))];
  tx.delete(tripPhotos)
    .where(
      inArray(
        tripPhotos.id,
        rows.map((r) => r.id),
      ),
    )
    .run();

  const trip = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, tripId)).get();
  if (!trip) return;
  let nextRev = trip.rev;
  const now = new Date().toISOString();
  for (const eventId of eventIds) {
    const event = tx
      .select({ id: tripEvents.id, note: tripEvents.note, removedAt: tripEvents.removedAt })
      .from(tripEvents)
      .where(eq(tripEvents.id, eventId))
      .get();
    if (event?.removedAt !== null || event.note.trim().length > 0) continue;
    const remaining = tx.select({ id: tripPhotos.id }).from(tripPhotos).where(eq(tripPhotos.eventId, eventId)).get();
    if (remaining) continue;
    nextRev += 1;
    tx.update(tripEvents).set({ removedAt: now, rev: nextRev }).where(eq(tripEvents.id, eventId)).run();
  }
  if (nextRev > trip.rev) {
    tx.update(trips).set({ rev: nextRev }).where(eq(trips.id, tripId)).run();
  }
}

export function loadEventPhotos(db: TripDb, eventIds: readonly number[]): Map<number, TripPhotoState[]> {
  const map = new Map<number, TripPhotoState[]>();
  if (eventIds.length === 0) return map;
  const rows = db
    .select()
    .from(tripPhotos)
    .where(inArray(tripPhotos.eventId, [...eventIds]))
    .orderBy(asc(tripPhotos.eventId), asc(tripPhotos.position), asc(tripPhotos.id))
    .all();
  for (const r of rows) {
    const list = map.get(r.eventId) ?? [];
    list.push({
      id: r.id,
      width: r.width,
      height: r.height,
      alt: r.alt,
      ready: r.uploadedAt !== null,
      bytes: r.bytes,
    });
    map.set(r.eventId, list);
  }
  return map;
}

export function countUploadedPhotos(db: TripDb, tripId: number): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(tripPhotos)
      .innerJoin(tripEvents, eq(tripEvents.id, tripPhotos.eventId))
      .where(and(eq(tripPhotos.tripId, tripId), isNotNull(tripPhotos.uploadedAt), isNull(tripEvents.removedAt)))
      .get()?.n ?? 0
  );
}

export function insertPhotoSlotsTx(
  tx: SqliteTx,
  tripId: number,
  eventId: number,
  userId: string,
  slots: readonly { readonly width: number; readonly height: number; readonly alt: string }[],
  createdAt: string,
): TripPhotoState[] {
  if (slots.length === 0) return [];
  const currentCount =
    tx
      .select({ n: sql<number>`count(*)` })
      .from(tripPhotos)
      .where(eq(tripPhotos.tripId, tripId))
      .get()?.n ?? 0;
  if (currentCount + slots.length > MAX_PHOTOS_PER_TRIP) {
    throw new ConflictError(`A trip can have at most ${String(MAX_PHOTOS_PER_TRIP)} photos`);
  }
  return slots.map((slot, position) => {
    const storageKey = randomPhotoKey();
    const row = tx
      .insert(tripPhotos)
      .values({
        tripId,
        eventId,
        byId: userId,
        position,
        storageKey,
        width: slot.width,
        height: slot.height,
        alt: slot.alt,
        bytes: null,
        thumbBytes: null,
        uploadedAt: null,
        createdAt,
      })
      .returning({ id: tripPhotos.id })
      .get();
    return {
      id: row.id,
      width: slot.width,
      height: slot.height,
      alt: slot.alt,
      ready: false,
      bytes: null,
    };
  });
}

/** Refuses a picture that is there already: what others saw, and may have reported, is never replaced. */
export function assertNotUploaded(
  row: { readonly uploadedAt: string | null; readonly thumbBytes: number | null },
  kind: PhotoSize,
): void {
  if ((kind === 'full' ? row.uploadedAt : row.thumbBytes) !== null) {
    throw new AlreadyUploadedError('This photo is already uploaded');
  }
}

/** Staff see a reported message as it was. Its sender isn't told that someone reported it, only that this can't be done. */
export function assertNotReported(tx: SqliteTx, eventId: number): void {
  const reported = tx
    .select({ id: tripMessageReports.id })
    .from(tripMessageReports)
    .where(and(eq(tripMessageReports.eventId, eventId), eq(tripMessageReports.status, 'open')))
    .limit(1)
    .get();
  if (reported) throw new ConflictError('This photo can’t be added');
}

export function preparePhotoUploadTx(
  tx: SqliteTx,
  tripId: number,
  photoId: number,
  userId: string,
  kind: PhotoSize,
): { readonly storageKey: string } {
  const state = onTrip(tx, tripId, userId);
  goingOrForbidden(state, userId);
  const row = tx
    .select({
      storageKey: tripPhotos.storageKey,
      eventId: tripPhotos.eventId,
      byId: tripPhotos.byId,
      uploadedAt: tripPhotos.uploadedAt,
      thumbBytes: tripPhotos.thumbBytes,
      removedAt: tripEvents.removedAt,
    })
    .from(tripPhotos)
    .innerJoin(tripEvents, eq(tripEvents.id, tripPhotos.eventId))
    .where(and(eq(tripPhotos.tripId, tripId), eq(tripPhotos.id, photoId)))
    .get();
  if (row?.removedAt !== null) throw new NotFoundError('No such photo');
  if (row.byId !== userId) throw new ForbiddenError('Only the sender uploads this photo');
  assertNotUploaded(row, kind);
  assertNotReported(tx, row.eventId);
  return { storageKey: row.storageKey };
}

export function getPhotoForReadTx(
  tx: SqliteTx,
  tripId: number,
  photoId: number,
  userId: string,
): {
  readonly storageKey: string;
  readonly hasThumb: boolean;
  readonly bytes: number | null;
  readonly thumbBytes: number | null;
} | null {
  const state = onTrip(tx, tripId, userId);
  const me = state.members.find((m) => m.user.id === userId);
  if (me?.status !== 'going') return null;
  const row = tx
    .select({
      storageKey: tripPhotos.storageKey,
      bytes: tripPhotos.bytes,
      thumbBytes: tripPhotos.thumbBytes,
      uploadedAt: tripPhotos.uploadedAt,
      removedAt: tripEvents.removedAt,
    })
    .from(tripPhotos)
    .innerJoin(tripEvents, eq(tripEvents.id, tripPhotos.eventId))
    .where(and(eq(tripPhotos.tripId, tripId), eq(tripPhotos.id, photoId)))
    .get();
  if (!row || row.uploadedAt === null || row.removedAt !== null) return null;
  return {
    storageKey: row.storageKey,
    hasThumb: row.thumbBytes !== null,
    bytes: row.bytes,
    thumbBytes: row.thumbBytes,
  };
}

export function listUploadedPhotosDb(db: TripDb, tripId: number): UploadedPhotoItem[] {
  return db
    .select({
      id: tripPhotos.id,
      eventId: tripPhotos.eventId,
      at: tripEvents.at,
      byName: sql<string>`coalesce(${user.name}, 'Member')`,
      alt: tripPhotos.alt,
      width: tripPhotos.width,
      height: tripPhotos.height,
      bytes: sql<number>`coalesce(${tripPhotos.bytes}, 0)`,
    })
    .from(tripPhotos)
    .innerJoin(tripEvents, eq(tripEvents.id, tripPhotos.eventId))
    .leftJoin(user, eq(user.id, tripPhotos.byId))
    .where(and(eq(tripPhotos.tripId, tripId), isNotNull(tripPhotos.uploadedAt), isNull(tripEvents.removedAt)))
    .orderBy(asc(tripEvents.at), asc(tripPhotos.position), asc(tripPhotos.id))
    .all();
}

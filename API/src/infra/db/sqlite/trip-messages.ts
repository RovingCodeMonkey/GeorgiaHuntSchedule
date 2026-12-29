/**
 * Trip conversation messages, removal, and per-person read cursor (`seen_rev`).
 * Personal data, never audited. `sayTx` is reused by both HTTP (`POST /messages`) and PR 2's WebSocket handler.
 */
import { and, eq, gte, ne, sql } from 'drizzle-orm';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../domain/errors.js';
import type { MessageInput, SaidMessage } from '../../../domain/stores.js';
import { MESSAGE_NOTICE_HOLD_MS, tappedAt, type TripEventState } from '../../../domain/trip-events.js';
import { isMaker, type TripState } from '../../../domain/trips.js';
import type { SqliteTx } from './lookups.js';
import { tripEvents, tripMembers, trips } from './schema.js';
import { enqueue } from './trip-due.js';
import { loadTripEvents, NO_PLACE } from './trip-log.js';
import { enqueueEventPhotosTx, insertPhotoSlotsTx } from './trip-photos.js';
import { goingOrForbidden, missing } from './trip-state.js';

function storedMessage(tx: SqliteTx, tripId: number, eventId: number): TripEventState {
  const event = loadTripEvents(tx, tripId, [eventId])[0];
  if (!event) throw new NotFoundError('No such message');
  return event;
}

/**
 * Adds a message (and optional pending photo slots) to the trip's conversation (idempotent on `by_id` + `client_id`).
 * Never bumps `planRev` or `infoRev`, and never calls `settleEnd` or `settleDue`.
 */
export function sayTx(tx: SqliteTx, state: TripState, userId: string, input: MessageInput): SaidMessage {
  goingOrForbidden(state, userId);
  const existing = tx
    .select({ id: tripEvents.id, tripId: tripEvents.tripId })
    .from(tripEvents)
    .where(and(eq(tripEvents.byId, userId), eq(tripEvents.clientId, input.clientId)))
    .get();
  if (existing) {
    if (existing.tripId !== state.id) throw new ConflictError('This message was sent for another trip');
    return { event: storedMessage(tx, state.id, existing.id), created: false };
  }

  const received = new Date();
  const now = received.toISOString();
  const at = tappedAt(input.at, input.sentAt, received);
  const rev = state.rev + 1;

  const id = tx
    .insert(tripEvents)
    .values({
      tripId: state.id,
      aboutId: userId,
      byId: userId,
      fromFollower: false,
      followerId: null,
      kind: 'message',
      byPhone: false,
      ...NO_PLACE,
      note: input.text,
      backBy: null,
      at,
      createdAt: now,
      clientId: input.clientId,
      rev,
    })
    .returning({ id: tripEvents.id })
    .get().id;

  insertPhotoSlotsTx(tx, state.id, id, userId, input.photos ?? [], now);

  tx.update(trips).set({ rev }).where(eq(trips.id, state.id)).run();
  // The sender has seen their own message, but not what others wrote meanwhile: one that waited on the phone can go while
  // nobody looks, and what counts as seen gets no notification.
  tx.update(tripMembers)
    .set({ seenRev: rev })
    .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, userId), gte(tripMembers.seenRev, state.rev)))
    .run();

  const deliverAfter = new Date(received.getTime() + MESSAGE_NOTICE_HOLD_MS).toISOString();
  enqueue(
    tx,
    state.members
      .filter((m) => m.status === 'going' && m.user.id !== userId && !m.muted)
      .map((m) => ({
        kind: 'message' as const,
        tripId: state.id,
        aboutId: userId,
        to: { toId: m.user.id, followerId: null },
        of: String(id),
        eventId: id,
        createdAt: now,
        deliverAfter,
      })),
  );

  return { event: storedMessage(tx, state.id, id), created: true };
}

/**
 * Removes a message in place: clears `note`, sets `removed_at`, and bumps `trips.rev` so open pages update.
 * Allowed for the message author and the trip maker. Gives the row as it is then, or null when it was removed already.
 */
export function removeMessageTx(
  tx: SqliteTx,
  state: TripState,
  eventId: number,
  userId: string,
): TripEventState | null {
  const me = goingOrForbidden(state, userId);
  const row = tx
    .select({ id: tripEvents.id, byId: tripEvents.byId, removedAt: tripEvents.removedAt })
    .from(tripEvents)
    .where(and(eq(tripEvents.tripId, state.id), eq(tripEvents.id, eventId), eq(tripEvents.kind, 'message')))
    .get();
  if (!row) throw new NotFoundError('No such message');
  if (row.byId !== userId && !isMaker(me)) throw new ForbiddenError('Only the author or trip maker removes a message');
  if (row.removedAt !== null) return null;

  const rev = state.rev + 1;
  const now = new Date().toISOString();
  enqueueEventPhotosTx(tx, row.id);
  tx.update(tripEvents).set({ note: '', removedAt: now, rev }).where(eq(tripEvents.id, row.id)).run();
  tx.update(trips).set({ rev }).where(eq(trips.id, state.id)).run();
  return storedMessage(tx, state.id, row.id);
}

/**
 * Advances a member's read cursor (`seen_rev`) up to `min(rev, trips.rev)`.
 * Never modifies `trips.rev` so reading never triggers refetches for others.
 */
export function markSeenTx(tx: SqliteTx, tripId: number, userId: string, rev: number): { readonly seenRev: number } {
  const trip = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, tripId)).get();
  const member = tx
    .select({ status: tripMembers.status, seenRev: tripMembers.seenRev })
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .get();
  if (!trip || !member || (member.status !== 'going' && member.status !== 'invited')) missing();
  if (member.status !== 'going') throw new ForbiddenError('Join the trip first');

  const target = Math.min(Math.max(0, rev), trip.rev);
  if (target <= member.seenRev) return { seenRev: member.seenRev };

  tx.update(tripMembers)
    .set({ seenRev: target })
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .run();
  return { seenRev: target };
}

/** Records when a member's last live connection closed without touching `trips.rev`. */
export function setLastOnlineTx(tx: SqliteTx, tripId: number, userId: string, at: string): void {
  tx.update(tripMembers)
    .set({ lastOnlineAt: at })
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .run();
}

/** Counts non-removed messages from other members with `rev > seenRev` (used for outbox/testing). */
export function countUnreadMessages(tx: SqliteTx, tripId: number, userId: string, seenRev: number): number {
  const rows = tx
    .select({ id: tripEvents.id })
    .from(tripEvents)
    .where(
      and(
        eq(tripEvents.tripId, tripId),
        eq(tripEvents.kind, 'message'),
        sql`${tripEvents.removedAt} IS NULL`,
        sql`${tripEvents.rev} > ${seenRev}`,
        ne(tripEvents.byId, userId),
      ),
    )
    .all();
  return rows.length;
}

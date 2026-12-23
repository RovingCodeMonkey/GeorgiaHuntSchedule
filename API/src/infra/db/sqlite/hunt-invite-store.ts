import { and, count, desc, eq, gte, inArray, isNull, ne, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import { ANSWERED_INVITE_DAYS, MAX_LISTED_INVITES, MAX_PENDING_INVITES } from '../../../domain/invites.js';
import { daysWithin, fitDays, huntDays, normalizeDays, type DayRange } from '../../../domain/mark-days.js';
import type { HuntInviteLists, HuntInviteStore, StoredHuntInvite } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { friendsNow, usable } from './friend-store.js';
import { inviteDayRows, markDayRows, markKey, writeInviteDays, writeMark } from './hunt-mark-store.js';
import { settle, type SqliteTx } from './lookups.js';
import { animals, huntInvites, huntMarkDays, huntMarks, hunts, user, weaponTypes } from './schema.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const sender = alias(user, 'invite_sender');
const recipient = alias(user, 'invite_recipient');

/** Hunt invites between friends (personal data: no audit entries). */
export class SqliteHuntInviteStore implements HuntInviteStore {
  constructor(private readonly db: SqliteDb) {}

  send(
    fromId: string,
    huntId: number,
    toIds: readonly string[],
    days: readonly DayRange[] | null | undefined,
    note: string,
    today: string,
  ): Promise<{ readonly invited: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const own = tx
          .select({
            status: huntMarks.status,
            start: hunts.startDate,
            end: hunts.endDate,
          })
          .from(huntMarks)
          .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
          .where(and(eq(huntMarks.userId, fromId), eq(huntMarks.huntId, huntId)))
          .get();
        if (!own) {
          if (!tx.select({ id: hunts.id }).from(hunts).where(eq(hunts.id, huntId)).get()) {
            throw new NotFoundError(`No hunt ${String(huntId)}`);
          }
        }
        if (own?.status !== 'going') throw new ConflictError('Mark this hunt Going before inviting friends');
        if (own.end !== null && own.end < today) throw new ConflictError('This hunt has ended');
        const stored = markDayRows(tx, and(eq(huntMarkDays.userId, fromId), eq(huntMarkDays.huntId, huntId)));
        const ownDays = fitDays(stored.get(markKey(fromId, huntId)) ?? [], own.start, own.end);
        // The invite's days: the sender's own (or the whole hunt) unless narrowed inside them, range by range.
        let chosen: readonly DayRange[] | null = ownDays;
        if (days) {
          if (!daysWithin(days, ownDays ?? huntDays(own.start, own.end))) {
            throw new ValidationError(
              ownDays ? 'Pick days within your own days on this hunt' : 'Pick days within the hunt’s own dates',
            );
          }
          chosen = normalizeDays(days);
        }

        const recipients = [...new Set(toIds)].filter((id) => id !== fromId);
        if (recipients.length === 0) throw new ValidationError('Pick a friend to invite');
        const usableIds = new Set(
          tx
            .select({ id: user.id })
            .from(user)
            .where(and(inArray(user.id, recipients), usable()))
            .all()
            .map((r) => r.id),
        );
        if (recipients.some((id) => !usableIds.has(id) || !friendsNow(tx, fromId, id))) {
          throw new ValidationError('You can only invite your friends');
        }

        const pendingNow = (): number =>
          tx
            .select({ n: count() })
            .from(huntInvites)
            .where(and(eq(huntInvites.fromUserId, fromId), eq(huntInvites.status, 'pending')))
            .get()?.n ?? 0;
        const values = { note };
        const invited: string[] = [];
        const now = new Date().toISOString();
        for (const toId of recipients) {
          const pending = tx
            .select({ id: huntInvites.id })
            .from(huntInvites)
            .where(
              and(
                eq(huntInvites.huntId, huntId),
                eq(huntInvites.fromUserId, fromId),
                eq(huntInvites.toUserId, toId),
                eq(huntInvites.status, 'pending'),
              ),
            )
            .get();
          if (pending) {
            tx.update(huntInvites).set(values).where(eq(huntInvites.id, pending.id)).run();
            writeInviteDays(tx, pending.id, chosen);
            continue;
          }
          if (pendingNow() >= MAX_PENDING_INVITES) {
            throw new ConflictError(
              `You can have at most ${String(MAX_PENDING_INVITES)} invites waiting; cancel some first`,
            );
          }
          const inserted = tx
            .insert(huntInvites)
            .values({ huntId, fromUserId: fromId, toUserId: toId, status: 'pending', createdAt: now, ...values })
            .returning({ id: huntInvites.id })
            .get();
          writeInviteDays(tx, inserted.id, chosen);
          invited.push(toId);
        }
        return { invited };
      }),
    );
  }

  list(userId: string, today: string): Promise<HuntInviteLists> {
    return settle(() => {
      const since = new Date(Date.now() - ANSWERED_INVITE_DAYS * DAY_MS).toISOString();
      return {
        incoming: invitesWhere(
          this.db,
          today,
          and(eq(huntInvites.toUserId, userId), eq(huntInvites.status, 'pending'), usable(sender)),
        ),
        outgoing: invitesWhere(
          this.db,
          today,
          and(
            eq(huntInvites.fromUserId, userId),
            or(eq(huntInvites.status, 'pending'), gte(huntInvites.respondedAt, since)),
            usable(recipient),
          ),
        ),
      };
    });
  }

  accept(userId: string, inviteId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const invite = pendingTo(tx, userId, inviteId);
        const hunt = tx
          .select({ start: hunts.startDate, end: hunts.endDate })
          .from(hunts)
          .where(eq(hunts.id, invite.huntId))
          .get();
        // Ranges a later booklet change put outside the hunt are left out (none left: the whole hunt), as for marks.
        const fitting = fitDays(
          inviteDayRows(tx, [inviteId]).get(inviteId) ?? [],
          hunt?.start ?? null,
          hunt?.end ?? null,
        );
        writeMark(tx, userId, invite.huntId, 'going', fitting);
        answer(tx, inviteId, 'accepted');
      });
    });
  }

  decline(userId: string, inviteId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        pendingTo(tx, userId, inviteId);
        answer(tx, inviteId, 'declined');
      });
    });
  }

  cancel(userId: string, inviteId: number): Promise<void> {
    return settle(() => {
      this.db
        .delete(huntInvites)
        .where(and(eq(huntInvites.id, inviteId), eq(huntInvites.fromUserId, userId)))
        .run();
    });
  }
}

/**
 * Moves every invite on the dropped hunts to the kept one (a re-import merged them). A pending
 * invite the kept hunt already has (same sender and recipient) is dropped; ranges stay only while
 * they lie inside the kept hunt's dates (none left: the whole hunt).
 */
export function moveInvites(tx: SqliteTx, keepId: number, dropIds: readonly number[]): void {
  if (dropIds.length === 0) return;
  const keep = tx.select({ start: hunts.startDate, end: hunts.endDate }).from(hunts).where(eq(hunts.id, keepId)).get();
  for (const moving of tx.select().from(huntInvites).where(inArray(huntInvites.huntId, dropIds)).all()) {
    if (moving.status === 'pending') {
      const clash = tx
        .select({ id: huntInvites.id })
        .from(huntInvites)
        .where(
          and(
            eq(huntInvites.huntId, keepId),
            eq(huntInvites.fromUserId, moving.fromUserId),
            eq(huntInvites.toUserId, moving.toUserId),
            eq(huntInvites.status, 'pending'),
            ne(huntInvites.id, moving.id),
          ),
        )
        .get();
      if (clash) {
        tx.delete(huntInvites).where(eq(huntInvites.id, moving.id)).run();
        continue;
      }
    }
    tx.update(huntInvites).set({ huntId: keepId }).where(eq(huntInvites.id, moving.id)).run();
    const stored = inviteDayRows(tx, [moving.id]).get(moving.id) ?? [];
    writeInviteDays(tx, moving.id, fitDays(stored, keep?.start ?? null, keep?.end ?? null));
  }
}

type InviteRow = typeof huntInvites.$inferSelect;

/** A pending invite to the user from a sender who can still sign in (a disabled sender's are hidden, so gone). */
function pendingTo(tx: SqliteTx, userId: string, inviteId: number): InviteRow {
  const found = tx
    .select({ invite: huntInvites })
    .from(huntInvites)
    .innerJoin(sender, eq(sender.id, huntInvites.fromUserId))
    .where(
      and(
        eq(huntInvites.id, inviteId),
        eq(huntInvites.toUserId, userId),
        eq(huntInvites.status, 'pending'),
        usable(sender),
      ),
    )
    .get();
  if (!found) throw new NotFoundError('No such hunt invite');
  return found.invite;
}

function answer(tx: SqliteTx, inviteId: number, status: 'accepted' | 'declined'): void {
  tx.update(huntInvites)
    .set({ status, respondedAt: new Date().toISOString() })
    .where(eq(huntInvites.id, inviteId))
    .run();
}

/** Hunts that end today or later, or have no published dates. */
function notEnded(today: string): SQL | undefined {
  return or(isNull(hunts.endDate), gte(hunts.endDate, today));
}

function invitesWhere(db: SqliteDb, today: string, where: SQL | undefined): StoredHuntInvite[] {
  const rows = db
    .select({
      id: huntInvites.id,
      hunt: {
        id: hunts.id,
        seasonStartYear: hunts.seasonStartYear,
        publicLandId: hunts.publicLandId,
        locationName: hunts.locationName,
        animal: animals.name,
        weaponType: weaponTypes.name,
        startDate: hunts.startDate,
        endDate: hunts.endDate,
      },
      from: { id: sender.id, name: sender.name, image: sender.image },
      to: { id: recipient.id, name: recipient.name, image: recipient.image },
      note: huntInvites.note,
      status: huntInvites.status,
      createdAt: huntInvites.createdAt,
      respondedAt: huntInvites.respondedAt,
    })
    .from(huntInvites)
    .innerJoin(hunts, eq(hunts.id, huntInvites.huntId))
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .innerJoin(sender, eq(sender.id, huntInvites.fromUserId))
    .innerJoin(recipient, eq(recipient.id, huntInvites.toUserId))
    .where(and(where, notEnded(today)))
    .orderBy(desc(huntInvites.createdAt), desc(huntInvites.id))
    .limit(MAX_LISTED_INVITES)
    .all();
  const days = inviteDayRows(
    db,
    rows.map((r) => r.id),
  );
  // Ranges no longer inside the hunt are left out (none left: the whole hunt), as for marks.
  return rows.map((r) => ({ ...r, days: fitDays(days.get(r.id) ?? [], r.hunt.startDate, r.hunt.endDate) }));
}

/** How many pending invites this user has on hunts that haven't ended. */
export function countHuntInvites(db: SqliteDb, userId: string, today: string): number {
  return (
    db
      .select({ n: count() })
      .from(huntInvites)
      .innerJoin(hunts, eq(hunts.id, huntInvites.huntId))
      .innerJoin(sender, eq(sender.id, huntInvites.fromUserId))
      .where(and(eq(huntInvites.toUserId, userId), eq(huntInvites.status, 'pending'), usable(sender), notEnded(today)))
      .get()?.n ?? 0
  );
}

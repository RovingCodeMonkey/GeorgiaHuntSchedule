import { and, asc, count, desc, eq, inArray, ne, type SQL } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import {
  daysOrWhole,
  daysWithin,
  fitDays,
  huntDays,
  intersectDays,
  normalizeDays,
  sameDays,
  type DayRange,
} from '../../../domain/mark-days.js';
import {
  DEFAULT_SHOW_MARKS,
  MAX_MARKS_PER_USER,
  ShowMarksSchema,
  sortShowMarks,
  type HuntMark,
  type MarkView,
} from '../../../domain/marks.js';
import type {
  BulkMarkResult,
  BulkMarkWrite,
  HuntMarkStore,
  MarkedHunt,
  PreviousMark,
  StoredHuntMark,
} from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import {
  animals,
  huntInviteDays,
  huntInvites,
  huntMarkDays,
  huntMarks,
  hunts,
  userSettings,
  weaponTypes,
} from './schema.js';

/** A user's marks and "My marks" choice (personal data: no audit entries). */
export class SqliteHuntMarkStore implements HuntMarkStore {
  constructor(private readonly db: SqliteDb) {}

  list(userId: string): Promise<StoredHuntMark[]> {
    return settle(() => marksOf(this.db, userId));
  }

  statuses(userId: string): Promise<HuntMark[]> {
    return settle(() =>
      this.db
        .selectDistinct({ status: huntMarks.status })
        .from(huntMarks)
        .where(eq(huntMarks.userId, userId))
        .all()
        .map((m) => m.status),
    );
  }

  byHunt(userId: string): Promise<Map<number, MarkedHunt>> {
    return settle(
      () =>
        new Map(
          this.db
            .select({ huntId: huntMarks.huntId, status: huntMarks.status, publicLandId: hunts.publicLandId })
            .from(huntMarks)
            .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
            .where(eq(huntMarks.userId, userId))
            .all()
            .map(({ huntId, ...mark }) => [huntId, mark]),
        ),
    );
  }

  set(userId: string, huntId: number, status: HuntMark, days?: readonly DayRange[] | null): Promise<StoredHuntMark> {
    return settle(() =>
      this.db.transaction((tx) => {
        writeMark(tx, userId, huntId, status, days);
        const [mark] = marksOf(tx, userId, huntId);
        if (!mark) throw new NotFoundError(`No hunt ${String(huntId)}`);
        return mark;
      }),
    );
  }

  setMany(userId: string, items: readonly BulkMarkWrite[]): Promise<BulkMarkResult> {
    return settle(() =>
      this.db.transaction((tx) => {
        const previous: PreviousMark[] = [];
        const skipped: number[] = [];
        const writtenIds: number[] = [];

        for (const item of items) {
          const mode = item.mode ?? 'replace';
          const existing = marksOf(tx, userId, item.huntId)[0] ?? null;

          if (mode === 'skip' && existing !== null) {
            skipped.push(item.huntId);
            continue;
          }

          if (item.status === null) {
            if (existing === null) {
              skipped.push(item.huntId);
              continue;
            }
            previous.push({ huntId: item.huntId, status: existing.status, days: existing.days });
            tx.delete(huntMarks)
              .where(and(eq(huntMarks.userId, userId), eq(huntMarks.huntId, item.huntId)))
              .run();
            withdrawInvites(tx, userId, item.huntId);
            writtenIds.push(item.huntId);
            continue;
          }

          let nextDays: readonly DayRange[] | null | undefined = item.days;
          if (mode === 'add_days' && existing?.status === 'going' && item.status === 'going') {
            if (existing.days === null) {
              // Existing mark already covers the whole hunt.
              skipped.push(item.huntId);
              continue;
            }
            if (item.days === null || item.days === undefined) {
              nextDays = null;
            } else {
              nextDays = normalizeDays([...existing.days, ...item.days]);
              if (sameDays(nextDays, existing.days)) {
                skipped.push(item.huntId);
                continue;
              }
            }
          }

          previous.push({
            huntId: item.huntId,
            status: existing?.status ?? null,
            days: existing?.days ?? null,
          });
          writeMark(tx, userId, item.huntId, item.status, nextDays);
          writtenIds.push(item.huntId);
        }

        const updated = writtenIds.flatMap((id) => marksOf(tx, userId, id));
        return { marks: updated, previous, skipped };
      }),
    );
  }

  clear(userId: string, huntId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(huntMarks)
          .where(and(eq(huntMarks.userId, userId), eq(huntMarks.huntId, huntId)))
          .run();
        withdrawInvites(tx, userId, huntId);
      });
    });
  }

  getShowMarks(userId: string): Promise<MarkView[]> {
    return settle(() =>
      readShowMarks(
        this.db.select({ show: userSettings.showMarks }).from(userSettings).where(eq(userSettings.userId, userId)).get()
          ?.show ?? null,
      ),
    );
  }

  setShowMarks(userId: string, show: readonly MarkView[]): Promise<void> {
    const sorted = sortShowMarks(show);
    // The default is stored as null, so a later change of the default reaches users who never chose.
    const stored = sorted.join() === DEFAULT_SHOW_MARKS.join() ? null : JSON.stringify(sorted);
    return settle(() => {
      this.db
        .insert(userSettings)
        .values({ userId, showMarks: stored })
        .onConflictDoUpdate({ target: userSettings.userId, set: { showMarks: stored } })
        .run();
    });
  }
}

/** The stored choice; null, or anything unreadable, is the default. */
export function readShowMarks(stored: string | null): MarkView[] {
  if (stored === null) return [...DEFAULT_SHOW_MARKS];
  try {
    const parsed = ShowMarksSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : [...DEFAULT_SHOW_MARKS];
  } catch {
    return [...DEFAULT_SHOW_MARKS];
  }
}

/**
 * Marks a hunt inside a transaction (`set`, and accepting a hunt invite). NotFoundError for an
 * unknown hunt, ValidationError for days outside it, ConflictError at the marks cap. `days`:
 * undefined keeps the stored days, null clears them; ranges are merged, and ranges covering the
 * whole hunt are stored as the whole hunt; an Ignored mark has none. A mark that stops being Going withdraws the user's
 * pending invites to the hunt; narrowing Going days narrows them too (`fitInvites`).
 */
export function writeMark(
  tx: SqliteTx,
  userId: string,
  huntId: number,
  status: HuntMark,
  days: readonly DayRange[] | null | undefined,
): void {
  const hunt = tx.select({ start: hunts.startDate, end: hunts.endDate }).from(hunts).where(eq(hunts.id, huntId)).get();
  if (!hunt) throw new NotFoundError(`No hunt ${String(huntId)}`);
  if (days && !daysWithin(days, huntDays(hunt.start, hunt.end))) {
    throw new ValidationError('Pick days within the hunt’s own dates');
  }
  const others =
    tx
      .select({ n: count() })
      .from(huntMarks)
      .where(and(eq(huntMarks.userId, userId), ne(huntMarks.huntId, huntId)))
      .get()?.n ?? 0;
  if (others >= MAX_MARKS_PER_USER) {
    throw new ConflictError(`You can mark at most ${String(MAX_MARKS_PER_USER)} hunts; clear some first`);
  }
  const updatedAt = new Date().toISOString();
  // Ignored always covers the whole hunt: its stored days are cleared.
  const wanted = status === 'ignored' ? null : days;
  tx.insert(huntMarks)
    .values({ userId, huntId, status, updatedAt })
    .onConflictDoUpdate({ target: [huntMarks.userId, huntMarks.huntId], set: { status, updatedAt } })
    .run();
  // undefined keeps the stored days; null clears them (the whole hunt).
  if (wanted === undefined) {
    if (status !== 'going') withdrawInvites(tx, userId, huntId);
    return;
  }
  const stored = wanted && daysOrWhole(wanted, hunt.start, hunt.end);
  writeMarkDays(tx, userId, huntId, stored);
  if (status !== 'going') withdrawInvites(tx, userId, huntId);
  else if (stored) fitInvites(tx, userId, huntId, stored, hunt);
}

/** Replaces a mark's day rows (null: none, the whole hunt). */
function writeMarkDays(tx: SqliteTx, userId: string, huntId: number, days: readonly DayRange[] | null): void {
  tx.delete(huntMarkDays)
    .where(and(eq(huntMarkDays.userId, userId), eq(huntMarkDays.huntId, huntId)))
    .run();
  if (days && days.length > 0) {
    tx.insert(huntMarkDays)
      .values(days.map((d) => ({ userId, huntId, fromDate: d.from, toDate: d.to })))
      .run();
  }
}

/** Replaces an invite's day rows (null: none, the whole hunt). */
export function writeInviteDays(tx: SqliteTx, inviteId: number, days: readonly DayRange[] | null): void {
  tx.delete(huntInviteDays).where(eq(huntInviteDays.inviteId, inviteId)).run();
  if (days && days.length > 0) {
    tx.insert(huntInviteDays)
      .values(days.map((d) => ({ inviteId, fromDate: d.from, toDate: d.to })))
      .run();
  }
}

/** Invites' stored day rows, by invite id (no rows: the whole hunt). */
export function inviteDayRows(db: SqliteDb | SqliteTx, inviteIds: readonly number[]): Map<number, DayRange[]> {
  const out = new Map<number, DayRange[]>();
  if (inviteIds.length === 0) return out;
  const rows = db
    .select({ id: huntInviteDays.inviteId, from: huntInviteDays.fromDate, to: huntInviteDays.toDate })
    .from(huntInviteDays)
    .where(inArray(huntInviteDays.inviteId, [...inviteIds]))
    .orderBy(asc(huntInviteDays.fromDate))
    .all();
  for (const r of rows) out.set(r.id, [...(out.get(r.id) ?? []), { from: r.from, to: r.to }]);
  return out;
}

/** The key of one user's mark on one hunt in `markDayRows`. */
export const markKey = (userId: string, huntId: number): string => `${userId}\u0000${String(huntId)}`;

/** Marks' stored day rows matching `where` (on `hunt_mark_days` joined to `hunts`), by `markKey`. */
export function markDayRows(db: SqliteDb | SqliteTx, where: SQL | undefined): Map<string, DayRange[]> {
  const rows = db
    .select({
      userId: huntMarkDays.userId,
      huntId: huntMarkDays.huntId,
      from: huntMarkDays.fromDate,
      to: huntMarkDays.toDate,
    })
    .from(huntMarkDays)
    .innerJoin(hunts, eq(hunts.id, huntMarkDays.huntId))
    .where(where)
    .orderBy(asc(huntMarkDays.fromDate))
    .all();
  const out = new Map<string, DayRange[]>();
  for (const r of rows) {
    const key = markKey(r.userId, r.huntId);
    out.set(key, [...(out.get(key) ?? []), { from: r.from, to: r.to }]);
  }
  return out;
}

/**
 * The user narrowed their Going days: each pending invite they sent to the hunt keeps only the days
 * it shares with the new ones (an invite for the whole hunt covers the hunt's dates); one that
 * shares none is withdrawn. Widening never takes days away, so it changes nothing.
 */
function fitInvites(
  tx: SqliteTx,
  userId: string,
  huntId: number,
  own: readonly DayRange[],
  hunt: { readonly start: string | null; readonly end: string | null },
): void {
  const pending = tx
    .select({ id: huntInvites.id })
    .from(huntInvites)
    .where(and(eq(huntInvites.fromUserId, userId), eq(huntInvites.huntId, huntId), eq(huntInvites.status, 'pending')))
    .all();
  const stored = inviteDayRows(
    tx,
    pending.map((p) => p.id),
  );
  for (const invite of pending) {
    // Stored ranges that no longer fit the hunt are left out; none left reads as the whole hunt.
    const current = fitDays(stored.get(invite.id) ?? [], hunt.start, hunt.end);
    const kept = intersectDays(current ?? huntDays(hunt.start, hunt.end) ?? own, own);
    if (kept.length === 0) {
      tx.delete(huntInvites).where(eq(huntInvites.id, invite.id)).run();
    } else if (!sameDays(kept, current)) {
      writeInviteDays(tx, invite.id, kept);
    }
  }
}

/** Deletes the user's pending invites to a hunt (they are no longer going). */
function withdrawInvites(tx: SqliteTx, userId: string, huntId: number): void {
  tx.delete(huntInvites)
    .where(and(eq(huntInvites.fromUserId, userId), eq(huntInvites.huntId, huntId), eq(huntInvites.status, 'pending')))
    .run();
}

/** The user's marks (one hunt's, when given), newest first, with the hunt's place, animal, weapon and dates. */
function marksOf(db: SqliteDb | SqliteTx, userId: string, huntId?: number): StoredHuntMark[] {
  const rows = db
    .select({
      huntId: huntMarks.huntId,
      status: huntMarks.status,
      updatedAt: huntMarks.updatedAt,
      seasonStartYear: hunts.seasonStartYear,
      publicLandId: hunts.publicLandId,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
    })
    .from(huntMarks)
    .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(huntMarks.userId, userId), huntId === undefined ? undefined : eq(huntMarks.huntId, huntId)))
    .orderBy(desc(huntMarks.updatedAt), desc(huntMarks.huntId))
    .all();
  const days = markDayRows(
    db,
    and(eq(huntMarkDays.userId, userId), huntId === undefined ? undefined : eq(huntMarkDays.huntId, huntId)),
  );
  return rows.map((m) => ({
    ...m,
    days: fitDays(days.get(markKey(userId, m.huntId)) ?? [], m.startDate, m.endDate),
  }));
}

/**
 * Moves every mark on the dropped hunts to the kept one (a re-import merged them). A user who marked
 * both keeps one mark: "going" wins over "interested", which wins over "ignored" (a plan beats a
 * dismissal), then the newer one. A mark's ranges stay only while they lie inside the kept hunt's
 * dates (none left: the whole hunt).
 */
export function moveMarks(tx: SqliteTx, keepId: number, dropIds: readonly number[]): void {
  if (dropIds.length === 0) return;
  const RANK: Record<HuntMark, number> = { going: 2, interested: 1, ignored: 0 };
  const rank = (status: HuntMark): number => RANK[status];
  const keep = tx.select({ start: hunts.startDate, end: hunts.endDate }).from(hunts).where(eq(hunts.id, keepId)).get();
  for (const dropId of dropIds) {
    const moving = tx.select().from(huntMarks).where(eq(huntMarks.huntId, dropId)).all();
    const days = markDayRows(tx, eq(huntMarkDays.huntId, dropId));
    for (const mark of moving) {
      const kept = tx
        .select()
        .from(huntMarks)
        .where(and(eq(huntMarks.userId, mark.userId), eq(huntMarks.huntId, keepId)))
        .get();
      const better =
        !kept ||
        rank(mark.status) > rank(kept.status) ||
        (rank(mark.status) === rank(kept.status) && mark.updatedAt > kept.updatedAt);
      if (better) {
        tx.insert(huntMarks)
          .values({ ...mark, huntId: keepId })
          .onConflictDoUpdate({
            target: [huntMarks.userId, huntMarks.huntId],
            set: { status: mark.status, updatedAt: mark.updatedAt },
          })
          .run();
        const fitting = fitDays(days.get(markKey(mark.userId, dropId)) ?? [], keep?.start ?? null, keep?.end ?? null);
        writeMarkDays(tx, mark.userId, keepId, fitting);
      }
    }
    // The dropped hunt's own rows go with it (cascade), so nothing else to delete here.
  }
}

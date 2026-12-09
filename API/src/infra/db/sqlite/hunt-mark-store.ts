import { and, count, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import {
  datesWithin,
  DEFAULT_SHOW_MARKS,
  MAX_MARKS_PER_USER,
  ShowMarksSchema,
  sortShowMarks,
  type HuntMark,
  type MarkDates,
  type MarkView,
} from '../../../domain/marks.js';
import type { HuntMarkStore, StoredHuntMark } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { animals, huntInvites, huntMarks, hunts, userSettings, weaponTypes } from './schema.js';

/** A user's marks and "My marks" choice (personal data: no audit entries). */
export class SqliteHuntMarkStore implements HuntMarkStore {
  constructor(private readonly db: SqliteDb) {}

  list(userId: string): Promise<StoredHuntMark[]> {
    return settle(() => marksOf(this.db, userId));
  }

  set(userId: string, huntId: number, status: HuntMark, dates?: MarkDates | null): Promise<StoredHuntMark> {
    return settle(() =>
      this.db.transaction((tx) => {
        writeMark(tx, userId, huntId, status, dates);
        const [mark] = marksOf(tx, userId, huntId);
        if (!mark) throw new NotFoundError(`No hunt ${String(huntId)}`);
        return mark;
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
function readShowMarks(stored: string | null): MarkView[] {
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
 * unknown hunt, ValidationError for days outside it, ConflictError at the marks cap. `dates`:
 * undefined keeps the stored days, null clears them. A mark that stops being Going withdraws the
 * user's pending invites to the hunt; narrowing Going days narrows them too (`fitInvites`).
 */
export function writeMark(
  tx: SqliteTx,
  userId: string,
  huntId: number,
  status: HuntMark,
  dates: MarkDates | null | undefined,
): void {
  const hunt = tx.select({ start: hunts.startDate, end: hunts.endDate }).from(hunts).where(eq(hunts.id, huntId)).get();
  if (!hunt) throw new NotFoundError(`No hunt ${String(huntId)}`);
  if (dates && !datesWithin(dates, hunt.start, hunt.end)) {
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
  // undefined keeps the stored days; null clears them (the whole hunt). Ignored always covers the whole hunt.
  const days =
    status === 'ignored'
      ? { fromDate: null, toDate: null }
      : dates === undefined
        ? {}
        : { fromDate: dates?.from ?? null, toDate: dates?.to ?? null };
  tx.insert(huntMarks)
    .values({ userId, huntId, status, updatedAt, ...days })
    .onConflictDoUpdate({ target: [huntMarks.userId, huntMarks.huntId], set: { status, updatedAt, ...days } })
    .run();
  if (status !== 'going') withdrawInvites(tx, userId, huntId);
  else if (dates) fitInvites(tx, userId, huntId, dates, hunt);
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
  own: MarkDates,
  hunt: { readonly start: string | null; readonly end: string | null },
): void {
  const pending = tx
    .select({ id: huntInvites.id, fromDate: huntInvites.fromDate, toDate: huntInvites.toDate })
    .from(huntInvites)
    .where(and(eq(huntInvites.fromUserId, userId), eq(huntInvites.huntId, huntId), eq(huntInvites.status, 'pending')))
    .all();
  for (const invite of pending) {
    // Stored days that no longer fit the hunt read as the whole hunt (as `markDay` does).
    const fits =
      invite.fromDate !== null &&
      invite.toDate !== null &&
      datesWithin({ from: invite.fromDate, to: invite.toDate }, hunt.start, hunt.end);
    const start = (fits ? invite.fromDate : hunt.start) ?? own.from;
    const end = (fits ? invite.toDate : hunt.end) ?? own.to;
    const from = start > own.from ? start : own.from;
    const to = end < own.to ? end : own.to;
    if (from > to) {
      tx.delete(huntInvites).where(eq(huntInvites.id, invite.id)).run();
    } else if (from !== invite.fromDate || to !== invite.toDate) {
      tx.update(huntInvites).set({ fromDate: from, toDate: to }).where(eq(huntInvites.id, invite.id)).run();
    }
  }
}

/** Deletes the user's pending invites to a hunt (they are no longer going). */
function withdrawInvites(tx: SqliteTx, userId: string, huntId: number): void {
  tx.delete(huntInvites)
    .where(and(eq(huntInvites.fromUserId, userId), eq(huntInvites.huntId, huntId), eq(huntInvites.status, 'pending')))
    .run();
}

/**
 * One of a mark's stored days, or null when the days no longer fit inside the hunt's dates (a
 * re-import or a staff edit moved them): the mark then covers the whole hunt. Query must join `hunts`.
 */
export function markDay(column: typeof huntMarks.fromDate | typeof huntMarks.toDate): SQL<string | null> {
  return sql<
    string | null
  >`case when ${huntMarks.fromDate} >= ${hunts.startDate} and ${huntMarks.toDate} <= ${hunts.endDate} then ${column} end`;
}

/** The user's marks (one hunt's, when given), newest first, with the hunt's place, animal and weapon. */
function marksOf(db: SqliteDb | SqliteTx, userId: string, huntId?: number): StoredHuntMark[] {
  return db
    .select({
      huntId: huntMarks.huntId,
      status: huntMarks.status,
      from: markDay(huntMarks.fromDate),
      to: markDay(huntMarks.toDate),
      updatedAt: huntMarks.updatedAt,
      seasonStartYear: hunts.seasonStartYear,
      publicLandId: hunts.publicLandId,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
    })
    .from(huntMarks)
    .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(huntMarks.userId, userId), huntId === undefined ? undefined : eq(huntMarks.huntId, huntId)))
    .orderBy(desc(huntMarks.updatedAt), desc(huntMarks.huntId))
    .all();
}

/**
 * Moves every mark on the dropped hunts to the kept one (a re-import merged them). A user who marked
 * both keeps one mark: "going" wins over "interested", which wins over "ignored" (a plan beats a
 * dismissal), then the newer one. A mark's days stay only while they lie inside the kept hunt's dates
 * (else it covers the whole hunt).
 */
export function moveMarks(tx: SqliteTx, keepId: number, dropIds: readonly number[]): void {
  if (dropIds.length === 0) return;
  const RANK: Record<HuntMark, number> = { going: 2, interested: 1, ignored: 0 };
  const rank = (status: HuntMark): number => RANK[status];
  const keep = tx.select({ start: hunts.startDate, end: hunts.endDate }).from(hunts).where(eq(hunts.id, keepId)).get();
  const fits = (m: { fromDate: string | null; toDate: string | null }): boolean =>
    m.fromDate !== null &&
    m.toDate !== null &&
    datesWithin({ from: m.fromDate, to: m.toDate }, keep?.start ?? null, keep?.end ?? null);
  for (const dropId of dropIds) {
    for (const moving of tx.select().from(huntMarks).where(eq(huntMarks.huntId, dropId)).all()) {
      const kept = tx
        .select()
        .from(huntMarks)
        .where(and(eq(huntMarks.userId, moving.userId), eq(huntMarks.huntId, keepId)))
        .get();
      const better =
        !kept ||
        rank(moving.status) > rank(kept.status) ||
        (rank(moving.status) === rank(kept.status) && moving.updatedAt > kept.updatedAt);
      if (better) {
        const days = fits(moving)
          ? { fromDate: moving.fromDate, toDate: moving.toDate }
          : { fromDate: null, toDate: null };
        tx.insert(huntMarks)
          .values({ ...moving, ...days, huntId: keepId })
          .onConflictDoUpdate({
            target: [huntMarks.userId, huntMarks.huntId],
            set: { status: moving.status, updatedAt: moving.updatedAt, ...days },
          })
          .run();
      }
    }
    // The dropped hunt's own rows go with it (cascade), so nothing else to delete here.
  }
}

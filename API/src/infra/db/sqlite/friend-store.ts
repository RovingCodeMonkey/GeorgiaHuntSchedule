import { and, asc, count, eq, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import {
  DECLINE_COOLDOWN_DAYS,
  MAX_PENDING_OUTGOING,
  type FriendRelation,
  type FriendshipStatus,
} from '../../../domain/friends.js';
import type {
  AccountByEmail,
  FriendLink,
  FriendMark,
  FriendLists,
  FriendProfile,
  FriendRequestOutcome,
  FriendStore,
  FriendUser,
} from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { PLAN_MARKS, type PlanMark } from '../../../domain/marks.js';
import { fitDays } from '../../../domain/mark-days.js';
import { markDayRows, markKey } from './hunt-mark-store.js';
import {
  account,
  animals,
  friendships,
  huntInvites,
  huntMarkDays,
  huntMarks,
  hunts,
  user,
  userSettings,
  weaponTypes,
} from './schema.js';

const DAY_MS = 24 * 60 * 60 * 1000;

type Row = typeof friendships.$inferSelect;

/** Friend requests, friendships and the account's friend settings (personal data: no audit entries). */
export class SqliteFriendStore implements FriendStore {
  constructor(private readonly db: SqliteDb) {}

  findByEmail(email: string): Promise<FriendUser | null> {
    return settle(
      () =>
        this.db
          .select(USER_FIELDS)
          .from(user)
          .where(and(eq(user.email, email.toLowerCase()), usable()))
          .get() ?? null,
    );
  }

  accountByEmail(email: string): Promise<AccountByEmail | null> {
    return settle(() => {
      const found = this.db
        .select({
          ...USER_FIELDS,
          role: user.role,
          blocked: sql<number>`not (${usable()})`,
          invited: sql<number>`not exists (select 1 from ${account} where ${account.userId} = ${user.id})`,
        })
        .from(user)
        .where(eq(user.email, email.toLowerCase()))
        .get();
      return found ? { ...found, blocked: found.blocked === 1, invited: found.invited === 1 } : null;
    });
  }

  findByPhone(phone: string, limit: number): Promise<FriendUser[]> {
    return settle(() =>
      this.db
        .select(USER_FIELDS)
        .from(user)
        .innerJoin(userSettings, eq(userSettings.userId, user.id))
        .where(and(eq(userSettings.phone, phone), usable()))
        .orderBy(asc(user.name), asc(user.id))
        .limit(limit)
        .all(),
    );
  }

  findByName(query: string, limit: number): Promise<FriendUser[]> {
    const escaped = query.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`);
    return settle(() =>
      this.db
        .select(USER_FIELDS)
        .from(user)
        .innerJoin(userSettings, eq(userSettings.userId, user.id))
        .where(
          and(
            eq(userSettings.findableByName, true),
            usable(),
            or(
              sql`lower(${user.name}) like ${`${escaped}%`} escape '\\'`,
              sql`lower(${user.name}) like ${`% ${escaped}%`} escape '\\'`,
            ),
          ),
        )
        .orderBy(asc(user.name), asc(user.id))
        .limit(limit)
        .all(),
    );
  }

  relations(userId: string, otherIds: readonly string[]): Promise<Map<string, FriendRelation>> {
    return settle(() => {
      const result = new Map<string, FriendRelation>();
      if (otherIds.length === 0) return result;
      const rows = this.db
        .select()
        .from(friendships)
        .where(
          or(
            and(eq(friendships.userA, userId), inArray(friendships.userB, [...otherIds])),
            and(eq(friendships.userB, userId), inArray(friendships.userA, [...otherIds])),
          ),
        )
        .all();
      for (const row of rows) result.set(otherOf(row, userId), relationOf(row, userId));
      return result;
    });
  }

  list(userId: string): Promise<FriendLists> {
    return settle(() => {
      const friends: FriendLink[] = [];
      const incoming: FriendLink[] = [];
      const outgoing: FriendLink[] = [];
      for (const { row, other } of linksOf(this.db, userId)) {
        const relation = relationOf(row, userId);
        const link = { user: other, since: row.updatedAt };
        if (relation === 'friend') friends.push(link);
        else if (relation === 'incoming') incoming.push(link);
        else if (relation === 'outgoing') outgoing.push(link);
      }
      const byName = (a: FriendLink, b: FriendLink): number => a.user.name.localeCompare(b.user.name);
      const newest = (a: FriendLink, b: FriendLink): number => b.since.localeCompare(a.since);
      return { friends: friends.sort(byName), incoming: incoming.sort(newest), outgoing: outgoing.sort(newest) };
    });
  }

  request(fromId: string, toId: string): Promise<FriendRequestOutcome> {
    if (fromId === toId) return Promise.reject(new ValidationError('You can’t send yourself a friend request'));
    return settle(() =>
      this.db.transaction((tx): FriendRequestOutcome => {
        if (
          !tx
            .select({ id: user.id })
            .from(user)
            .where(and(eq(user.id, toId), usable()))
            .get()
        ) {
          throw new NotFoundError('No such person');
        }
        const row = pairRow(tx, fromId, toId);
        const now = new Date().toISOString();
        if (row?.status === 'accepted') return 'unchanged';
        if (row?.status === 'pending') {
          if (row.requestedBy === fromId) return 'unchanged';
          update(tx, row, { status: 'accepted', updatedAt: now });
          return 'accepted';
        }
        if (
          row?.status === 'declined' &&
          row.requestedBy === fromId &&
          Date.now() - Date.parse(row.updatedAt) < DECLINE_COOLDOWN_DAYS * DAY_MS
        ) {
          return 'suppressed';
        }
        const pendingOut =
          tx
            .select({ n: count() })
            .from(friendships)
            .where(and(eq(friendships.requestedBy, fromId), eq(friendships.status, 'pending')))
            .get()?.n ?? 0;
        if (pendingOut >= MAX_PENDING_OUTGOING) {
          throw new ConflictError(
            `You have ${String(MAX_PENDING_OUTGOING)} requests waiting for an answer; cancel some first`,
          );
        }
        const [userA, userB] = ordered(fromId, toId);
        tx.insert(friendships)
          .values({ userA, userB, requestedBy: fromId, status: 'pending', createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: [friendships.userA, friendships.userB],
            set: { requestedBy: fromId, status: 'pending', createdAt: now, updatedAt: now },
          })
          .run();
        return 'sent';
      }),
    );
  }

  accept(userId: string, fromId: string): Promise<void> {
    return this.answer(userId, fromId, 'accepted');
  }

  decline(userId: string, fromId: string): Promise<void> {
    return this.answer(userId, fromId, 'declined');
  }

  private answer(userId: string, fromId: string, status: FriendshipStatus): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const row = pairRow(tx, userId, fromId);
        if (row?.status !== 'pending' || row.requestedBy !== fromId) {
          throw new NotFoundError('No friend request from this person');
        }
        update(tx, row, { status, updatedAt: new Date().toISOString() });
      });
    });
  }

  cancel(userId: string, toId: string): Promise<void> {
    return this.deletePair(userId, toId, and(eq(friendships.status, 'pending'), eq(friendships.requestedBy, userId)));
  }

  remove(userId: string, friendId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const [userA, userB] = ordered(userId, friendId);
        tx.delete(friendships)
          .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB), eq(friendships.status, 'accepted')))
          .run();
        // Pending hunt invites between them go too; answered ones are history.
        tx.delete(huntInvites)
          .where(
            and(
              eq(huntInvites.status, 'pending'),
              or(
                and(eq(huntInvites.fromUserId, userId), eq(huntInvites.toUserId, friendId)),
                and(eq(huntInvites.fromUserId, friendId), eq(huntInvites.toUserId, userId)),
              ),
            ),
          )
          .run();
      });
    });
  }

  private deletePair(one: string, other: string, condition: SQL | undefined): Promise<void> {
    const [userA, userB] = ordered(one, other);
    return settle(() => {
      this.db
        .delete(friendships)
        .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB), condition))
        .run();
    });
  }

  areFriends(userId: string, otherId: string): Promise<boolean> {
    return settle(() => pairRow(this.db, userId, otherId)?.status === 'accepted');
  }

  friendMarks(userId: string, seasonStartYear: number): Promise<{ users: FriendUser[]; marks: FriendMark[] }> {
    return settle(() => {
      const rows = this.db
        .select({
          user: USER_FIELDS,
          huntId: huntMarks.huntId,
          status: huntMarks.status,
          start: hunts.startDate,
          end: hunts.endDate,
          publicLandId: hunts.publicLandId,
          locationType: hunts.locationType,
          locationName: hunts.locationName,
          animal: animals.name,
          weaponType: weaponTypes.name,
        })
        .from(friendships)
        .innerJoin(user, eq(user.id, otherSide(userId)))
        .leftJoin(userSettings, eq(userSettings.userId, user.id))
        .innerJoin(huntMarks, eq(huntMarks.userId, user.id))
        .innerJoin(hunts, eq(hunts.id, huntMarks.huntId))
        .innerJoin(animals, eq(animals.id, hunts.animalId))
        .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
        .where(
          and(
            or(eq(friendships.userA, userId), eq(friendships.userB, userId)),
            eq(friendships.status, 'accepted'),
            usable(),
            or(isNull(userSettings.shareMarks), eq(userSettings.shareMarks, true)),
            // Ignoring a hunt is private: friends see only plans.
            inArray(huntMarks.status, [...PLAN_MARKS]),
            eq(hunts.seasonStartYear, seasonStartYear),
          ),
        )
        .orderBy(asc(user.name), asc(huntMarks.huntId))
        .all();
      const users = new Map<string, FriendUser>();
      for (const row of rows) users.set(row.user.id, row.user);
      const days =
        users.size === 0
          ? new Map<string, never>()
          : markDayRows(
              this.db,
              and(inArray(huntMarkDays.userId, [...users.keys()]), eq(hunts.seasonStartYear, seasonStartYear)),
            );
      return {
        users: [...users.values()],
        marks: rows.map((r) => ({
          huntId: r.huntId,
          userId: r.user.id,
          // The query keeps plan marks only.
          status: r.status as PlanMark,
          days: fitDays(days.get(markKey(r.user.id, r.huntId)) ?? [], r.start, r.end),
          publicLandId: r.publicLandId,
          locationType: r.locationType,
          locationName: r.locationName,
          animal: r.animal,
          weaponType: r.weaponType,
          startDate: r.start,
          endDate: r.end,
        })),
      };
    });
  }

  noticeEmail(userId: string): Promise<string | null> {
    return settle(() => {
      const found = this.db
        .select({ email: user.email })
        .from(user)
        .where(and(eq(user.id, userId), usable()))
        .get();
      return found && profileOf(this.db, userId).emailNotices ? found.email : null;
    });
  }

  getProfile(userId: string): Promise<FriendProfile> {
    return settle(() => profileOf(this.db, userId));
  }

  setProfile(
    userId: string,
    changes: { readonly [K in keyof FriendProfile]?: FriendProfile[K] | undefined },
  ): Promise<FriendProfile> {
    return settle(() => {
      // Drizzle leaves out what is undefined.
      const values = {
        phone: changes.phone,
        findableByName: changes.findableByName,
        shareMarks: changes.shareMarks,
        emailNotices: changes.emailNotices,
        allowNearbyAsks: changes.allowNearbyAsks,
        receiveNearbyAsks: changes.receiveNearbyAsks,
      };
      if (Object.values(values).some((v) => v !== undefined)) {
        this.db
          .insert(userSettings)
          .values({ userId, ...values })
          .onConflictDoUpdate({ target: userSettings.userId, set: values })
          .run();
      }
      return profileOf(this.db, userId);
    });
  }
}

const USER_FIELDS = { id: user.id, name: user.name, image: user.image };

/** Not disabled and not waiting for approval (an expired ban counts as lifted); `u` may be an alias of `user`. */
export function usable(u: { readonly banned: SQLiteColumn; readonly banExpires: SQLiteColumn } = user): SQL {
  return or(isNull(u.banned), eq(u.banned, false), lte(u.banExpires, new Date())) ?? sql`1`;
}

/** True when the two are accepted friends (inside a transaction). */
export function friendsNow(db: SqliteDb | SqliteTx, one: string, other: string): boolean {
  return pairRow(db, one, other)?.status === 'accepted';
}

function ordered(one: string, other: string): [string, string] {
  return one < other ? [one, other] : [other, one];
}

function pairRow(db: SqliteDb | SqliteTx, one: string, other: string): Row | undefined {
  const [userA, userB] = ordered(one, other);
  return db
    .select()
    .from(friendships)
    .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)))
    .get();
}

function update(tx: SqliteTx, row: Row, set: Partial<Row>): void {
  tx.update(friendships)
    .set(set)
    .where(and(eq(friendships.userA, row.userA), eq(friendships.userB, row.userB)))
    .run();
}

function otherOf(row: Row, userId: string): string {
  return row.userA === userId ? row.userB : row.userA;
}

function relationOf(row: Row, userId: string): FriendRelation {
  if (row.status === 'accepted') return 'friend';
  // A declined request looks pending to its sender and is gone for the one who declined.
  if (row.requestedBy === userId) return 'outgoing';
  return row.status === 'pending' ? 'incoming' : 'none';
}

/** The other person's id in a pair row of the user. */
function otherSide(userId: string): SQL {
  return sql`case when ${friendships.userA} = ${userId} then ${friendships.userB} else ${friendships.userA} end`;
}

/** Every pair row of the user whose other person is still usable. */
function linksOf(db: SqliteDb, userId: string): { row: Row; other: FriendUser }[] {
  const other = otherSide(userId);
  return db
    .select({ row: friendships, other: USER_FIELDS })
    .from(friendships)
    .innerJoin(user, eq(user.id, other))
    .where(
      and(
        or(eq(friendships.userA, userId), eq(friendships.userB, userId)),
        // A declined request still shows as waiting to the one who sent it.
        or(ne(friendships.status, 'declined'), eq(friendships.requestedBy, userId)),
        usable(),
      ),
    )
    .all();
}

/** How many requests others sent this user wait for an answer. */
export function countFriendRequests(db: SqliteDb, userId: string): number {
  return linksOf(db, userId).filter(({ row }) => relationOf(row, userId) === 'incoming').length;
}

function profileOf(db: SqliteDb, userId: string): FriendProfile {
  const row = db.select().from(userSettings).where(eq(userSettings.userId, userId)).get();
  return {
    phone: row?.phone ?? null,
    findableByName: row?.findableByName ?? false,
    shareMarks: row?.shareMarks ?? true,
    emailNotices: row?.emailNotices ?? true,
    allowNearbyAsks: row?.allowNearbyAsks ?? false,
    receiveNearbyAsks: row?.receiveNearbyAsks ?? false,
  };
}

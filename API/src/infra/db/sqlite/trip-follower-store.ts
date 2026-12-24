import { and, eq } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import { newNonce } from '../../../domain/link-keys.js';
import type {
  FollowerView,
  FollowingSummary,
  HeardInput,
  NewFollower,
  TripFollowerStore,
} from '../../../domain/stores.js';
import { DUE_STEP } from '../../../domain/trip-due.js';
import { isBack, MAX_FOLLOWERS } from '../../../domain/trip-events.js';
import { followersOver, maySeeNow, opensAnew } from '../../../domain/trip-followers.js';
import {
  dueIn,
  goingMember,
  memberDates,
  statusIn,
  type TripFollowerState,
  type TripState,
} from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { friendsNow, usable } from './friend-store.js';
import { settle, type SqliteTx } from './lookups.js';
import { tripFollowers, user } from './schema.js';
import { heardTx, undoTx } from './trip-check-ins.js';
import { loadItemCounties } from './trip-due-state.js';
import { enqueueFollowing } from './trip-due.js';
import { loadTripEvents, type TripDb } from './trip-log.js';
import { bumpTripRev, goingOrForbidden, loadTripState, onTrip } from './trip-state.js';

function missing(): never {
  throw new NotFoundError('No such follower');
}

/** A follower with their trip; null when either is gone. */
function followerIn(db: TripDb, followerId: number): { trip: TripState; follower: TripFollowerState } | null {
  const row = db
    .select({ tripId: tripFollowers.tripId })
    .from(tripFollowers)
    .where(eq(tripFollowers.id, followerId))
    .get();
  const trip = row && loadTripState(db, row.tripId);
  const follower = trip?.followers.find((f) => f.id === followerId);
  return trip && follower ? { trip, follower } : null;
}

const viewOf = (db: TripDb, trip: TripState, follower: TripFollowerState): FollowerView => ({
  follower,
  trip,
  more: { events: loadTripEvents(db, trip.id), counties: loadItemCounties(db, trip.items) },
});

/** Followers of a trip's members (personal data: no audit entries). The rules are `domain/trip-followers.ts`'s. */
export class SqliteTripFollowerStore implements TripFollowerStore {
  constructor(private readonly db: SqliteDb) {}

  add(tripId: number, userId: string, input: NewFollower): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const now = new Date();
        const state = onTrip(tx, tripId, userId);
        goingOrForbidden(state, userId);
        if (followersOver(state, now)) throw new ConflictError('This trip is over');
        const theirs = state.followers.filter((f) => f.userId === userId);
        if (theirs.filter((f) => f.works).length >= MAX_FOLLOWERS) {
          throw new ConflictError(`At most ${String(MAX_FOLLOWERS)} people can follow you on a trip`);
        }
        if ('friendId' in input) checkFriend(tx, state, userId, input.friendId);
        else if (input.email !== null && theirs.some((f) => f.email === input.email)) {
          throw new ConflictError('Someone with this email address follows you already');
        }
        const id = tx
          .insert(tripFollowers)
          .values({
            tripId,
            userId,
            ...('friendId' in input ? { friendId: input.friendId } : { label: input.label, email: input.email }),
            nonce: newNonce(),
            createdAt: now.toISOString(),
          })
          .returning({ id: tripFollowers.id })
          .get().id;
        if ('friendId' in input || input.email !== null) enqueueFollowing(tx, tripId, userId, id, now);
        bumpTripRev(tx, tripId, state.rev + 1);
        return id;
      }),
    );
  }

  remove(tripId: number, userId: string, followerId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const follower = state.followers.find((f) => f.id === followerId && f.userId === userId) ?? missing();
        drop(tx, state, follower);
      });
    });
  }

  leave(tripId: number, friendId: string, followerId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const found = followerIn(tx, followerId);
        if (found?.trip.id !== tripId || found.follower.friend?.id !== friendId) missing();
        drop(tx, found.trip, found.follower);
      });
    });
  }

  linked(followerId: number): Promise<FollowerView | null> {
    return settle(() => {
      const found = followerIn(this.db, followerId);
      return found && viewOf(this.db, found.trip, found.follower);
    });
  }

  asFriend(tripId: number, friendId: string): Promise<readonly FollowerView[]> {
    return settle(() => {
      const row = this.db
        .select({ id: tripFollowers.id })
        .from(tripFollowers)
        .where(and(eq(tripFollowers.tripId, tripId), eq(tripFollowers.friendId, friendId)))
        .limit(1)
        .get();
      const trip = row && loadTripState(this.db, tripId);
      if (!trip) return [];
      return trip.followers.filter((f) => f.friend?.id === friendId).map((f) => viewOf(this.db, trip, f));
    });
  }

  following(friendId: string, now: Date): Promise<FollowingSummary[]> {
    return settle(() => {
      const ids = this.db
        .selectDistinct({ id: tripFollowers.tripId })
        .from(tripFollowers)
        .where(eq(tripFollowers.friendId, friendId))
        .all()
        .map((r) => r.id);
      return ids
        .flatMap((id) => {
          const trip = loadTripState(this.db, id);
          // Someone on the trip, or asked along, finds it among their own.
          const here = trip?.members.find((m) => m.user.id === friendId)?.status;
          if (!trip || here === 'going' || here === 'invited') return [];
          return trip.followers.flatMap((f) => {
            const person = goingMember(trip, f.userId);
            if (f.friend?.id !== friendId || !person || !maySeeNow(trip, f, now)) return [];
            return [
              {
                tripId: id,
                person: person.user,
                ...memberDates(trip, person),
                home: isBack(statusIn(trip, f.userId)?.state ?? null),
                overdue: (dueIn(trip, f.userId)?.step ?? DUE_STEP.waiting) >= DUE_STEP.overdue,
              },
            ];
          });
        })
        .sort((a, b) => a.from.localeCompare(b.from) || a.tripId - b.tripId);
    });
  }

  opened(followerId: number, now: Date): Promise<void> {
    return settle(() => {
      const row = this.db
        .select({ at: tripFollowers.lastOpenedAt })
        .from(tripFollowers)
        .where(eq(tripFollowers.id, followerId))
        .get();
      if (!row || !opensAnew(row.at, now)) return;
      this.change(followerId, { lastOpenedAt: now.toISOString() }, row.at === null);
    });
  }

  stopEmails(followerId: number, now: Date): Promise<void> {
    return settle(() => {
      this.change(followerId, { emailsStoppedAt: now.toISOString() }, true);
    });
  }

  heard(followerId: number, input: HeardInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const { trip, follower } = followerIn(tx, followerId) ?? missing();
        return heardTx(tx, trip, { followerId }, follower.userId, input);
      }),
    );
  }

  undoHeard(followerId: number, eventId: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const { trip } = followerIn(tx, followerId) ?? missing();
        undoTx(tx, trip, eventId, { followerId });
      });
    });
  }

  /** `seen`: the person they follow sees it on their page, so an open one looks again. */
  private change(followerId: number, set: Partial<typeof tripFollowers.$inferInsert>, seen: boolean): void {
    this.db.transaction((tx) => {
      tx.update(tripFollowers).set(set).where(eq(tripFollowers.id, followerId)).run();
      const trip = seen ? followerIn(tx, followerId)?.trip : undefined;
      if (trip) bumpTripRev(tx, trip.id, trip.rev + 1);
    });
  }
}

/** Their name, address and notices go with the row; what they said stays, as "someone following from home". */
function drop(tx: SqliteTx, trip: TripState, follower: TripFollowerState): void {
  tx.delete(tripFollowers).where(eq(tripFollowers.id, follower.id)).run();
  bumpTripRev(tx, trip.id, trip.rev + 1);
}

function checkFriend(tx: SqliteTx, state: TripState, userId: string, friendId: string): void {
  const friend = tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, friendId), usable()))
    .get();
  if (!friend || !friendsNow(tx, userId, friendId)) throw new ValidationError('You can only ask your friends');
  if (goingMember(state, friendId)) throw new ConflictError('They are on this trip, so they see it already');
  if (state.followers.some((f) => f.userId === userId && f.friend?.id === friendId)) {
    throw new ConflictError('They follow you already');
  }
}

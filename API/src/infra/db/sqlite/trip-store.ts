import { and, asc, count, desc, eq, exists, gte, inArray, isNotNull, lte, ne, or, sql } from 'drizzle-orm';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  StaleChangeError,
  ValidationError,
} from '../../../domain/errors.js';
import { daysWithin, huntDays, intersectDays, normalizeDays, type DayRange } from '../../../domain/mark-days.js';
import type {
  NewTrip,
  TripItemChange,
  TripItemInput,
  TripLists,
  TripMeChange,
  TripStore,
  TripSummary,
} from '../../../domain/stores.js';
import {
  canAddItem,
  canChangeItem,
  canEditTrip,
  canInvite,
  dayCount,
  daysOnHunt,
  goingMember,
  handOver,
  isMaker,
  isStayKind,
  joiningDays,
  MAX_LISTED_PAST_TRIPS,
  MAX_OPEN_TRIPS,
  MAX_TRIP_DAYS,
  MAX_TRIP_ITEMS,
  MAX_TRIP_PEOPLE,
  memberDates,
  othersDaysOnHunt,
  ownDatesFit,
  tripMarkKey,
  type TripAudience,
  type TripHuntState,
  type TripItemKind,
  type TripItemState,
  type TripMemberState,
  type TripState,
} from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { friendsNow, usable } from './friend-store.js';
import { markDayRows, markKey, writeMark } from './hunt-mark-store.js';
import { settle, type SqliteTx } from './lookups.js';
import {
  animals,
  huntInvites,
  huntMarkDays,
  huntMarks,
  hunts,
  publicLands,
  tripItemDays,
  tripItemPeople,
  tripItems,
  tripMembers,
  trips,
  user,
  weaponTypes,
} from './schema.js';

type Db = SqliteDb | SqliteTx;

const now = (): string => new Date().toISOString();

/** Trips, their people and plans (personal data: no audit entries). The rules are `domain/trips.ts`'s. */
export class SqliteTripStore implements TripStore {
  constructor(private readonly db: SqliteDb) {}

  list(userId: string, today: string): Promise<TripLists> {
    return settle(() => {
      const rows = this.db
        .select({
          id: trips.id,
          name: trips.name,
          from: trips.fromDate,
          to: trips.toDate,
          role: tripMembers.role,
          status: tripMembers.status,
          invitedBy: tripMembers.invitedBy,
        })
        .from(tripMembers)
        .innerJoin(trips, eq(trips.id, tripMembers.tripId))
        .where(and(eq(tripMembers.userId, userId), inArray(tripMembers.status, ['invited', 'going'])))
        .orderBy(asc(trips.fromDate), asc(trips.id))
        .all();
      const ids = rows.map((r) => r.id);
      const people = new Map<number, { id: string; name: string; image: string | null }[]>();
      const inviters = new Map<string, { id: string; name: string; image: string | null }>();
      const waiting = new Map<number, { id: string; name: string; image: string | null }[]>();
      const areas = new Map<number, Set<string>>();
      const huntIds = new Map<number, number[]>();
      if (ids.length > 0) {
        for (const p of this.db
          .select({
            tripId: tripMembers.tripId,
            status: tripMembers.status,
            id: user.id,
            name: user.name,
            image: user.image,
          })
          .from(tripMembers)
          .innerJoin(user, eq(user.id, tripMembers.userId))
          .where(and(inArray(tripMembers.tripId, ids), inArray(tripMembers.status, ['going', 'invited'])))
          .orderBy(asc(tripMembers.joinedAt), asc(tripMembers.invitedAt))
          .all()) {
          const list = p.status === 'going' ? people : waiting;
          list.set(p.tripId, [...(list.get(p.tripId) ?? []), { id: p.id, name: p.name, image: p.image }]);
        }
        // Hunts for everyone, and this user's own: never the ones only others are on.
        for (const h of this.db
          .select({ tripId: tripItems.tripId, huntId: tripItems.huntId })
          .from(tripItems)
          .where(
            and(
              inArray(tripItems.tripId, ids),
              isNotNull(tripItems.huntId),
              or(
                eq(tripItems.audience, 'everyone'),
                eq(tripItems.addedBy, userId),
                exists(
                  this.db
                    .select({ one: sql`1` })
                    .from(tripItemPeople)
                    .where(
                      and(
                        eq(tripItemPeople.itemId, tripItems.id),
                        eq(tripItemPeople.userId, userId),
                        eq(tripItemPeople.on, true),
                      ),
                    ),
                ),
              ),
            ),
          )
          .orderBy(asc(tripItems.id))
          .all()) {
          if (h.huntId !== null) huntIds.set(h.tripId, [...(huntIds.get(h.tripId) ?? []), h.huntId]);
        }
        const inviterIds = [...new Set(rows.flatMap((r) => (r.invitedBy ? [r.invitedBy] : [])))];
        if (inviterIds.length > 0) {
          for (const u of this.db
            .select({ id: user.id, name: user.name, image: user.image })
            .from(user)
            .where(inArray(user.id, inviterIds))
            .all()) {
            inviters.set(u.id, u);
          }
        }
        // Only the plans for everyone name an area here: the list never says where someone goes alone.
        for (const a of this.db
          .select({
            tripId: tripItems.tripId,
            pinLand: publicLands.name,
            huntLand: sql<string | null>`(SELECT pl.name FROM public_lands pl WHERE pl.id = ${hunts.publicLandId})`,
            huntPlace: hunts.locationName,
          })
          .from(tripItems)
          .leftJoin(publicLands, eq(publicLands.id, tripItems.publicLandId))
          .leftJoin(hunts, eq(hunts.id, tripItems.huntId))
          .where(and(inArray(tripItems.tripId, ids), eq(tripItems.audience, 'everyone')))
          .orderBy(asc(tripItems.id))
          .all()) {
          const area = a.huntLand ?? a.huntPlace ?? a.pinLand;
          if (area) areas.set(a.tripId, (areas.get(a.tripId) ?? new Set()).add(area));
        }
      }
      const summary = (r: (typeof rows)[number]): TripSummary => ({
        id: r.id,
        name: r.name,
        from: r.from,
        to: r.to,
        role: r.role,
        status: r.status === 'invited' ? 'invited' : 'going',
        invitedBy: r.status === 'invited' && r.invitedBy ? (inviters.get(r.invitedBy) ?? null) : null,
        areas: [...(areas.get(r.id) ?? [])],
        people: people.get(r.id) ?? [],
        waiting: waiting.get(r.id) ?? [],
        huntIds: huntIds.get(r.id) ?? [],
      });
      const going = rows.filter((r) => r.status === 'going');
      return {
        now: going.filter((r) => r.from <= today && r.to >= today).map(summary),
        invites: rows.filter((r) => r.status === 'invited' && r.to >= today).map(summary),
        coming: going.filter((r) => r.from > today).map(summary),
        past: going
          .filter((r) => r.to < today)
          .reverse()
          .slice(0, MAX_LISTED_PAST_TRIPS)
          .map(summary),
      };
    });
  }

  create(userId: string, trip: NewTrip, today: string): Promise<{ id: number; invited: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (trip.from > trip.to || dayCount(trip.from, trip.to) > MAX_TRIP_DAYS) {
          throw new ValidationError(`A trip can be at most ${String(MAX_TRIP_DAYS)} days`);
        }
        const open =
          tx
            .select({ n: count() })
            .from(trips)
            .where(and(eq(trips.ownerId, userId), gte(trips.toDate, today)))
            .get()?.n ?? 0;
        if (open >= MAX_OPEN_TRIPS) {
          throw new ConflictError(`You can have at most ${String(MAX_OPEN_TRIPS)} trips that haven't ended`);
        }
        const at = now();
        const id = tx
          .insert(trips)
          .values({ ownerId: userId, name: trip.name, fromDate: trip.from, toDate: trip.to, createdAt: at })
          .returning({ id: trips.id })
          .get().id;
        tx.insert(tripMembers)
          .values({ tripId: id, userId, role: 'maker', status: 'going', invitedAt: at, joinedAt: at })
          .run();
        const dates = { from: trip.from, to: trip.to };
        for (const h of trip.hunts) {
          const hunt = huntRow(tx, h.huntId);
          if (h.days && !daysWithin(h.days, intersectDays(huntDays(hunt.startDate, hunt.endDate) ?? [], [dates]))) {
            throw new ValidationError('Pick days within the hunt and the trip');
          }
          insertHuntItem(tx, id, userId, h.huntId, 'everyone', [], 'trip', '', 1);
          markGoing(tx, userId, hunt, dates, h.days ?? null);
        }
        const invited = inviteTx(tx, loadState(tx, id) ?? missing(), userId, trip.invite, trip.note);
        return { id, invited };
      }),
    );
  }

  get(tripId: number, userId: string): Promise<TripState | null> {
    return settle(() => {
      const state = loadState(this.db, tripId);
      const me = state?.members.find((m) => m.user.id === userId);
      return state && me && (me.status === 'going' || me.status === 'invited') ? state : null;
    });
  }

  changes(tripId: number, userId: string, after: number): Promise<{ rev: number; planChanged: boolean } | null> {
    return settle(() => {
      const row = this.db
        .select({ rev: trips.rev, planRev: trips.planRev, infoRev: trips.infoRev })
        .from(trips)
        .innerJoin(tripMembers, and(eq(tripMembers.tripId, trips.id), eq(tripMembers.userId, userId)))
        .where(and(eq(trips.id, tripId), inArray(tripMembers.status, ['invited', 'going'])))
        .get();
      return row ? { rev: row.rev, planChanged: Math.max(row.planRev, row.infoRev) > after } : null;
    });
  }

  update(
    tripId: number,
    userId: string,
    change: { rev: number; name?: string; from?: string; to?: string },
  ): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!canEditTrip(goingMember(state, userId))) throw new ForbiddenError('Only editors change the trip');
        if (state.infoRev > change.rev) throw new StaleChangeError('Someone changed the trip a moment ago');
        const from = change.from ?? state.from;
        const to = change.to ?? state.to;
        if (from > to) throw new ValidationError('"from" must not be after "to"');
        if (dayCount(from, to) > MAX_TRIP_DAYS) {
          throw new ValidationError(`A trip can be at most ${String(MAX_TRIP_DAYS)} days`);
        }
        const rev = state.rev + 1;
        tx.update(trips)
          .set({ name: change.name ?? state.name, fromDate: from, toDate: to, rev, infoRev: rev })
          .where(eq(trips.id, tripId))
          .run();
      });
    });
  }

  remove(tripId: number, userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId)))
          throw new ForbiddenError('Only the person who made it deletes a trip');
        tx.delete(trips).where(eq(trips.id, tripId)).run();
      });
    });
  }

  addItem(tripId: number, userId: string, item: TripItemInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        if (!canAddItem(me, item.audience)) throw new ForbiddenError('Only editors add plans for everyone');
        if (state.items.length >= MAX_TRIP_ITEMS) {
          throw new ConflictError(`A trip can have at most ${String(MAX_TRIP_ITEMS)} plans`);
        }
        const people = audiencePeople(state, userId, item.audience, item.people);
        const seenBy = item.audience === 'everyone' ? 'trip' : item.seenBy;
        const rev = state.rev + 1;
        let id: number;
        if (item.kind === 'hunt') {
          const hunt = huntRow(tx, item.huntId);
          const there = state.items.find((i) => i.hunt?.id === item.huntId);
          if (there) {
            joinHuntItem(tx, there, userId, item.audience, people, item.note, rev);
            id = there.id;
          } else {
            id = insertHuntItem(tx, tripId, userId, item.huntId, item.audience, people, seenBy, item.note, rev);
          }
          // The person adding it is in: marked Going for its days inside their own dates. Others answer.
          markGoing(tx, userId, hunt, memberDates(state, me), null);
        } else {
          checkPinDays(state, people, item.days);
          id = tx
            .insert(tripItems)
            .values({
              tripId,
              addedBy: userId,
              audience: item.audience,
              kind: item.kind,
              lat: item.spot.lat,
              lon: item.spot.lon,
              radiusM: item.spot.radiusM,
              name: item.name,
              note: item.note,
              publicLandId: item.spot.publicLandId,
              county: item.spot.county,
              seenBy,
              rev,
              createdAt: now(),
            })
            .returning({ id: tripItems.id })
            .get().id;
          writePeople(tx, id, people, true);
          writeItemDays(tx, id, item.days);
        }
        bump(tx, tripId, rev);
        return id;
      }),
    );
  }

  updateItem(tripId: number, itemId: number, userId: string, change: TripItemChange): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        const item = itemOf(state, itemId);
        if (!canChangeItem(me, item)) throw new ForbiddenError('Only its owner changes this plan');
        if (item.rev > change.rev) throw new StaleChangeError('Someone changed this plan a moment ago');
        const audience = change.audience ?? item.audience;
        if (audience !== item.audience && !canAddItem(me, audience)) {
          throw new ForbiddenError('Only editors make plans for everyone');
        }
        const isHunt = item.kind === 'hunt';
        if (isHunt && (change.kind !== undefined || change.spot !== undefined || change.days !== undefined)) {
          throw new ValidationError('A hunt keeps its own place and days');
        }
        const rev = state.rev + 1;
        const spot = change.spot;
        tx.update(tripItems)
          .set({
            audience,
            seenBy: audience === 'everyone' ? 'trip' : (change.seenBy ?? item.seenBy),
            note: change.note ?? item.note,
            ...(isHunt
              ? {}
              : {
                  kind: change.kind ?? item.kind,
                  name: change.name ?? item.name,
                  ...(spot
                    ? {
                        lat: spot.lat,
                        lon: spot.lon,
                        radiusM: spot.radiusM,
                        publicLandId: spot.publicLandId,
                        county: spot.county,
                      }
                    : {}),
                }),
            rev,
          })
          .where(eq(tripItems.id, itemId))
          .run();
        if (change.audience !== undefined || change.people !== undefined) {
          const people = audiencePeople(
            state,
            item.addedBy,
            audience,
            change.people ?? item.people.filter((p) => p.on).map((p) => p.userId),
          );
          tx.delete(tripItemPeople).where(eq(tripItemPeople.itemId, itemId)).run();
          writePeople(tx, itemId, people, true);
        }
        if (change.days !== undefined) {
          checkPinDays(state, peopleIds(state, itemId), change.days);
          writeItemDays(tx, itemId, change.days);
        }
        bump(tx, tripId, rev);
      });
    });
  }

  removeItem(tripId: number, itemId: number, userId: string, rev: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const item = itemOf(state, itemId);
        if (!canChangeItem(goingOrForbidden(state, userId), item)) {
          throw new ForbiddenError('Only its owner removes this plan');
        }
        if (item.rev > rev) throw new StaleChangeError('Someone changed this plan a moment ago');
        tx.delete(tripItems).where(eq(tripItems.id, itemId)).run();
        bump(tx, tripId, state.rev + 1);
      });
    });
  }

  setItemMe(tripId: number, itemId: number, userId: string, on: boolean): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        const item = itemOf(state, itemId);
        const rev = state.rev + 1;
        if (item.audience === 'everyone') {
          writePeople(tx, itemId, [userId], on);
          // They say so themselves: with none of the others' days in their dates, they get the hunt's own days there.
          const dates = memberDates(state, me);
          if (
            on &&
            item.hunt &&
            !markIn(tx, state, item, userId, dates) &&
            !markGoing(tx, userId, item.hunt, dates, null)
          ) {
            throw new ValidationError('This hunt is outside your dates');
          }
        } else {
          const named = item.people.some((p) => p.on && p.userId === userId);
          if (on) {
            if (!named) throw new ForbiddenError('Only its people are on this plan');
          } else if (named) {
            tx.delete(tripItemPeople)
              .where(and(eq(tripItemPeople.itemId, itemId), eq(tripItemPeople.userId, userId)))
              .run();
            const left = item.people.filter((p) => p.on && p.userId !== userId);
            const next = left.find((p) => goingMember(state, p.userId));
            if (!next) tx.delete(tripItems).where(eq(tripItems.id, itemId)).run();
            else if (item.addedBy === userId) {
              tx.update(tripItems).set({ addedBy: next.userId }).where(eq(tripItems.id, itemId)).run();
            }
          }
        }
        tx.update(tripItems).set({ rev }).where(eq(tripItems.id, itemId)).run();
        bump(tx, tripId, rev);
      });
    });
  }

  setMe(tripId: number, userId: string, change: TripMeChange): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = state.members.find((m) => m.user.id === userId) ?? missing();
        if (change.status === 'declined' || (change.status === 'left' && me.status === 'invited')) {
          if (me.status !== 'invited') throw new ConflictError('Leave the trip instead');
          tx.update(tripMembers)
            .set({ status: 'declined' })
            .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
            .run();
          bump(tx, tripId, state.rev + 1);
          return;
        }
        if (change.status === 'left') {
          leaveTx(tx, state, userId);
          return;
        }
        joinTx(tx, state, me, change);
      });
    });
  }

  invite(tripId: number, userId: string, toIds: readonly string[], note = ''): Promise<{ invited: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!canInvite(goingMember(state, userId))) throw new ForbiddenError('Only editors invite people');
        return { invited: inviteTx(tx, state, userId, toIds, note) };
      }),
    );
  }

  setPerson(tripId: number, userId: string, otherId: string, canEdit: boolean): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId))) throw new ForbiddenError('Only the person who made it decides this');
        const other = goingMember(state, otherId);
        if (!other) throw new NotFoundError('They are not on this trip');
        if (other.role === 'maker') throw new ValidationError('The maker always edits the trip');
        tx.update(tripMembers)
          .set({ role: canEdit ? 'editor' : 'member' })
          .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, otherId)))
          .run();
        bump(tx, tripId, state.rev + 1);
      });
    });
  }

  removePerson(tripId: number, userId: string, otherId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId)))
          throw new ForbiddenError('Only the person who made it removes people');
        if (otherId === userId) throw new ValidationError('Leave the trip instead');
        const other = state.members.find((m) => m.user.id === otherId);
        if (!other || (other.status !== 'going' && other.status !== 'invited')) {
          throw new NotFoundError('They are not on this trip');
        }
        if (other.status === 'invited') {
          tx.delete(tripMembers)
            .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, otherId)))
            .run();
          bump(tx, tripId, state.rev + 1);
          return;
        }
        leaveTx(tx, state, otherId);
      });
    });
  }

  leaveAll(userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const ids = tx
          .select({ id: tripMembers.tripId })
          .from(tripMembers)
          .where(and(eq(tripMembers.userId, userId), inArray(tripMembers.status, ['invited', 'going'])))
          .all()
          .map((r) => r.id);
        for (const id of ids) {
          const state = loadState(tx, id);
          if (!state) continue;
          if (goingMember(state, userId)) leaveTx(tx, state, userId);
          else {
            tx.delete(tripMembers)
              .where(and(eq(tripMembers.tripId, id), eq(tripMembers.userId, userId)))
              .run();
          }
        }
      });
    });
  }
}

/** How many trip invites wait for this user, on trips that haven't ended. */
export function countTripInvites(db: SqliteDb, userId: string, today: string): number {
  return (
    db
      .select({ n: count() })
      .from(tripMembers)
      .innerJoin(trips, eq(trips.id, tripMembers.tripId))
      .where(and(eq(tripMembers.userId, userId), eq(tripMembers.status, 'invited'), gte(trips.toDate, today)))
      .get()?.n ?? 0
  );
}

/** A trip the user is going on that is on today. */
export function tripOn(db: SqliteDb, userId: string, today: string): { id: number; name: string } | null {
  return (
    db
      .select({ id: trips.id, name: trips.name })
      .from(tripMembers)
      .innerJoin(trips, eq(trips.id, tripMembers.tripId))
      .where(
        and(
          eq(tripMembers.userId, userId),
          eq(tripMembers.status, 'going'),
          lte(trips.fromDate, today),
          gte(trips.toDate, today),
        ),
      )
      .orderBy(desc(trips.fromDate), asc(trips.id))
      .get() ?? null
  );
}

/**
 * Moves every trip plan on the dropped hunts to the kept one (a re-import merged them). A trip that already
 * has the kept hunt keeps that plan, and the people of the other join it.
 */
export function moveTripItems(tx: SqliteTx, keepId: number, dropIds: readonly number[]): void {
  if (dropIds.length === 0) return;
  const moving = tx
    .select()
    .from(tripItems)
    .where(inArray(tripItems.huntId, [...dropIds]))
    .all();
  for (const item of moving) {
    const kept = tx
      .select({ id: tripItems.id })
      .from(tripItems)
      .where(and(eq(tripItems.tripId, item.tripId), eq(tripItems.huntId, keepId), ne(tripItems.id, item.id)))
      .get();
    if (kept) {
      const have = new Set(
        tx
          .select({ userId: tripItemPeople.userId })
          .from(tripItemPeople)
          .where(eq(tripItemPeople.itemId, kept.id))
          .all()
          .map((r) => r.userId),
      );
      for (const p of tx.select().from(tripItemPeople).where(eq(tripItemPeople.itemId, item.id)).all()) {
        if (!have.has(p.userId))
          tx.insert(tripItemPeople)
            .values({ ...p, itemId: kept.id })
            .run();
      }
      tx.delete(tripItems).where(eq(tripItems.id, item.id)).run();
    } else {
      tx.update(tripItems).set({ huntId: keepId }).where(eq(tripItems.id, item.id)).run();
    }
    // Open pages see the change on their next look.
    tx.update(trips)
      .set({ rev: sql`${trips.rev} + 1`, planRev: sql`${trips.rev} + 1` })
      .where(eq(trips.id, item.tripId))
      .run();
  }
}

// ---------------------------------------------------------------------------

function missing(): never {
  throw new NotFoundError('No such trip');
}

/** The trip, when this user is going or invited: anyone else gets a 404, as for a trip that doesn't exist. */
function onTrip(tx: SqliteTx, tripId: number, userId: string): TripState {
  const state = loadState(tx, tripId);
  const me = state?.members.find((m) => m.user.id === userId);
  if (!state || !me || (me.status !== 'going' && me.status !== 'invited')) missing();
  return state;
}

function goingOrForbidden(state: TripState, userId: string): TripMemberState {
  const me = goingMember(state, userId);
  if (!me) throw new ForbiddenError('Join the trip first');
  return me;
}

function itemOf(state: TripState, itemId: number): TripItemState {
  const item = state.items.find((i) => i.id === itemId);
  if (!item) throw new NotFoundError('No such plan on this trip');
  return item;
}

/** Ends the write: one more `rev`, and the plan changed with it. */
function bump(tx: SqliteTx, tripId: number, rev: number): void {
  tx.update(trips).set({ rev, planRev: rev }).where(eq(trips.id, tripId)).run();
}

function huntRow(tx: SqliteTx, huntId: number): TripHuntState {
  const hunt = huntsById(tx, [huntId]).get(huntId);
  if (!hunt) throw new NotFoundError(`No hunt ${String(huntId)}`);
  return hunt;
}

function huntsById(db: Db, ids: readonly number[]): Map<number, TripHuntState> {
  if (ids.length === 0) return new Map();
  const rows = db
    .select({
      id: hunts.id,
      seasonStartYear: hunts.seasonStartYear,
      publicLandId: hunts.publicLandId,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(inArray(hunts.id, [...ids]))
    .all();
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Marks a hunt Going for this user for its days inside their own dates, unless it already is (a Going hunt keeps
 * its own days). `days` narrows it further (New trip). An undated hunt is marked for the whole hunt; a hunt with
 * no day inside the dates is left as it is. Returns whether they are Going on it now.
 */
function markGoing(
  tx: SqliteTx,
  userId: string,
  hunt: TripHuntState,
  dates: DayRange,
  days: readonly DayRange[] | null,
): boolean {
  const mark = tx
    .select({ status: huntMarks.status })
    .from(huntMarks)
    .where(and(eq(huntMarks.userId, userId), eq(huntMarks.huntId, hunt.id)))
    .get();
  if (mark?.status === 'going') return true;
  if (huntDays(hunt.startDate, hunt.endDate) === null) {
    writeMark(tx, userId, hunt.id, 'going', null);
    return true;
  }
  const inside = days ? normalizeDays(days) : daysOnHunt(null, hunt, dates);
  if (inside.length === 0) return false;
  writeMark(tx, userId, hunt.id, 'going', inside);
  return true;
}

/**
 * Someone is in for a trip's hunt: marked Going for the days the others are on it, inside their own dates
 * (`joiningDays`). Returns false, with nothing marked, when there are none.
 */
function markIn(tx: SqliteTx, state: TripState, item: TripItemState, userId: string, dates: DayRange): boolean {
  const hunt = item.hunt;
  if (hunt === null) return true;
  const days = joiningDays(othersDaysOnHunt(state, item, userId), hunt.startDate, hunt.endDate, dates);
  return markGoing(tx, userId, hunt, dates, days);
}

/**
 * A hunt stands on a trip once, so adding one that some or one of them already have there joins it: for everyone it
 * becomes the trip's, else this user (and anyone they named) is on it too. One the user is already on, or that is kept from
 * them, is refused as before.
 */
function joinHuntItem(
  tx: SqliteTx,
  there: TripItemState,
  userId: string,
  audience: TripAudience,
  people: readonly string[],
  note: string,
  rev: number,
): void {
  const on = there.people.some((p) => p.on && p.userId === userId);
  const kept = there.seenBy !== 'trip' && there.addedBy !== userId && !on;
  if (there.audience === 'everyone' || kept || (on && audience !== 'everyone')) {
    throw new ConflictError('This hunt is on the trip');
  }
  tx.update(tripItems)
    .set({
      audience: audience === 'everyone' ? 'everyone' : 'some',
      ...(audience === 'everyone' ? { seenBy: 'trip' as const, addedBy: userId } : {}),
      note: there.note || note,
      rev,
    })
    .where(eq(tripItems.id, there.id))
    .run();
  // Those on it stay on it; on a hunt for everyone, that is their answer.
  writePeople(tx, there.id, audience === 'everyone' ? [userId] : people, true);
}

function insertHuntItem(
  tx: SqliteTx,
  tripId: number,
  userId: string,
  huntId: number,
  audience: TripAudience,
  people: readonly string[],
  seenBy: 'trip' | 'followers' | 'me',
  note: string,
  rev: number,
): number {
  const id = tx
    .insert(tripItems)
    .values({ tripId, addedBy: userId, audience, kind: 'hunt', huntId, note, seenBy, rev, createdAt: now() })
    .returning({ id: tripItems.id })
    .get().id;
  // On a hunt for everyone, the person adding it has answered; for some or one, its people are on it.
  writePeople(tx, id, audience === 'everyone' ? [userId] : people, true);
  return id;
}

/** Who a plan of this audience is for: for some, the person adding it and the members going they named. */
function audiencePeople(state: TripState, adder: string, audience: TripAudience, named: readonly string[]): string[] {
  if (audience === 'everyone') return [];
  if (audience === 'one') return [adder];
  const people = [adder, ...new Set(named.filter((id) => id !== adder))];
  if (people.some((id) => !goingMember(state, id))) throw new ValidationError('Pick people going on this trip');
  return people;
}

function peopleIds(state: TripState, itemId: number): string[] {
  return itemOf(state, itemId)
    .people.filter((p) => p.on)
    .map((p) => p.userId);
}

/** A pin's days lie inside the trip, or the own dates of someone on it. */
function checkPinDays(state: TripState, people: readonly string[], days: readonly DayRange[] | null): void {
  if (days === null) return;
  let from = state.from;
  let to = state.to;
  for (const id of people.length > 0 ? people : state.members.map((m) => m.user.id)) {
    const member = goingMember(state, id);
    if (!member) continue;
    const own = memberDates(state, member);
    if (own.from < from) from = own.from;
    if (own.to > to) to = own.to;
  }
  if (!daysWithin(days, [{ from, to }])) throw new ValidationError('Pick days within the trip');
}

function writePeople(tx: SqliteTx, itemId: number, people: readonly string[], on: boolean): void {
  const at = now();
  for (const userId of people) {
    tx.insert(tripItemPeople)
      .values({ itemId, userId, on, addedAt: at })
      .onConflictDoUpdate({ target: [tripItemPeople.itemId, tripItemPeople.userId], set: { on } })
      .run();
  }
}

function writeItemDays(tx: SqliteTx, itemId: number, days: readonly DayRange[] | null): void {
  tx.delete(tripItemDays).where(eq(tripItemDays.itemId, itemId)).run();
  const merged = days ? normalizeDays(days) : [];
  if (merged.length > 0) {
    tx.insert(tripItemDays)
      .values(merged.map((d) => ({ itemId, fromDate: d.from, toDate: d.to })))
      .run();
  }
}

/**
 * Invites friends of `byId` who aren't on the trip yet (again, after a decline), with a note for them. Returns those
 * newly invited.
 */
function inviteTx(tx: SqliteTx, state: TripState, byId: string, toIds: readonly string[], note: string): string[] {
  const wanted = [...new Set(toIds)].filter((id) => id !== byId);
  if (wanted.length === 0) return [];
  const usableIds = new Set(
    tx
      .select({ id: user.id })
      .from(user)
      .where(and(inArray(user.id, wanted), usable()))
      .all()
      .map((r) => r.id),
  );
  if (wanted.some((id) => !usableIds.has(id) || !friendsNow(tx, byId, id))) {
    throw new ValidationError('You can only invite your friends');
  }
  const fresh = wanted.filter((id) => {
    const m = state.members.find((x) => x.user.id === id);
    return !m || m.status === 'declined' || m.status === 'left';
  });
  const onTripNow = state.members.filter((m) => m.status === 'going' || m.status === 'invited').length;
  if (onTripNow + fresh.length > MAX_TRIP_PEOPLE) {
    throw new ConflictError(`A trip can have at most ${String(MAX_TRIP_PEOPLE)} people`);
  }
  if (fresh.length === 0) return [];
  const at = now();
  for (const userId of fresh) {
    tx.insert(tripMembers)
      .values({ tripId: state.id, userId, role: 'member', status: 'invited', invitedBy: byId, invitedAt: at, note })
      .onConflictDoUpdate({
        target: [tripMembers.tripId, tripMembers.userId],
        set: {
          role: 'member',
          status: 'invited',
          invitedBy: byId,
          invitedAt: at,
          joinedAt: null,
          fromDate: null,
          toDate: null,
          stay: 'camp',
          note,
        },
      })
      .run();
  }
  bump(tx, state.id, state.rev + 1);
  return fresh;
}

/**
 * Joining (or a member changing their part), in one transaction: own dates, where they stay, and the hunts for
 * everyone they are in for. The hunts left ticked are marked Going for the days the others are on them, inside the
 * person's dates (`markIn`; a hunt already Going keeps its days); a pending hunt invite to them for a ticked hunt
 * counts as accepted. Changing where they stay clears what they said about each place to stay for everyone.
 */
function joinTx(tx: SqliteTx, state: TripState, me: TripMemberState, change: TripMeChange): void {
  const joining = me.status === 'invited';
  if (!joining && me.status !== 'going') missing();
  const from = change.from ?? me.from ?? state.from;
  const to = change.to ?? me.to ?? state.to;
  if (!ownDatesFit(state, { from, to })) {
    throw new ValidationError('Your dates can start or end at most 30 days away from the trip’s');
  }
  const userId = me.user.id;
  const at = now();
  tx.update(tripMembers)
    .set({
      status: 'going',
      fromDate: from === state.from && to === state.to ? null : from,
      toDate: from === state.from && to === state.to ? null : to,
      stay: change.stay ?? me.stay,
      // The note that came with the invite was for them; from here on it is their own.
      note: change.note ?? (joining ? '' : me.note),
      joinedAt: me.joinedAt ?? at,
    })
    .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, userId)))
    .run();
  if (change.stay !== undefined && change.stay !== me.stay) {
    const stays = state.items.filter((i) => i.audience === 'everyone' && isStayKind(i.kind)).map((i) => i.id);
    if (stays.length > 0) {
      tx.delete(tripItemPeople)
        .where(and(eq(tripItemPeople.userId, userId), inArray(tripItemPeople.itemId, stays)))
        .run();
    }
  }
  const huntPlans = state.items.filter((i) => i.audience === 'everyone' && i.hunt !== null);
  const ticked =
    change.hunts !== undefined ? new Set(change.hunts) : joining ? new Set(huntPlans.map((i) => i.id)) : null;
  if (ticked) {
    const unknown = [...ticked].filter((id) => !huntPlans.some((i) => i.id === id));
    if (unknown.length > 0) throw new ValidationError('Pick hunts on this trip');
    for (const item of huntPlans) {
      const hunt = item.hunt;
      if (!hunt) continue;
      const on = ticked.has(item.id);
      writePeople(tx, item.id, [userId], on);
      if (!on) continue;
      markIn(tx, state, item, userId, { from, to });
      tx.update(huntInvites)
        .set({ status: 'accepted', respondedAt: at })
        .where(
          and(eq(huntInvites.toUserId, userId), eq(huntInvites.huntId, hunt.id), eq(huntInvites.status, 'pending')),
        )
        .run();
    }
  }
  bump(tx, state.id, state.rev + 1);
}

/** One person leaves (or is removed, or their account goes): `handOver` says what happens to the trip. */
function leaveTx(tx: SqliteTx, state: TripState, userId: string): void {
  const plan = handOver(state, userId);
  if (plan.deleteTrip) {
    tx.delete(trips).where(eq(trips.id, state.id)).run();
    return;
  }
  const rev = state.rev + 1;
  if (plan.newMaker !== null) {
    tx.update(tripMembers)
      .set({ role: 'maker' })
      .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, plan.newMaker)))
      .run();
    tx.update(trips).set({ ownerId: plan.newMaker }).where(eq(trips.id, state.id)).run();
  }
  if (plan.deleteItems.length > 0)
    tx.delete(tripItems)
      .where(inArray(tripItems.id, [...plan.deleteItems]))
      .run();
  for (const r of plan.reassign) {
    tx.update(tripItems).set({ addedBy: r.to, rev }).where(eq(tripItems.id, r.itemId)).run();
  }
  const itemIds = state.items.map((i) => i.id);
  if (itemIds.length > 0) {
    tx.delete(tripItemPeople)
      .where(and(eq(tripItemPeople.userId, userId), inArray(tripItemPeople.itemId, itemIds)))
      .run();
    // A plan for some left with nobody on it goes too.
    for (const item of state.items) {
      if (item.audience !== 'some' || plan.deleteItems.includes(item.id)) continue;
      const left = item.people.filter((p) => p.on && p.userId !== userId && goingMember(state, p.userId));
      if (left.length === 0) tx.delete(tripItems).where(eq(tripItems.id, item.id)).run();
    }
  }
  tx.update(tripMembers)
    .set({ status: 'left', role: 'member' })
    .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, userId)))
    .run();
  bump(tx, state.id, rev);
}

/** Everything of one trip, for the rules in `domain/trips.ts`. */
function loadState(db: Db, tripId: number): TripState | null {
  const trip = db.select().from(trips).where(eq(trips.id, tripId)).get();
  if (!trip) return null;
  const members: TripMemberState[] = db
    .select({ m: tripMembers, id: user.id, name: user.name, image: user.image })
    .from(tripMembers)
    .innerJoin(user, eq(user.id, tripMembers.userId))
    .where(eq(tripMembers.tripId, tripId))
    // Insertion order: who was asked first (the maker), then the others as they were invited.
    .orderBy(sql`${tripMembers}.rowid`)
    .all()
    .map(({ m, id, name, image }) => ({
      user: { id, name, image },
      role: m.role,
      status: m.status,
      invitedBy: m.invitedBy,
      invitedAt: m.invitedAt,
      note: m.note,
      from: m.fromDate,
      to: m.toDate,
      stay: m.stay,
      joinedAt: m.joinedAt,
    }));
  const rows = db.select().from(tripItems).where(eq(tripItems.tripId, tripId)).orderBy(asc(tripItems.id)).all();
  const huntMap = huntsById(
    db,
    rows.flatMap((r) => (r.huntId !== null ? [r.huntId] : [])),
  );
  const landIds = [
    ...new Set(
      rows.flatMap((r) => {
        const id = r.huntId !== null ? (huntMap.get(r.huntId)?.publicLandId ?? null) : r.publicLandId;
        return id !== null ? [id] : [];
      }),
    ),
  ];
  const landNames = new Map(
    landIds.length === 0
      ? []
      : db
          .select({ id: publicLands.id, name: publicLands.name })
          .from(publicLands)
          .where(inArray(publicLands.id, landIds))
          .all()
          .map((l) => [l.id, l.name]),
  );
  const ids = rows.map((r) => r.id);
  const people = new Map<number, { userId: string; on: boolean }[]>();
  const days = new Map<number, DayRange[]>();
  if (ids.length > 0) {
    for (const p of db
      .select()
      .from(tripItemPeople)
      .where(inArray(tripItemPeople.itemId, ids))
      .orderBy(sql`${tripItemPeople}.rowid`)
      .all()) {
      people.set(p.itemId, [...(people.get(p.itemId) ?? []), { userId: p.userId, on: p.on }]);
    }
    for (const d of db
      .select()
      .from(tripItemDays)
      .where(inArray(tripItemDays.itemId, ids))
      .orderBy(asc(tripItemDays.fromDate))
      .all()) {
      days.set(d.itemId, [...(days.get(d.itemId) ?? []), { from: d.fromDate, to: d.toDate }]);
    }
  }
  const items: TripItemState[] = rows.map((r) => {
    const hunt = r.huntId !== null ? (huntMap.get(r.huntId) ?? null) : null;
    const landId = hunt ? hunt.publicLandId : r.publicLandId;
    return {
      id: r.id,
      addedBy: r.addedBy,
      audience: r.audience,
      kind: r.kind as TripItemKind,
      hunt,
      lat: r.lat,
      lon: r.lon,
      radiusM: r.radiusM,
      name: r.name,
      note: r.note,
      publicLandId: landId,
      landName: (landId !== null ? landNames.get(landId) : undefined) ?? hunt?.locationName ?? null,
      county: r.county,
      seenBy: r.seenBy,
      rev: r.rev,
      people: people.get(r.id) ?? [],
      days: days.get(r.id) ?? null,
    };
  });
  const userIds = members.map((m) => m.user.id);
  const huntIds = [...huntMap.keys()];
  const marks = new Map<string, { status: string; days: readonly DayRange[] | null }>();
  if (userIds.length > 0 && huntIds.length > 0) {
    const where = and(inArray(huntMarkDays.userId, userIds), inArray(huntMarkDays.huntId, huntIds));
    const stored = markDayRows(db, where);
    for (const m of db
      .select({ userId: huntMarks.userId, huntId: huntMarks.huntId, status: huntMarks.status })
      .from(huntMarks)
      .where(and(inArray(huntMarks.userId, userIds), inArray(huntMarks.huntId, huntIds), isNotNull(huntMarks.status)))
      .all()) {
      marks.set(tripMarkKey(m.userId, m.huntId), {
        status: m.status,
        days: stored.get(markKey(m.userId, m.huntId)) ?? null,
      });
    }
  }
  return {
    id: trip.id,
    ownerId: trip.ownerId,
    name: trip.name,
    from: trip.fromDate,
    to: trip.toDate,
    endedAt: trip.endedAt,
    rev: trip.rev,
    planRev: trip.planRev,
    infoRev: trip.infoRev,
    members,
    items,
    marks,
  };
}

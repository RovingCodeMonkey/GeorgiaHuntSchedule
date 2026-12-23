/**
 * Trip member lifecycle and hunt/pin item helper writes (executed inside `SqliteTripStore` transactions).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { ConflictError, ValidationError } from '../../../domain/errors.js';
import { daysWithin, huntDays, normalizeDays, type DayRange } from '../../../domain/mark-days.js';
import type { TripMeChange } from '../../../domain/stores.js';
import {
  daysOnHunt,
  goingMember,
  handOver,
  isStayKind,
  joiningDays,
  MAX_TRIP_PEOPLE,
  memberDates,
  othersDaysOnHunt,
  ownDatesFit,
  type TripAudience,
  type TripHuntState,
  type TripItemState,
  type TripMemberState,
  type TripState,
} from '../../../domain/trips.js';
import { friendsNow, usable } from './friend-store.js';
import { writeMark } from './hunt-mark-store.js';
import type { SqliteTx } from './lookups.js';
import { huntInvites, huntMarks, tripItemDays, tripItemPeople, tripItems, tripMembers, trips, user } from './schema.js';
import { bumpTripRev, itemOf, missing, nowIso } from './trip-state.js';

/**
 * Marks a hunt Going for this user for its days inside their own dates, unless it already is (a Going hunt keeps
 * its own days). `days` narrows it further (New trip). An undated hunt is marked for the whole hunt; a hunt with
 * no day inside the dates is left as it is. Returns whether they are Going on it now.
 */
export function markGoing(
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
export function markIn(tx: SqliteTx, state: TripState, item: TripItemState, userId: string, dates: DayRange): boolean {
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
export function joinHuntItem(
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

export function insertHuntItem(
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
    .values({ tripId, addedBy: userId, audience, kind: 'hunt', huntId, note, seenBy, rev, createdAt: nowIso() })
    .returning({ id: tripItems.id })
    .get().id;
  // On a hunt for everyone, the person adding it has answered; for some or one, its people are on it.
  writePeople(tx, id, audience === 'everyone' ? [userId] : people, true);
  return id;
}

/** Who a plan of this audience is for: for some, the person adding it and the members going they named. */
export function audiencePeople(
  state: TripState,
  adder: string,
  audience: TripAudience,
  named: readonly string[],
): string[] {
  if (audience === 'everyone') return [];
  if (audience === 'one') return [adder];
  const people = [adder, ...new Set(named.filter((id) => id !== adder))];
  if (people.some((id) => !goingMember(state, id))) throw new ValidationError('Pick people going on this trip');
  return people;
}

export function peopleIds(state: TripState, itemId: number): string[] {
  return itemOf(state, itemId)
    .people.filter((p) => p.on)
    .map((p) => p.userId);
}

/** A pin's days lie inside the trip, or the own dates of someone on it. */
export function checkPinDays(state: TripState, people: readonly string[], days: readonly DayRange[] | null): void {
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

export function writePeople(tx: SqliteTx, itemId: number, people: readonly string[], on: boolean): void {
  const at = nowIso();
  for (const userId of people) {
    tx.insert(tripItemPeople)
      .values({ itemId, userId, on, addedAt: at })
      .onConflictDoUpdate({ target: [tripItemPeople.itemId, tripItemPeople.userId], set: { on } })
      .run();
  }
}

export function writeItemDays(tx: SqliteTx, itemId: number, days: readonly DayRange[] | null): void {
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
export function inviteTx(
  tx: SqliteTx,
  state: TripState,
  byId: string,
  toIds: readonly string[],
  note: string,
): string[] {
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
  const at = nowIso();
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
  bumpTripRev(tx, state.id, state.rev + 1);
  return fresh;
}

/**
 * Joining (or a member changing their part), in one transaction: own dates, where they stay, and the hunts for
 * everyone they are in for. The hunts left ticked are marked Going for the days the others are on them, inside the
 * person's dates (`markIn`; a hunt already Going keeps its days); a pending hunt invite to them for a ticked hunt
 * counts as accepted. Changing where they stay clears what they said about each place to stay for everyone.
 */
export function joinTx(tx: SqliteTx, state: TripState, me: TripMemberState, change: TripMeChange): void {
  const joining = me.status === 'invited';
  if (!joining && me.status !== 'going') missing();
  const from = change.from ?? me.from ?? state.from;
  const to = change.to ?? me.to ?? state.to;
  if (!ownDatesFit(state, { from, to })) {
    throw new ValidationError('Your dates can start or end at most 30 days away from the trip’s');
  }
  const userId = me.user.id;
  const at = nowIso();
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
  bumpTripRev(tx, state.id, state.rev + 1);
}

/** One person leaves (or is removed, or their account goes): `handOver` says what happens to the trip. */
export function leaveTx(tx: SqliteTx, state: TripState, userId: string): void {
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
  bumpTripRev(tx, state.id, rev);
}

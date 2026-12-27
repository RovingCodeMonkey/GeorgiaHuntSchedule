/**
 * Trip member lifecycle and hunt/pin item helper writes (executed inside `SqliteTripStore` transactions).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { ConflictError, ValidationError } from '../../../domain/errors.js';
import { daysWithin, huntDays, normalizeDays, type DayRange } from '../../../domain/mark-days.js';
import type { TripMeChange } from '../../../domain/stores.js';
import { easternTime, MAX_BACK_BY_DAYS } from '../../../domain/trip-events.js';
import {
  addDays,
  canSeeItem,
  daysOnHunt,
  goingMember,
  handOver,
  isStayKind,
  joiningDays,
  MAX_TRIP_PEOPLE,
  memberDates,
  movedHomeBy,
  othersDaysOnHunt,
  ownDatesFit,
  statusIn,
  type TripAudience,
  type TripContact,
  type TripHuntState,
  type TripItemState,
  type TripMemberState,
  type TripSeenBy,
  type TripState,
} from '../../../domain/trips.js';
import { friendsNow, usable } from './friend-store.js';
import { writeMark } from './hunt-mark-store.js';
import type { SqliteTx } from './lookups.js';
import {
  huntInvites,
  huntMarks,
  tripItemDays,
  tripItemPeople,
  tripItems,
  tripMembers,
  trips,
  user,
  userSettings,
} from './schema.js';
import { forgetPerson, settleEnd } from './trip-check-ins.js';
import { hasAlarm, settleDue } from './trip-due.js';
import { enqueueTripPhotosTx } from './trip-photos.js';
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
 * The plan that adding this hunt joins, or null for a new one. Only plans this user may see count: a refusal, or joining,
 * would tell them that someone keeps the hunt to themselves. In turn, one they keep to themselves joins nobody else's, and
 * a plan others keep to themselves isn't opened to everyone by someone who is only on it.
 */
export function huntPlanFor(
  state: TripState,
  huntId: number,
  userId: string,
  audience: TripAudience,
  seenBy: TripSeenBy,
): TripItemState | null {
  const there = state.items.filter((i) => i.hunt?.id === huntId && canSeeItem(i, userId));
  const own = (i: TripItemState): boolean => i.addedBy === userId || i.people.some((p) => p.on && p.userId === userId);
  return (
    there.find((i) => i.audience === 'everyone') ??
    there.find((i) => own(i) && (audience !== 'everyone' || i.addedBy === userId || i.seenBy === 'trip')) ??
    there.find((i) => i.seenBy === 'trip' && (audience === 'everyone' || seenBy === 'trip')) ??
    null
  );
}

/**
 * Adding a hunt that some or one of them already have on the trip (`huntPlanFor`) joins it: for everyone it becomes the
 * trip's, else this user (and anyone they named) is on it too. One the user is already on is refused.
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
  if (there.audience === 'everyone' || (on && audience !== 'everyone')) {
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

/** The people who have this hunt on the trip themselves, on another plan than `item`: each can have it once. */
export function haveHunt(state: TripState, item: TripItemState): Set<string> {
  const hunt = item.hunt;
  if (hunt === null) return new Set();
  return new Set(
    state.items
      .filter((i) => i.id !== item.id && i.audience !== 'everyone' && i.hunt?.id === hunt.id)
      .map((i) => i.addedBy),
  );
}

/**
 * A plan for some passes to the next person on it who doesn't have the same hunt there themselves. When nobody is left
 * who doesn't, it goes: each of them has their own.
 */
export function passItemOn(tx: SqliteTx, state: TripState, item: TripItemState, leaving: string, rev: number): void {
  const taken = haveHunt(state, item);
  const next = item.people.find(
    (p) => p.on && p.userId !== leaving && goingMember(state, p.userId) !== null && !taken.has(p.userId),
  );
  if (next) tx.update(tripItems).set({ addedBy: next.userId, rev }).where(eq(tripItems.id, item.id)).run();
  else tx.delete(tripItems).where(eq(tripItems.id, item.id)).run();
}

/** Who a plan of this audience is for: for some,the person adding it and the members going they named. */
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
          homeBy: null,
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
  // Toggling mute alone on a trip already joined updates only `muted` and never bumps `trips.rev`.
  const onlyQuietPrefs =
    !joining &&
    (change.muted !== undefined || change.allowNearbyAsks !== undefined) &&
    change.from === undefined &&
    change.to === undefined &&
    change.stay === undefined &&
    change.hunts === undefined &&
    change.note === undefined &&
    change.homeBy === undefined &&
    change.phone === undefined &&
    change.vehicle === undefined &&
    change.tag === undefined;
  if (onlyQuietPrefs) {
    if (change.muted !== undefined) {
      tx.update(tripMembers)
        .set({ muted: change.muted })
        .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, me.user.id)))
        .run();
    }
    if (change.allowNearbyAsks !== undefined) {
      tx.insert(userSettings)
        .values({ userId: me.user.id, allowNearbyAsks: change.allowNearbyAsks })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: { allowNearbyAsks: change.allowNearbyAsks },
        })
        .run();
    }
    return;
  }
  const from = change.from ?? me.from ?? state.from;
  const to = change.to ?? me.to ?? state.to;
  if (!ownDatesFit(state, { from, to })) {
    throw new ValidationError('Your dates can start or end at most 30 days away from the trip’s');
  }
  const userId = me.user.id;
  const now = new Date();
  const at = now.toISOString();
  let homeBy = change.homeBy === undefined ? me.homeBy : change.homeBy;
  if (change.homeBy === undefined) {
    // It goes with their last day, as when the whole trip moves (`moveHomeBys`).
    if (homeBy !== null && statusIn(state, userId) === null && !hasAlarm(tx, state.id, userId)) {
      homeBy = movedHomeBy(homeBy, me.to ?? state.to, { from, to }, now);
    }
  } else if (homeBy !== me.homeBy) {
    // A new time must not end an alarm by the way: they say how they are first.
    if (hasAlarm(tx, state.id, userId)) throw new ConflictError('Say whether you’re back first');
    if (homeBy !== null) {
      const { day } = easternTime(new Date(homeBy));
      if (day < from || day > addDays(to, MAX_BACK_BY_DAYS)) {
        throw new ValidationError(`Pick a time on the trip, or within ${String(MAX_BACK_BY_DAYS)} days after it`);
      }
      if (homeBy <= at) throw new ValidationError('Pick a time that hasn’t passed');
    }
  }
  const last = joining ? lastContact(tx, userId) : me.contact;
  const contact: TripContact = {
    phone: change.phone ?? last.phone,
    vehicle: change.vehicle ?? last.vehicle,
    tag: change.tag ?? last.tag,
  };
  if (change.phone !== undefined || change.vehicle !== undefined || change.tag !== undefined) {
    keepContact(tx, userId, contact);
  }
  if (change.allowNearbyAsks !== undefined) {
    tx.insert(userSettings)
      .values({ userId, allowNearbyAsks: change.allowNearbyAsks })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { allowNearbyAsks: change.allowNearbyAsks },
      })
      .run();
  }
  tx.update(tripMembers)
    .set({
      status: 'going',
      fromDate: from === state.from && to === state.to ? null : from,
      toDate: from === state.from && to === state.to ? null : to,
      stay: change.stay ?? me.stay,
      // The note that came with the invite was for them; from here on it is their own.
      note: change.note ?? (joining ? '' : me.note),
      joinedAt: me.joinedAt ?? at,
      homeBy,
      ...contact,
      ...(change.muted !== undefined ? { muted: change.muted } : {}),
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
  // Someone who joins a trip that is over isn't home from it yet.
  settleEnd(tx, state.id, at);
  settleDue(tx, state.id, userId, now, null);
}

/** The number, vehicle and tag someone gave on their last trip: a new one starts from them. */
export function lastContact(tx: SqliteTx, userId: string): TripContact {
  const row = tx
    .select({ contact: userSettings.tripContact })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .get();
  return row?.contact ?? NO_CONTACT;
}

const NO_CONTACT: TripContact = { phone: '', vehicle: '', tag: '' };

function keepContact(tx: SqliteTx, userId: string, tripContact: TripContact): void {
  tx.insert(userSettings)
    .values({ userId, tripContact })
    .onConflictDoUpdate({ target: userSettings.userId, set: { tripContact } })
    .run();
}

/** One person leaves (or is removed, or their account goes): `handOver` says what happens to the trip. */
export function leaveTx(tx: SqliteTx, state: TripState, userId: string): void {
  const plan = handOver(state, userId);
  if (plan.deleteTrip) {
    enqueueTripPhotosTx(tx, [state.id]);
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
    const item = itemOf(state, r.itemId);
    if (item.audience === 'everyone') {
      tx.update(tripItems).set({ addedBy: r.to, rev }).where(eq(tripItems.id, r.itemId)).run();
    } else passItemOn(tx, state, item, userId, rev);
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
    .set({ status: 'left', role: 'member', homeBy: null, ...NO_CONTACT })
    .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, userId)))
    .run();
  forgetPerson(tx, state.id, userId);
  bumpTripRev(tx, state.id, rev);
  settleEnd(tx, state.id, nowIso());
}

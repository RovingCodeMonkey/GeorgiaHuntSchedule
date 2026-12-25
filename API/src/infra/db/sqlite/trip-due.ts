/**
 * The times being watched, their steps, and the notices each writes (inside `SqliteTripStore`'s transactions, or the
 * timer's). The rules are `domain/trip-due.ts`'s and `domain/trip-notices.ts`'s.
 */
import { and, asc, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import { newNonce } from '../../../domain/link-keys.js';
import { dueOf, DUE_STEP, isAlarm, keepsDue, nextStep, retryAt, type TripDueState } from '../../../domain/trip-due.js';
import { isBack, statusOf } from '../../../domain/trip-events.js';
import {
  NOTICE_CHANNELS,
  NOTICE_HOLD_MS,
  noticeChannels,
  stepNotices,
  worthAnEmail,
  worthANotification,
  type NoticeChannel,
  type NoticeKind,
} from '../../../domain/trip-notices.js';
import { followersTold } from '../../../domain/trip-followers.js';
import type { DayRange } from '../../../domain/mark-days.js';
import {
  dueIn,
  duePlace,
  goingMember,
  isStayKind,
  lastPlace,
  movedHomeBy,
  statusIn,
  type TripState,
} from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { devicesOf } from './device-store.js';
import type { SqliteTx } from './lookups.js';
import { outbox, tripDue, tripEvents, tripFollowers, tripItems, tripMembers, trips, type DueBefore } from './schema.js';
import { toDue } from './trip-due-state.js';
import { loadLatestEvents, loadTripEvents, toColumns } from './trip-log.js';
import { loadTripState } from './trip-state.js';

/** Who said something: a member, or someone following from home. */
export type Sayer = { readonly userId: string } | { readonly followerId: number };

/** Who a notice goes to: a member, or one of their followers. */
interface Recipient {
  readonly toId: string;
  readonly followerId: number | null;
}

const recipientKey = (to: Recipient): string => (to.followerId === null ? to.toId : `f${String(to.followerId)}`);
const sayerKey = (by: Sayer): string => ('userId' in by ? by.userId : `f${String(by.followerId)}`);
const member = (toId: string): Recipient => ({ toId, followerId: null });
const followersOf = (state: TripState, userId: string): Recipient[] =>
  followersTold(state, userId).map((f) => ({ toId: userId, followerId: f.id }));

interface NewNotice {
  readonly kind: NoticeKind;
  readonly tripId: number;
  readonly aboutId: string | null;
  readonly to: Recipient;
  /** What makes it one of its kind for this person: a question's nonce, a line's id, a day. */
  readonly of: string;
  readonly nonce?: string;
  readonly eventId?: number;
  readonly createdAt: string;
  readonly deliverAfter: string;
  /** Not by all of `noticeChannels(kind)`. */
  readonly channels?: readonly NoticeChannel[];
}

/** The account a notice goes to: a member's, or a friend's who follows one. Null for someone with a link. */
function accountOf(tx: SqliteTx, to: Recipient): string | null {
  if (to.followerId === null) return to.toId;
  const row = tx
    .select({ friendId: tripFollowers.friendId })
    .from(tripFollowers)
    .where(eq(tripFollowers.id, to.followerId))
    .get();
  return row?.friendId ?? null;
}

/**
 * Writes notices to send: one for each of the person's phones, then the email. One that is there already (the same event,
 * person, channel and phone) stays as it is.
 */
export function enqueue(tx: SqliteTx, notices: readonly NewNotice[]): number {
  let written = 0;
  const add = (n: NewNotice, channel: NoticeChannel, deviceId: number | null): void => {
    written += tx
      .insert(outbox)
      .values({
        key: [n.kind, n.of, recipientKey(n.to), channel, ...(deviceId === null ? [] : [deviceId])].join(':'),
        channel,
        kind: n.kind,
        tripId: n.tripId,
        aboutId: n.aboutId,
        toId: n.to.toId,
        followerId: n.to.followerId,
        deviceId,
        eventId: n.eventId ?? null,
        nonce: n.nonce ?? null,
        createdAt: n.createdAt,
        deliverAfter: n.deliverAfter,
      })
      .onConflictDoNothing()
      .run().changes;
  };
  for (const n of notices) {
    for (const channel of n.channels ?? noticeChannels(n.kind)) {
      if (channel === 'email') {
        add(n, channel, null);
        continue;
      }
      const account = accountOf(tx, n.to);
      for (const device of account === null ? [] : devicesOf(tx, account)) add(n, channel, device.id);
    }
  }
  return written;
}

/** "Sam asked us to email you about their trip": to a new follower, at once. */
export function enqueueFollowing(tx: SqliteTx, tripId: number, userId: string, followerId: number, now: Date): void {
  const at = now.toISOString();
  const to = { toId: userId, followerId };
  enqueue(tx, [
    { kind: 'following', tripId, aboutId: userId, to, of: String(followerId), createdAt: at, deliverAfter: at },
  ]);
}

const held = (now: Date): string => new Date(now.getTime() + NOTICE_HOLD_MS).toISOString();

const dueRow = (tx: SqliteTx, tripId: number, userId: string): typeof tripDue.$inferSelect | undefined =>
  tx
    .select()
    .from(tripDue)
    .where(and(eq(tripDue.tripId, tripId), eq(tripDue.userId, userId)))
    .get();

/** The notices that told the others of one alarm, sent or still to go; a person has one for each phone and the email. */
const toldOf = (
  tx: SqliteTx,
  tripId: number,
  nonce: string,
): (Recipient & { readonly outcome: string | null; readonly key: string })[] =>
  tx
    .select({ toId: outbox.toId, followerId: outbox.followerId, outcome: outbox.outcome })
    .from(outbox)
    .where(and(eq(outbox.tripId, tripId), eq(outbox.nonce, nonce), inArray(outbox.kind, ['told', 'outage'])))
    .all()
    .map((r) => ({ ...r, key: recipientKey(r) }));

/** Whether the others know of this alarm: from then on only a person's word ends it (`domain/home-shortcut.ts`). */
export const othersKnow = (tx: SqliteTx, tripId: number, due: TripDueState): boolean =>
  due.step === DUE_STEP.told || toldOf(tx, tripId, due.nonce).length > 0;

function isStay(tx: SqliteTx, itemId: number | null): boolean {
  if (itemId === null) return false;
  const item = tx.select({ kind: tripItems.kind }).from(tripItems).where(eq(tripItems.id, itemId)).get();
  return item !== undefined && isStayKind(item.kind);
}

/**
 * Sets what is watched for someone from their latest word and home-by time (`dueOf`): call it after any change to either.
 * An alarm that this ends sends the all-clear to whoever was told, except the one who said so. Returns who was
 * (`recipientKey`). `afresh`: no undo reaches the alarm before this one any more.
 */
export function settleDue(
  tx: SqliteTx,
  tripId: number,
  userId: string,
  now: Date,
  cause:
    { readonly eventId: number; readonly by: Sayer } | { readonly undone: true } | { readonly afresh: true } | null,
): ReadonlySet<string> {
  const none: ReadonlySet<string> = new Set();
  const theirs = tx
    .select({ status: tripMembers.status, homeBy: tripMembers.homeBy })
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
    .get();
  if (theirs?.status !== 'going') return none;
  const status = statusOf(loadLatestEvents(tx, tripId).filter((e) => e.about.id === userId));
  const wanted = dueOf(status, theirs.homeBy);
  const row = dueRow(tx, tripId, userId);
  const due = row ? toDue(row) : null;
  const at = now.toISOString();

  // Taking back the tap that ended an alarm puts it back where it was, not at the start.
  const before = cause && 'afresh' in cause ? null : (row?.before ?? null);
  if (row && cause && 'undone' in cause && before && wanted?.at === before.at && wanted.what === before.what) {
    const { at: dueAt, ...alarm } = before;
    tx.update(tripDue)
      .set({ ...alarm, dueAt, failures: 0, before: null })
      .where(eq(tripDue.id, row.id))
      .run();
    // A notice still waiting to go was dropped if it came up meanwhile. One that is no longer true is dropped again.
    tx.update(outbox)
      .set({ outcome: null, deliverAfter: at })
      .where(and(eq(outbox.tripId, tripId), eq(outbox.nonce, before.nonce), eq(outbox.outcome, 'dropped')))
      .run();
    return none;
  }
  const word = status && {
    at: status.latest.at,
    backBy: status.backBy,
    safe: isBack(status.state) || (status.state === 'arrived' && isStay(tx, status.place?.itemId ?? null)),
  };
  if (due ? keepsDue(due, wanted, word, at) : wanted === null) return none;

  const ended: DueBefore | null =
    due && due.step !== DUE_STEP.waiting
      ? {
          what: due.what,
          at: due.at,
          setAt: due.setAt,
          step: due.step,
          nextAt: due.nextAt,
          nonce: due.nonce,
          askedAt: due.askedAt,
          overdueAt: due.overdueAt,
          toldAt: due.toldAt,
          phoneHomeAt: due.phoneHomeAt,
        }
      : null;
  const values = {
    what: wanted?.what ?? due?.what ?? 'back',
    dueAt: wanted?.at ?? null,
    setAt: at,
    step: DUE_STEP.waiting,
    nextAt: wanted?.at ?? null,
    nonce: newNonce(),
    askedAt: null,
    overdueAt: null,
    toldAt: null,
    phoneHomeAt: null,
    failures: 0,
    before: ended ?? before,
  };
  tx.insert(tripDue)
    .values({ tripId, userId, ...values })
    .onConflictDoUpdate({ target: [tripDue.tripId, tripDue.userId], set: values })
    .run();
  if (!ended || !cause || !('eventId' in cause)) return none;

  const told = toldOf(tx, tripId, ended.nonce).filter((r) => r.key !== sayerKey(cause.by));
  // Also for one still going out: it is dropped then when they were never told (`noticeStands`).
  enqueue(
    tx,
    [...new Map(told.map((r) => [r.key, r])).values()].map(({ toId, followerId }) => ({
      kind: 'clear' as const,
      tripId,
      aboutId: userId,
      to: { toId, followerId },
      of: ended.nonce,
      nonce: ended.nonce,
      eventId: cause.eventId,
      createdAt: at,
      deliverAfter: held(now),
    })),
  );
  return new Set(told.filter((r) => r.outcome === 'sent').map((r) => r.key));
}

/**
 * After a line about someone was written: their time, and what others hear. `state` is the trip before it, and
 * `before` where they were then.
 */
export function afterLine(
  tx: SqliteTx,
  state: TripState,
  line: { readonly id: number; readonly aboutId: string; readonly by: Sayer },
  now: Date,
): void {
  const before = statusIn(state, line.aboutId);
  const cleared = settleDue(tx, state.id, line.aboutId, now, { eventId: line.id, by: line.by });
  const [event] = loadTripEvents(tx, state.id, [line.id]);
  if (!event) return;
  const notice = (kind: NoticeKind, to: Recipient): NewNotice => ({
    kind,
    tripId: state.id,
    aboutId: line.aboutId,
    to,
    of: String(line.id),
    eventId: line.id,
    createdAt: now.toISOString(),
    deliverAfter: held(now),
  });
  const saidIt = sayerKey(line.by);
  // Also when their own phone said it: they didn't, and may not be home.
  const notices: NewNotice[] =
    saidIt === line.aboutId && !event.byPhone ? [] : [notice('marked', member(line.aboutId))];
  const after = statusOf(loadLatestEvents(tx, state.id).filter((e) => e.about.id === line.aboutId));
  if (after?.latest.id === line.id && worthANotification(before, event)) {
    const channels = worthAnEmail(state, before, event) ? NOTICE_CHANNELS : (['push'] as const);
    for (const to of listeners(state, line.aboutId)) {
      const key = recipientKey(to);
      if (key !== saidIt && !cleared.has(key)) notices.push({ ...notice('check_in', to), channels });
    }
  }
  enqueue(tx, notices);
}

/** Who hears about someone: the others on the trip, and those who follow them from home. */
const listeners = (state: TripState, userId: string): Recipient[] => [
  ...state.members.filter((m) => m.status === 'going' && m.user.id !== userId).map((m) => member(m.user.id)),
  ...followersOf(state, userId),
];

/**
 * Someone's phone got home, but the others were told that they are overdue: whoever was told hears where the phone is, and the
 * person is asked to confirm. The alarm goes on. `state` is the trip before it.
 */
export function reportPhoneHome(tx: SqliteTx, state: TripState, due: TripDueState, now: Date): void {
  const at = now.toISOString();
  const rev = state.rev + 1;
  tx.insert(tripEvents)
    .values({
      tripId: state.id,
      aboutId: due.userId,
      byId: due.userId,
      kind: 'phone_home',
      byPhone: true,
      at,
      createdAt: at,
      rev,
    })
    .run();
  tx.update(tripDue).set({ phoneHomeAt: at }).where(eq(tripDue.id, due.id)).run();
  tx.update(trips).set({ rev }).where(eq(trips.id, state.id)).run();
  const others = new Map(toldOf(tx, state.id, due.nonce).map((r) => [r.key, r]));
  enqueue(
    tx,
    [member(due.userId), ...others.values()].map(({ toId, followerId }) => ({
      kind: 'phone_home' as const,
      tripId: state.id,
      aboutId: due.userId,
      to: { toId, followerId },
      of: due.nonce,
      nonce: due.nonce,
      createdAt: at,
      deliverAfter: at,
    })),
  );
}

/** "Are you home?", once for each word of theirs: their phone got home, but too soon after they left to believe it. */
export function askPhoneHome(tx: SqliteTx, tripId: number, userId: string, eventId: number, now: Date): void {
  const at = now.toISOString();
  const of = `e${String(eventId)}`;
  enqueue(tx, [
    {
      kind: 'phone_home',
      tripId,
      aboutId: userId,
      to: member(userId),
      of,
      eventId,
      createdAt: at,
      deliverAfter: at,
    },
  ]);
}

/**
 * Takes the notices of a line that is taken back out of the outbox, and tells whoever got one that it was wrong. `eventId` is
 * the line that says so. One being sent right now counts as sent.
 */
export function correctNotices(
  tx: SqliteTx,
  tripId: number,
  userId: string,
  line: { readonly wrong: number; readonly id: number },
  now: Date,
): void {
  const at = now.toISOString();
  const rows = tx
    .select()
    .from(outbox)
    .where(and(eq(outbox.eventId, line.wrong), inArray(outbox.kind, ['check_in', 'clear'])))
    .all()
    .filter((r) => r.outcome === 'sent' || (r.outcome === null && r.attempts > 0));
  tx.delete(outbox).where(eq(outbox.eventId, line.wrong)).run();
  const told = new Map(rows.map((r) => [recipientKey(r), r]));
  enqueue(
    tx,
    [...told.values()].map(({ toId, followerId }) => ({
      kind: 'phone_wrong' as const,
      tripId,
      aboutId: userId,
      to: { toId, followerId },
      of: String(line.id),
      eventId: line.id,
      createdAt: at,
      deliverAfter: at,
    })),
  );
}

/** Whether someone is being asked, or the others are told: they answer before anything else about them changes. */
export function hasAlarm(tx: SqliteTx, tripId: number, userId?: string): boolean {
  return tx
    .select()
    .from(tripDue)
    .where(and(eq(tripDue.tripId, tripId), userId === undefined ? undefined : eq(tripDue.userId, userId)))
    .all()
    .some((row) => isAlarm(toDue(row)));
}

/**
 * A trip was moved to other dates: so is the time to be home of everyone who goes by them and hasn't checked in, or they
 * would be asked, and reported overdue, on the old day.
 */
export function moveHomeBys(tx: SqliteTx, state: TripState, dates: DayRange, now: Date): void {
  for (const m of state.members) {
    if (m.status !== 'going' || m.homeBy === null || m.to !== null) continue;
    if (statusIn(state, m.user.id) !== null || isAlarm(dueIn(state, m.user.id))) continue;
    const homeBy = movedHomeBy(m.homeBy, state.to, dates, now);
    if (homeBy === m.homeBy) continue;
    tx.update(tripMembers)
      .set({ homeBy })
      .where(and(eq(tripMembers.tripId, state.id), eq(tripMembers.userId, m.user.id)))
      .run();
    settleDue(tx, state.id, m.user.id, now, null);
  }
}

export function forgetDue(tx: SqliteTx, tripId: number, userId: string): void {
  tx.delete(tripDue)
    .where(and(eq(tripDue.tripId, tripId), eq(tripDue.userId, userId)))
    .run();
}

/** The rows whose next step has come, the longest waiting first. */
export function dueNow(db: SqliteDb, now: Date, limit: number): number[] {
  return db
    .select({ id: tripDue.id })
    .from(tripDue)
    .where(and(isNotNull(tripDue.nextAt), lte(tripDue.nextAt, now.toISOString())))
    .orderBy(asc(tripDue.nextAt))
    .limit(limit)
    .all()
    .map((r) => r.id);
}

/** Takes the write lock before reading, so that a deploy's two servers never take the same step. */
const IMMEDIATE = { behavior: 'immediate' } as const;

/**
 * Takes one row's step: its line in the log, its notices and when to look again, in one transaction that reads the row
 * again first. So a restart half way neither skips a step nor takes one twice. Returns whether there was one to take.
 */
export function takeStep(db: SqliteDb, id: number, now: Date): boolean {
  return db.transaction((tx) => {
    const row = tx.select().from(tripDue).where(eq(tripDue.id, id)).get();
    const due = row ? toDue(row) : null;
    if (!row || !due) return false;
    const move = nextStep(due, now);
    if (!move) return false;
    const state = loadTripState(tx, row.tripId);
    if (!state || !goingMember(state, row.userId)) {
      tx.delete(tripDue).where(eq(tripDue.id, id)).run();
      return false;
    }
    const at = now.toISOString();
    const rev = state.rev + 1;
    const told = move.step === DUE_STEP.told;
    tx.insert(tripEvents)
      .values({
        tripId: state.id,
        aboutId: row.userId,
        byId: null,
        kind: told ? 'told' : move.step === DUE_STEP.asked ? 'asked' : 'overdue',
        ...toColumns(told ? lastPlace(state, row.userId) : duePlace(state, row.userId, due)),
        backBy: due.at,
        at,
        createdAt: at,
        rev,
      })
      .run();
    tx.update(tripDue)
      .set({
        step: move.step,
        nextAt: move.nextAt,
        failures: 0,
        ...(move.step === DUE_STEP.asked ? { askedAt: at } : told ? { toldAt: at } : { overdueAt: at }),
      })
      .where(eq(tripDue.id, id))
      .run();
    tx.update(trips).set({ rev }).where(eq(trips.id, state.id)).run();
    const { toPerson, toOthers } = stepNotices(move);
    const notice = (kind: NoticeKind, to: Recipient): NewNotice => ({
      kind,
      tripId: state.id,
      aboutId: row.userId,
      to,
      of: due.nonce,
      nonce: due.nonce,
      createdAt: at,
      deliverAfter: at,
    });
    enqueue(tx, [
      notice(toPerson, member(row.userId)),
      ...(toOthers ? listeners(state, row.userId).map((to) => notice(toOthers, to)) : []),
    ]);
    return true;
  }, IMMEDIATE);
}

/** Puts off a row whose step failed, so that it holds up nobody else's. */
export function putOff(db: SqliteDb, id: number, now: Date): void {
  db.transaction((tx) => {
    const row = tx.select({ failures: tripDue.failures }).from(tripDue).where(eq(tripDue.id, id)).get();
    if (!row) return;
    tx.update(tripDue)
      .set({ failures: row.failures + 1, nextAt: retryAt(row.failures, now) })
      .where(and(eq(tripDue.id, id), isNotNull(tripDue.nextAt)))
      .run();
  });
}

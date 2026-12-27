/**
 * Who hears what about a trip, away from its page (trips, stage 2). Pure. Every notice is a row in the outbox, written in the
 * transaction that caused it (`infra/db/sqlite/outbox.ts`), and its words are written when it goes out
 * (`services/notices/outbox.ts`): one that is no longer true then (`noticeStands`) is dropped, so nobody reads "overdue"
 * after "home safe". Plan: docs/history/2026-12-trips-2-check-ins.md, section 5.
 */
import type { DeviceState } from './push.js';
import { DUE_STEP, type DueMove } from './trip-due.js';
import {
  CHECK_IN_UNDO_GRACE_MS,
  CHECK_IN_UNDO_MS,
  easternMoment,
  isBack,
  type TripEventState,
  type TripStatus,
} from './trip-events.js';
import { stillFollows } from './trip-followers.js';
import {
  addDays,
  dayCount,
  dueIn,
  goingMember,
  isStayKind,
  statusIn,
  type TripFollowerState,
  type TripPerson,
  type TripState,
} from './trips.js';

/**
 * How a notice goes out: a notification on each of the person's phones (`push.ts`), and an email. Texts become a word of
 * their own here. The order is the one they go in: a phone that turns out to be gone leaves the email to go.
 */
export const NOTICE_CHANNELS = ['push', 'email'] as const;
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];

/**
 * - To the person: `asked`, `again` (an hour later), `late_you` (the others were told), `marked` (someone else answered
 *   for them, or their phone did by itself), `phone_home` (are they home? Their phone is, but they only just left).
 * - To the others: `told`, `outage` (the site was down when they should have been told), `clear` (to whoever was told),
 *   `check_in`, `not_home` (a reminder that someone isn't marked home), `phone_wrong` (to whoever heard "home safe" from a
 *   phone that was wrong).
 * - To the person's followers (`trip-followers.ts`): `following` (someone asked them to), `told`, `outage`, `clear`,
 *   `check_in` and `phone_wrong`.
 */
export const NOTICE_KINDS = [
  'asked',
  'again',
  'late_you',
  'marked',
  'told',
  'outage',
  'clear',
  'check_in',
  'not_home',
  'following',
  'phone_home',
  'phone_wrong',
  'message',
  'save_photos',
  'nearby_ask',
  'nearby_clear',
  'sighting',
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** These can be turned off on the account page. The rest are about someone's safety, or the user's own question. */
const OPTIONAL: ReadonlySet<NoticeKind> = new Set(['check_in', 'not_home', 'following', 'save_photos']);

/** The rest go both ways: a notification can fail without the site knowing, so the email is its backup. */
const EMAIL_ONLY: ReadonlySet<NoticeKind> = new Set(['not_home', 'following', 'save_photos']);
const PUSH_ONLY: ReadonlySet<NoticeKind> = new Set(['message']);
export const noticeChannels = (kind: NoticeKind): readonly NoticeChannel[] =>
  EMAIL_ONLY.has(kind) ? ['email'] : PUSH_ONLY.has(kind) ? ['push'] : NOTICE_CHANNELS;

/** A notice that a tap caused waits until the tap can't be taken back any more. */
export const NOTICE_HOLD_MS = CHECK_IN_UNDO_MS + CHECK_IN_UNDO_GRACE_MS + 1_000;

export interface NoticeState {
  readonly id: number;
  readonly channel: NoticeChannel;
  readonly kind: NoticeKind;
  readonly tripId: number;
  readonly aboutId: string | null;
  /** The member it goes to, or the one whose follower it goes to. */
  readonly toId: string;
  readonly followerId: number | null;
  readonly eventId: number | null;
  /** The question (`TripDueState.nonce`) it belongs to. */
  readonly nonce: string | null;
  readonly createdAt: string;
  /** Tries that failed. */
  readonly attempts: number;
}

/** A notice with everything its words need, loaded as it goes out. */
export interface NoticeFacts {
  readonly notice: NoticeState;
  readonly to: {
    readonly email: string;
    /** Emails that can be turned off are on. */
    readonly wantsEmails: boolean;
    /** Not disabled, and not waiting for approval. */
    readonly usable: boolean;
    /** Has a phone that gets notifications: check-ins come there, not by email. */
    readonly hasPhone: boolean;
    /** Wants others' check-ins on it. */
    readonly wantsCheckIns: boolean;
    /** The phone a `push` goes to; null for an email, and once that phone is gone. */
    readonly device: DeviceState | null;
  };
  /** The follower it goes to; null for a member. */
  readonly follower: TripFollowerState | null;
  /** The Georgia counties of each plan, for a follower's email. */
  readonly counties: ReadonlyMap<number, readonly string[]>;
  readonly trip: TripState;
  /** The line that caused it; null when it was taken back or deleted. */
  readonly event: TripEventState | null;
  /** This person did get the `told` or `outage` this one ends. */
  readonly wasTold: boolean;
  /** Whether the recipient muted message notifications for this trip (never silences overdue notices). */
  readonly muted: boolean;
  /** How many non-removed messages from others have `rev > member.seenRev` for the recipient. */
  readonly unreadMessages: number;
  /** Number of uploaded photos still on the trip (for `save_photos` email). */
  readonly photoCount?: number;
  /** Details for `nearby_ask` and `nearby_clear` notices (never contains last name, phone, full tag, trip name, or exact coords). */
  readonly nearby?: NearbyNoticeInfo | null;
}

export interface NearbyNoticeInfo {
  readonly askId: number;
  readonly firstName: string;
  readonly areaLabel: string;
  readonly overdueSince: string;
  readonly vehicleLine: string;
  readonly requesterLabel: string;
  readonly recipientCount: number;
  readonly status: 'open' | 'cleared' | 'stopped';
}

/** What a step of the timer sends, and to whom. */
export function stepNotices(move: DueMove): { readonly toPerson: NoticeKind; readonly toOthers: NoticeKind | null } {
  if (move.step === DUE_STEP.told) return { toPerson: 'late_you', toOthers: 'told' };
  return { toPerson: move.step === DUE_STEP.asked ? 'asked' : 'again', toOthers: move.late ? 'outage' : null };
}

/** Whether a check-in goes to the others' phones: every one, but not "home safe" said again. */
export const worthANotification = (before: TripStatus | null, event: TripEventState): boolean =>
  event.kind !== 'home' || before?.state !== 'home';

/** Whether the others get an email about a check-in: reaching or leaving where they stay, and home safe. */
export function worthAnEmail(trip: TripState, before: TripStatus | null, event: TripEventState): boolean {
  const isStay = (itemId: number | null | undefined): boolean => {
    const item = trip.items.find((i) => i.id === itemId);
    return item !== undefined && isStayKind(item.kind);
  };
  const was = before?.state === 'arrived' ? (before.place?.itemId ?? null) : null;
  switch (event.kind) {
    case 'home':
      return before?.state !== 'home';
    case 'arrived':
      return isStay(event.place?.itemId) && event.place?.itemId !== was;
    case 'leaving':
      return was !== null && isStay(was);
    default:
      return false;
  }
}

/** Who isn't marked home, of those who checked in or gave a time to be home. Nobody is asked about the others. */
export function notHome(trip: TripState): TripPerson[] {
  return trip.members
    .filter((m) => m.status === 'going')
    .filter((m) => {
      const status = statusIn(trip, m.user.id);
      return status === null ? m.homeBy !== null : !isBack(status.state);
    })
    .map((m) => m.user);
}

/** Whether this way of telling them still works, and they want to hear this by it. */
function isWanted(facts: NoticeFacts): boolean {
  const { notice, to, follower } = facts;
  if (notice.kind === 'message') return notice.channel === 'push' && to.device !== null && !facts.muted;
  if (notice.kind === 'nearby_ask' || notice.kind === 'nearby_clear') {
    if (notice.channel === 'push') return to.device !== null;
    return !to.hasPhone;
  }
  const optional = OPTIONAL.has(notice.kind);
  if (notice.channel === 'push') return to.device !== null && (to.wantsCheckIns || !optional);
  if (follower?.emailsStopped === true) return false;
  return !optional || (to.wantsEmails && !(notice.kind === 'check_in' && to.hasPhone));
}

/** Whether a notice is still true, and still for this person. */
export function noticeStands(facts: NoticeFacts): boolean {
  const { notice, trip, event, follower } = facts;
  if (!facts.to.usable) return false;
  if (notice.kind === 'nearby_ask') {
    return isWanted(facts) && facts.nearby?.status === 'open';
  }
  if (notice.kind === 'nearby_clear') {
    return isWanted(facts) && facts.nearby !== undefined && facts.nearby !== null && facts.nearby.status !== 'open';
  }
  if (!goingMember(trip, notice.toId)) return false;
  if (notice.followerId !== null && (!follower || !stillFollows(trip, follower))) return false;
  if (!isWanted(facts)) return false;
  if (notice.kind === 'following') return follower !== null;
  if (notice.kind === 'not_home') return trip.endedAt === null && notHome(trip).length > 0;
  if (notice.kind === 'save_photos') return trip.endedAt !== null && (facts.photoCount ?? trip.photoCount ?? 0) > 0;
  if (notice.aboutId === null) return false;
  if (notice.kind === 'sighting') return event?.kind === 'sighting' && !event.removed;
  const due = dueIn(trip, notice.aboutId);
  // Whoever was told hears that it is over, also when the person then left the trip or is being asked about a new time.
  // Not once the others are told of that one too: "is OK" after it would be wrong.
  if (notice.kind === 'clear') {
    return facts.wasTold && event !== null && due?.nonce !== notice.nonce && due?.step !== DUE_STEP.told;
  }
  if (!goingMember(trip, notice.aboutId)) return false;
  const asking = due?.nonce === notice.nonce ? due.step : DUE_STEP.waiting;
  const status = statusIn(trip, notice.aboutId);
  switch (notice.kind) {
    case 'asked':
      return asking === DUE_STEP.asked;
    case 'again':
      return asking === DUE_STEP.overdue;
    case 'late_you':
    case 'told':
      return asking === DUE_STEP.told;
    case 'outage':
      return asking === DUE_STEP.asked || asking === DUE_STEP.overdue;
    case 'marked':
      return event !== null && status?.latest.id === event.id && (event.byPhone || status.heard !== null);
    case 'check_in':
      return event !== null && status?.latest.id === event.id;
    case 'phone_home':
      return event !== null && status?.latest.id === event.id && !isBack(status.state);
    case 'phone_wrong':
      return event !== null && !isBack(status?.state ?? null);
    case 'message': {
      const recipient = goingMember(trip, notice.toId);
      return (
        notice.channel === 'push' &&
        recipient !== null &&
        !facts.muted &&
        event?.kind === 'message' &&
        event.rev > recipient.seenRev &&
        facts.unreadMessages > 0
      );
    }
  }
}

const RETRY_MINUTES = [1, 5, 15];
const GIVE_UP_MS = 24 * 60 * 60_000;

/** When to try a failed notice again: after 1, 5 and 15 minutes, then hourly for a day; null gives up. */
export function retryNoticeAt(failures: number, createdAt: string, now: Date): string | null {
  if (now.getTime() - Date.parse(createdAt) >= GIVE_UP_MS) return null;
  return new Date(now.getTime() + (RETRY_MINUTES[failures - 1] ?? 60) * 60_000).toISOString();
}

/** Days after the last day that a reminder goes: three in a row, then weekly for two months. */
const REMINDER_WEEKS = 8;

/**
 * Whether today is a day to remind the maker, and those home already, of who isn't marked home. `lastDay` is the last day
 * of anyone on the trip.
 */
export function remindsToday(lastDay: string, today: string): boolean {
  if (today <= lastDay) return false;
  const after = dayCount(lastDay, today) - 1;
  return after <= 3 || (after <= 3 + REMINDER_WEEKS * 7 && (after - 3) % 7 === 0);
}

/** The first and last `lastDay` a reminder can go for today, so that the store looks only there. */
export const reminderWindow = (today: string): { readonly from: string; readonly to: string } => ({
  from: addDays(today, -(3 + REMINDER_WEEKS * 7)),
  to: addDays(today, -1),
});

/** Reminders are written in the night and go out at 9 in the morning. */
export const reminderAt = (today: string): string => easternMoment(today, 9 * 60).toISOString();

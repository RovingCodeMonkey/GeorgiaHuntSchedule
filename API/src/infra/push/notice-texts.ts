/**
 * The words of a trip's notices on a phone (`domain/trip-notices.ts`), written as each goes out. They show on a locked screen,
 * so they are short, use first names, and never hold coordinates, a phone number or a tag. Every place in one is as its
 * reader may see it (`visibleTrip`, `followedTrip`). The emails are `infra/mail/trip-notices.ts`'s.
 */
import { linkKeys } from '../../domain/link-keys.js';
import type { PushMessage } from '../../domain/push.js';
import type { TripDueState } from '../../domain/trip-due.js';
import { firstName, heardLateAt, isBack, placeWords, sayerName, tripClock } from '../../domain/trip-events.js';
import type { TripLine } from '../../domain/trip-events.js';
import { followedTrip, isAlone } from '../../domain/trip-followers.js';
import type { NoticeFacts } from '../../domain/trip-notices.js';
import { dueIn, goingMember, visibleLog, visibleTrip, type VisibleStatus } from '../../domain/trips.js';
import { checkInSubject, dueWhere, lastHeard, phoneHomeWords } from '../mail/notice-words.js';
import { oneLine } from '../mail/templates.js';

const HOUR = 60 * 60;
/** A phone shows two or three lines, and a push service carries 4 KB. */
const MAX_TITLE = 100;
const MAX_BODY = 240;

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

type Words = Pick<PushMessage, 'title' | 'body'> & Partial<Pick<PushMessage, 'question' | 'urgent' | 'keepSeconds'>>;

/** Null when there is nothing left to say (its person is gone since `noticeStands` looked). */
export function noticeTexts(
  auth: Parameters<typeof linkKeys>[0],
): (facts: NoticeFacts, now: Date) => PushMessage | null {
  const keys = linkKeys(auth);
  const answerKey = (dueId: number, nonce: string): string => keys.sign('answer', dueId, nonce);
  return (facts, now) => {
    const { notice, trip } = facts;
    const words = notice.followerId === null ? memberWords(facts, answerKey, now) : followerWords(facts, now);
    if (!words) return null;
    // One notification for each person: a newer word about them takes the place of the one before it.
    const about =
      notice.followerId !== null
        ? `f${String(notice.followerId)}`
        : notice.aboutId === notice.toId
          ? 'you'
          : String(notice.aboutId);
    return {
      question: null,
      urgent: true,
      keepSeconds: 24 * HOUR,
      ...words,
      title: cut(words.title, MAX_TITLE),
      body: cut(words.body, MAX_BODY),
      tag: `trip-${String(trip.id)}-${about}`,
      path: `/trips/${String(trip.id)}`,
    };
  };
}

function memberWords(
  { notice, trip, event }: NoticeFacts,
  answerKey: (dueId: number, nonce: string) => string,
  now: Date,
): Words | null {
  const viewer = { userId: notice.toId };
  const view = visibleTrip(trip, viewer);
  if (!view || notice.aboutId === null) return null;
  const about = goingMember(trip, notice.aboutId)?.user ?? (notice.kind === 'clear' ? event?.about : undefined);
  const due = dueIn(trip, notice.aboutId);
  if (!about) return null;
  const first = firstName(oneLine(about.name));
  const [line] = event ? visibleLog(trip, [event], viewer, -1).events : [];

  switch (notice.kind) {
    case 'asked':
    case 'again':
    case 'late_you': {
      const { question } = view;
      if (!question || !due) return null;
      const home = question.due.what === 'home';
      const alone = isAlone(trip, about.id);
      const said = `You said ${tripClock(question.due.at, now)}.`;
      const next = question.nextAt === null ? null : tripClock(question.nextAt, now);
      return {
        ...(notice.kind === 'asked'
          ? { title: `Are you ${dueWhere(question.due.what, question.place)}?`, body: `${said} Tap to check in.` }
          : notice.kind === 'again'
            ? {
                title: 'You’re overdue. Are you OK?',
                body:
                  alone || next === null ? `${said} Tap to check in.` : `Check in, or we tell the others at ${next}.`,
              }
            : {
                title: 'You’re 3 hours overdue. Are you OK?',
                body: alone ? `${said} Tap to check in.` : 'We told the others. Check in, and we tell them you’re OK.',
              }),
        question: {
          key: answerKey(due.id, due.nonce),
          buttons: [
            { answer: 'back', label: home ? 'I’m home' : 'I’m back' },
            { answer: 'later', label: '1 more hour' },
          ],
        },
        // The next one says more, so a phone that was off needs only that.
        keepSeconds: notice.kind === 'asked' ? HOUR : notice.kind === 'again' ? 2 * HOUR : 24 * HOUR,
      };
    }
    case 'told':
      return lateWords(
        first,
        view.now.find((s) => s.userId === about.id),
        now,
      );
    case 'outage':
      return due && outageWords(first, due.at, now);
    case 'marked': {
      if (!line) return null;
      if (line.byPhone) {
        return {
          title: isAlone(trip, about.id)
            ? 'We marked you home safe. Not home?'
            : 'We told everyone you’re home. Not home?',
          body: `Your phone got home at ${tripClock(line.at, now)}. If you didn’t, open the trip and tap “I’m not home”.`,
        };
      }
      const by = oneLine(sayerName(line));
      const home = line.kind === 'home';
      return {
        title: `${by} says you’re ${home ? 'home safe' : 'OK'}`,
        body: home
          ? 'Not home? Check in, and the trip shows where you really are.'
          : line.backBy === null
            ? 'If that isn’t right, check in.'
            : `We ask you again at ${tripClock(line.backBy, now)}. If that isn’t right, check in.`,
      };
    }
    case 'clear':
    case 'check_in':
      return line && event ? checkInWords(first, line, event, notice.kind === 'clear', now, oneLine(trip.name)) : null;
    case 'phone_home':
      if (notice.toId !== about.id) return phoneHomeNotice(first, due, now);
      if (notice.nonce === null) {
        return {
          title: 'Are you home?',
          body: 'Your phone got home, but you left only a short while ago. If you’re home, tap to check in.',
          keepSeconds: HOUR,
        };
      }
      return (
        due && {
          title: 'Your phone got home. Are you OK?',
          body: 'The others still think you’re overdue. Check in, and we tell them you’re OK.',
          // "I’m home" answers only a question about home.
          question:
            due.what === 'home'
              ? { key: answerKey(due.id, due.nonce), buttons: [{ answer: 'back', label: 'I’m home' }] }
              : null,
        }
      );
    case 'phone_wrong':
      return phoneWrongNotice(first);
    // Emails only (`noticeChannels`).
    case 'not_home':
    case 'following':
      return null;
  }
}

/** To a friend who follows someone from home: only what `followedTrip` shows them, so not the trip's name. */
function followerWords({ notice, trip, follower, event, counties }: NoticeFacts, now: Date): Words | null {
  const followed = follower && followedTrip(trip, follower, { events: event ? [event] : [], counties }, now);
  if (!followed) return null;
  const first = firstName(oneLine(followed.person));
  switch (notice.kind) {
    case 'told':
      return lateWords(first, followed.status, now);
    case 'outage': {
      const due = dueIn(trip, follower.userId);
      return due && outageWords(first, due.at, now);
    }
    case 'clear':
    case 'check_in': {
      const [line] = followed.lines;
      return line && event ? checkInWords(first, line, event, notice.kind === 'clear', now) : null;
    }
    case 'phone_home':
      return phoneHomeNotice(first, dueIn(trip, follower.userId), now);
    case 'phone_wrong':
      return phoneWrongNotice(first);
    default:
      return null;
  }
}

/** To whoever was told that they are overdue. */
const phoneHomeNotice = (first: string, due: TripDueState | null, now: Date): Words | null =>
  due === null || due.phoneHomeAt === null
    ? null
    : {
        title: `${first}’s phone got home`,
        body: `At ${tripClock(due.phoneHomeAt, now)}, but nobody has heard from ${first}. Call or text ${first} to be sure.`,
      };

const phoneWrongNotice = (first: string): Words => ({
  title: `${first} isn’t home yet`,
  body: `${first}’s phone said so too early.`,
});

function checkInWords(
  first: string,
  line: TripLine,
  event: Pick<NonNullable<NoticeFacts['event']>, 'about' | 'by' | 'at' | 'createdAt' | 'byPhone'>,
  clear: boolean,
  now: Date,
  tripName?: string,
): Words {
  const said = tripClock(event.at, now);
  const backBy = line.backBy === null || isBack(line.kind) ? null : line.backBy;
  const parts = [
    ...(backBy === null ? [] : [`Expected by ${tripClock(backBy, now)}`]),
    ...(event.by?.id !== event.about.id ? [`${oneLine(sayerName(line))} said so at ${said}`] : []),
    ...(event.byPhone ? [`Noticed by ${first}’s phone at ${said}`] : []),
    ...(heardLateAt(event) === null ? [] : [`Checked in at ${said}, without signal`]),
    ...(tripName === undefined ? [] : [tripName]),
  ];
  return {
    title: checkInSubject(first, line, clear),
    body: parts.length === 0 ? `At ${said}` : parts.join(' · '),
    // Someone who was told that they are overdue is waiting for this one.
    ...(clear ? {} : { urgent: false, keepSeconds: 12 * HOUR }),
  };
}

function lateWords(first: string, status: Omit<VisibleStatus, 'userId'> | null | undefined, now: Date): Words | null {
  if (!status?.late) return null;
  const vehicle = status.vehicle ? ` The vehicle is at ${placeWords(status.vehicle.place)}.` : '';
  const { phoneHomeAt } = status.late;
  const heard =
    phoneHomeAt === null ? `${lastHeard(first, status, now)}${vehicle}` : phoneHomeWords(first, phoneHomeAt, now);
  return {
    title: `${first} is 3 hours overdue`,
    body: `Can you check on ${first}? ${heard}`,
  };
}

const outageWords = (first: string, due: string, now: Date): Words => ({
  title: `${first} is overdue, and this site was down`,
  body: `Expected by ${tripClock(due, now)}. Call or text ${first}, and call 911 if you think something is wrong.`,
});

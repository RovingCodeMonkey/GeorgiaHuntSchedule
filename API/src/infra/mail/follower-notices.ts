/**
 * The emails to someone who follows a member of a trip from home. They hold only what that follower may see
 * (`followedTrip`): no other member's name, no name of the trip, and never coordinates or the vehicle's tag, because an email
 * gets forwarded. Each one stops the rest in a tap.
 */
import type { MailMessage } from '../../domain/mail.js';
import { firstName, isBack, tripClock, tripSentence } from '../../domain/trip-events.js';
import { followedTrip } from '../../domain/trip-followers.js';
import type { NoticeFacts } from '../../domain/trip-notices.js';
import { dueIn } from '../../domain/trips.js';
import {
  checkInSubject,
  dayWords,
  HEADERS,
  lateLines,
  outageLines,
  phoneWrongLines,
  saidAtLines,
} from './notice-words.js';
import { message, oneLine } from './templates.js';
import type { NoticeLinks } from './trip-notices.js';

/** Null when there is nothing left to say, or the follower may not look any more. */
export function followerNoticeEmail(facts: NoticeFacts, links: NoticeLinks, now: Date): MailMessage | null {
  const { notice, trip, follower, event, counties } = facts;
  if (!follower) return null;
  const followed = followedTrip(trip, follower, { events: event ? [event] : [], counties }, now);
  if (!followed) return null;
  const full = oneLine(followed.person);
  const first = firstName(full);
  const email = (subject: string, lines: readonly string[], label = `See ${first}’s trip`): MailMessage => ({
    ...message(
      facts.to.email,
      subject,
      lines,
      { label, url: links.follow(follower.id, follower.nonce) },
      {
        text: `${full} asked us to email you about this trip.`,
        action: { label: 'Stop these emails', url: links.stopEmails(follower.id, follower.nonce) },
      },
    ),
    headers: {
      ...HEADERS,
      // One tap in the reader's own mail program (RFC 8058).
      'List-Unsubscribe': `<${links.unsubscribe(follower.id, follower.nonce)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });

  switch (notice.kind) {
    case 'following': {
      const dates =
        followed.from === followed.to
          ? `on ${dayWords(followed.from)}`
          : `from ${dayWords(followed.from)} to ${dayWords(followed.to)}`;
      return email(`Follow ${full}’s trip`, [
        `${full} is going on a trip ${dates}, and asked us to email you about it.`,
        `The page shows where ${first} plans to be, and each check-in. You don’t need an account.`,
        `We’ll email you when ${first} gets to where they’re staying, heads home, gets home, or is overdue.`,
        'Anyone who has this link can open the page, so don’t pass this email on.',
      ]);
    }
    case 'told': {
      const { status } = followed;
      if (!status?.late) return null;
      return email(
        `${full} is 3 hours overdue`,
        lateLines(first, status, status.late, now),
        `See where ${first} was last`,
      );
    }
    case 'outage': {
      const due = dueIn(trip, follower.userId);
      if (!due) return null;
      return email(`${full} is overdue, and this site was down`, outageLines(first, due, followed.contact, now));
    }
    case 'clear':
    case 'check_in': {
      const [line] = followed.lines;
      if (!line || !event) return null;
      return email(checkInSubject(full, line, notice.kind === 'clear'), [
        tripSentence(line, (iso) => tripClock(iso, now)) ?? '',
        ...saidAtLines(line, event.createdAt, now),
        isBack(line.kind)
          ? `That’s the last email about this trip, unless ${first} checks in again.`
          : `We’ll email you again when ${first} heads home, gets home, or is overdue.`,
      ]);
    }
    case 'phone_wrong':
      return email(`${full} isn’t home yet`, phoneWrongLines(first));
    case 'sighting': {
      const [line] = followed.lines;
      if (!line) return null;
      return email(`Possible sighting of ${first}`, [
        tripSentence(line, (iso) => tripClock(iso, now)) ?? `Someone nearby reported a sighting of ${first}.`,
        ...(event?.note ? [`Note: ${oneLine(event.note)}`] : []),
        'This does not end the overdue alarm. Call 911 if you believe something is wrong.',
      ]);
    }
    default:
      return null;
  }
}

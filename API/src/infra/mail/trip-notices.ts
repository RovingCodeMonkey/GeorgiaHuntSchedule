/**
 * The words of a trip's notices (`domain/trip-notices.ts`), written as each goes out. An email gets forwarded, so it never
 * holds coordinates: a place's name, the phone number, the county, and the trip's page for the rest. Every place in one is
 * as its reader may see it (`visibleTrip`), so a private spot stays one here too.
 */
import { linkKeys } from '../../domain/link-keys.js';
import type { MailMessage } from '../../domain/mail.js';
import { TELL_MS } from '../../domain/trip-due.js';
import {
  countyWords,
  firstName,
  nameList,
  phoneWords,
  placeWords,
  tripClock,
  tripMoment,
  tripSentence,
  type VisiblePlace,
} from '../../domain/trip-events.js';
import type { NoticeFacts } from '../../domain/trip-notices.js';
import { notHome } from '../../domain/trip-notices.js';
import {
  dueIn,
  goingMember,
  memberDates,
  visibleLog,
  visibleTrip,
  type VisibleLate,
  type VisibleQuestion,
  type VisibleStatus,
} from '../../domain/trips.js';
import { message, oneLine } from './templates.js';

export interface NoticeLinks {
  /** A trip's page. */
  trip(tripId: number): string;
  /** The page that answers one question without signing in. */
  answer(dueId: number, nonce: string): string;
}

/** The answer page's key is in the link's fragment, which browsers send to no server and no log. */
export function noticeLinks(auth: Parameters<typeof linkKeys>[0] & { readonly appUrl: string }): NoticeLinks {
  const keys = linkKeys(auth);
  return {
    trip: (tripId) => `${auth.appUrl}/trips/${String(tripId)}`,
    answer: (dueId, nonce) => `${auth.appUrl}/t/answer#${keys.sign('answer', dueId, nonce)}`,
  };
}

const HEADERS = { 'Auto-Submitted': 'auto-generated' };
const HELP = 'If you need help, call 911. This site can’t call for you.';
const TURN_OFF = 'You can turn emails about check-ins off on your account page.';
const NO_TURNING_OFF = 'You get this because you’re on the trip together.';
/** A tap that took longer than this to get here waited for a signal. */
const SLOW_MS = 10 * 60_000;

/** "at Camp, site 14", "home", "back" when nobody said where. */
const dueWhere = (what: 'back' | 'home', place: VisiblePlace | null): string =>
  what === 'home' ? 'home' : place ? `back at ${placeWords(place)}` : 'back';

/** Null when there is nothing left to say (its person is gone since `noticeStands` looked). */
export function tripNoticeEmail(facts: NoticeFacts, links: NoticeLinks, now: Date): MailMessage | null {
  const { notice, trip, to } = facts;
  const viewer = { userId: notice.toId };
  const view = visibleTrip(trip, viewer);
  if (!view) return null;
  const tripLink = links.trip(trip.id);
  const email = (
    subject: string,
    lines: readonly string[],
    link: { label: string; url: string },
    after: string,
  ): MailMessage => ({ ...message(to.email, subject, lines, link, after), headers: HEADERS });

  if (notice.kind === 'not_home') {
    const names = notHome(trip).map((p) => (p.id === notice.toId ? 'you' : oneLine(firstName(p.name))));
    const [only] = names;
    if (only === undefined) return null;
    const ended = trip.members
      .filter((m) => m.status === 'going')
      .map((m) => memberDates(trip, m).to)
      .reduce((a, b) => (a > b ? a : b), trip.to);
    const justYou = names.length === 1 && only === 'you';
    const who = nameList([...names].sort((a, b) => Number(b === 'you') - Number(a === 'you')));
    return email(
      justYou ? 'Are you home?' : names.length === 1 ? `Is ${only} home?` : 'Is everyone home?',
      [
        `“${oneLine(trip.name)}” ended on ${dayWords(ended)}, and ${who} ${names.length > 1 || justYou ? 'haven’t' : 'hasn’t'} checked in as home safe.`,
        justYou
          ? 'Check in as home safe, and the trip is over.'
          : 'If you know that someone is home, open the trip and mark them home safe. If you’re worried about someone, call them, and call 911 if you can’t reach them.',
        'What was said on a trip, and where phones were, is kept until everyone is home.',
      ],
      { label: 'Open the trip', url: tripLink },
      TURN_OFF,
    );
  }

  const member = notice.aboutId === null ? null : goingMember(trip, notice.aboutId);
  const due = notice.aboutId === null ? null : dueIn(trip, notice.aboutId);
  // Someone who left the trip since is still named in the all-clear.
  const about = member?.user ?? (notice.kind === 'clear' ? facts.event?.about : undefined);
  if (!about) return null;
  const full = oneLine(about.name);
  const first = firstName(full);
  const others = trip.members
    .filter((m) => m.status === 'going' && m.user.id !== about.id)
    .map((m) => oneLine(firstName(m.user.name)));

  switch (notice.kind) {
    case 'asked':
    case 'again':
    case 'late_you': {
      const question = view.question;
      if (!question || !due) return null;
      const said = `You said you’d be ${dueWhere(question.due.what, question.place)} by ${tripMoment(question.due.at, now)}, and we haven’t heard from you.`;
      return email(
        questionSubject(notice.kind, question),
        [said, ...whatNext(notice.kind, question, others, now), HELP],
        { label: 'Answer', url: links.answer(due.id, due.nonce) },
        'You don’t need to sign in. This link only answers this question.',
      );
    }
    case 'told': {
      const status = view.now.find((s) => s.userId === about.id);
      if (!status?.late) return null;
      return email(
        `${full} is 3 hours overdue`,
        lateLines(first, status, status.late, now),
        { label: `See where ${first} was last`, url: tripLink },
        NO_TURNING_OFF,
      );
    }
    case 'outage': {
      if (!due) return null;
      const phone = member?.contact.phone ? `: ${phoneWords(member.contact.phone)}` : '';
      const why =
        due.askedAt !== null && due.overdueAt !== null
          ? `We asked ${first} at ${tripClock(due.askedAt, now)} and got no answer, and asked again at ${tripClock(due.overdueAt, now)}. This site was down for part of that time, so you hear this later than you should.`
          : `This site was down and couldn’t check until now, so ${first} has only just been asked.`;
      return email(
        `${full} is overdue, and this site was down`,
        [
          `${first} expected to be ${due.what} by ${tripMoment(due.at, now)}. ${why}`,
          `Call or text ${first}${phone}. If you can’t get through or think something is wrong, call 911.`,
          `We’ll email you again when ${first} checks in, or if we still get no answer.`,
        ],
        { label: 'See the trip', url: tripLink },
        NO_TURNING_OFF,
      );
    }
    case 'clear':
    case 'check_in':
    case 'marked': {
      const [line] = facts.event ? visibleLog(trip, [facts.event], viewer, -1).events : [];
      if (!line) return null;
      const sentence = tripSentence(line, (iso) => tripClock(iso, now)) ?? '';
      const at = `${first} checked in at ${tripMoment(line.at, now)}.`;
      const slow =
        line.by?.id === line.about.id && Date.parse(facts.event?.createdAt ?? line.at) - Date.parse(line.at) > SLOW_MS;
      const signal = slow ? [`${first}’s phone had no signal until now.`] : [];
      if (notice.kind === 'marked') {
        const by = line.by ? oneLine(line.by.name) : 'Someone on the trip';
        const home = line.kind === 'home';
        return email(
          `${firstName(by)} says you’re ${home ? 'home safe' : 'OK'}`,
          home
            ? [
                `${by} marked you home safe at ${tripMoment(line.at, now)}.`,
                'Not home? Check in, and the trip shows where you really are.',
              ]
            : [
                `${by} told the others that you’re OK and still out${line.backBy === null ? '' : `, back by ${tripClock(line.backBy, now)}`}.`,
                line.backBy === null
                  ? 'If that isn’t right, check in.'
                  : 'We ask you again then. If that isn’t right, check in.',
              ],
          { label: home ? 'Check in' : 'Open the trip', url: tripLink },
          NO_TURNING_OFF,
        );
      }
      const byOther = line.by?.id !== line.about.id;
      const subject =
        line.kind === 'home'
          ? `${full} is home safe`
          : line.kind === 'not_going'
            ? `${full} didn’t go`
            : notice.kind === 'clear'
              ? `${full} is OK`
              : line.kind === 'arrived'
                ? `${full} has arrived${line.place ? ` at ${placeWords(line.place)}` : ''}`
                : line.place?.kind === 'home'
                  ? `${full} is heading home`
                  : `${full} is on the way`;
      return email(
        subject,
        [sentence, byOther ? `That was at ${tripMoment(line.at, now)}.` : at, ...signal],
        { label: 'See the trip', url: tripLink },
        notice.kind === 'clear' ? NO_TURNING_OFF : TURN_OFF,
      );
    }
  }
}

function questionSubject(kind: 'asked' | 'again' | 'late_you', question: VisibleQuestion): string {
  if (kind === 'asked') return question.due.what === 'home' ? 'Are you home?' : 'Are you back?';
  return kind === 'again' ? 'You’re overdue. Are you OK?' : 'You’re 3 hours overdue. Are you OK?';
}

function whatNext(
  kind: 'asked' | 'again' | 'late_you',
  question: VisibleQuestion,
  others: readonly string[],
  now: Date,
): string[] {
  const who = nameList(others);
  const next = question.nextAt === null ? '' : tripClock(question.nextAt, now);
  const alone = 'You’re the only one on this trip, so there is nobody for us to tell.';
  if (kind === 'late_you') {
    return [
      others.length === 0
        ? alone
        : `We told ${who}, and the trip shows them where you were last. Answer, and we tell them that you’re OK.`,
    ];
  }
  if (kind === 'again') {
    return [
      `The trip now shows you as overdue. ${others.length === 0 ? alone : `At ${next} we tell ${who}, and show them where you were last.`}`,
    ];
  }
  const tells =
    question.nextAt === null ? '' : tripClock(new Date(Date.parse(question.nextAt) + TELL_MS).toISOString(), now);
  return [
    `If you don’t answer, the trip shows you as overdue at ${next}. ${others.length === 0 ? alone : `At ${tells} we tell ${who}.`}`,
  ];
}

/** What the others need, 3 hours after someone's time. */
function lateLines(first: string, status: VisibleStatus, late: VisibleLate, now: Date): string[] {
  const asked = [late.askedAt, late.overdueAt].flatMap((at) => (at === null ? [] : [tripClock(at, now)]));
  const where = dueWhere(late.due.what, late.place);
  const search = late.search;
  const last = lastHeard(first, status, now);
  const vehicle = status.vehicle ? ` The vehicle is at ${placeWords(status.vehicle.place)}.` : '';
  const number = search?.contact.phone ? `: ${phoneWords(search.contact.phone)}` : '';
  const county = countyWords(search?.counties ?? []);
  const shown = [
    ...(search?.phone ? [`where ${first}’s phone was last`] : []),
    ...(search?.contact.tag ? ['the vehicle’s tag'] : []),
  ];
  return [
    `${first} expected to be ${where} by ${tripMoment(late.due.at, now)} and hasn’t checked in.` +
      (asked.length === 0 ? '' : ` We asked ${first} at ${asked.join(' and ')} and got no answer.`),
    `${last}${vehicle} Phones often have no signal out there, so this may be nothing.`,
    `Call or text ${first} first${number}. If you can’t get through, call 911 and ` +
      (county ? `say it’s for ${county}, Georgia.` : `tell them where ${first} was last.`) +
      ' You don’t have to wait to call.' +
      (shown.length === 0 ? '' : ` The page below shows ${shown.join(', and ')}.`),
    `We’ll email you as soon as ${first} checks in.`,
  ];
}

/** Never "is at": nobody knows where they are now. */
function lastHeard(first: string, status: VisibleStatus, now: Date): string {
  if (status.state === null || status.since === null) return `${first} hasn’t checked in on this trip.`;
  const at = tripClock(status.since, now);
  const by = status.heard
    ? ` ${status.heard.by ? firstName(oneLine(status.heard.by.name)) : 'Someone'} heard from ${first} at ${tripClock(status.heard.at, now)}.`
    : '';
  if (status.state === 'out') return by.trim() || `Last heard from at ${at}.`;
  if (!status.place) return `Last heard from at ${at}.${by}`;
  const area = status.place.kind !== 'private' && status.place.area ? ` in ${status.place.area}` : '';
  const place = `${placeWords(status.place)}${area}`;
  return status.state === 'leaving'
    ? `Last heard from at ${at}, ${status.place.kind === 'home' ? 'heading home' : `heading to ${place}`}.${by}`
    : `Last heard from at ${place} at ${at}.${by}`;
}

/** "Tue, Dec 29" for an ISO day. */
const dayWords = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

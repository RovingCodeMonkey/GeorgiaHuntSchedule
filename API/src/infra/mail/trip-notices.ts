/**
 * The words of a trip's notices (`domain/trip-notices.ts`), written as each goes out. An email gets forwarded, so it never
 * holds coordinates: a place's name, the phone number, the county, and the trip's page for the rest. Every place in one is
 * as its reader may see it (`visibleTrip`), so a private spot stays one here too. Those to people following from home are
 * `follower-notices.ts`'s.
 */
import { linkKeys } from '../../domain/link-keys.js';
import type { MailMessage } from '../../domain/mail.js';
import { TELL_MS } from '../../domain/trip-due.js';
import {
  TRIP_LOG_KEPT_DAYS,
  firstName,
  nameList,
  sayerName,
  tripClock,
  tripMoment,
  tripSentence,
} from '../../domain/trip-events.js';
import { followersTold, isAlone } from '../../domain/trip-followers.js';
import type { NoticeFacts } from '../../domain/trip-notices.js';
import { notHome } from '../../domain/trip-notices.js';
import { dueIn, goingMember, memberDates, visibleLog, visibleTrip, type VisibleQuestion } from '../../domain/trips.js';
import { followerNoticeEmail } from './follower-notices.js';
import {
  checkInSubject,
  dayWords,
  dueWhere,
  HEADERS,
  lateLines,
  outageLines,
  phoneWrongLines,
  saidAtLines,
} from './notice-words.js';
import { message, oneLine } from './templates.js';

export interface NoticeLinks {
  /** A trip's page. */
  trip(tripId: number): string;
  /** The page that answers one question without signing in. */
  answer(dueId: number, nonce: string): string;
  /** A follower's page. */
  follow(followerId: number, nonce: string): string;
  /** The page for an opted-in nearby hunter to answer a "Have you seen ...?" ask. */
  seen(askId: number): string;
  /** The page with the button that stops a follower's emails. */
  stopEmails(followerId: number, nonce: string): string;
  /** The same for their mail program, which posts to it by itself. */
  unsubscribe(followerId: number, nonce: string): string;
}

/** A page's key is in the link's fragment, which browsers send to no server and no log. A mail program can't do that. */
export function noticeLinks(auth: Parameters<typeof linkKeys>[0] & { readonly appUrl: string }): NoticeLinks {
  const keys = linkKeys(auth);
  return {
    trip: (tripId) => `${auth.appUrl}/trips/${String(tripId)}`,
    answer: (dueId, nonce) => `${auth.appUrl}/t/answer#${keys.sign('answer', dueId, nonce)}`,
    follow: (id, nonce) => `${auth.appUrl}/t#${keys.sign('follow', id, nonce)}`,
    seen: (askId) => `${auth.appUrl}/trips/seen/${String(askId)}`,
    stopEmails: (id, nonce) => `${auth.appUrl}/t/stop#${keys.sign('stop', id, nonce)}`,
    unsubscribe: (id, nonce) => `${auth.appUrl}/api/follow/unsubscribe?key=${keys.sign('stop', id, nonce)}`,
  };
}

const HELP = 'If you need help, call 911. This site can’t call for you.';
const TURN_OFF = 'You can turn emails about check-ins off on your account page.';
const NO_TURNING_OFF = 'You get this because you’re on the trip together.';

/** Null when there is nothing left to say (its person is gone since `noticeStands` looked). */
export function tripNoticeEmail(facts: NoticeFacts, links: NoticeLinks, now: Date): MailMessage | null {
  const { notice, trip, to } = facts;
  const email = (
    subject: string,
    lines: readonly string[],
    link: { label: string; url: string },
    after: string,
  ): MailMessage => ({ ...message(to.email, subject, lines, link, after), headers: HEADERS });

  // Nearby asks never reveal trip name, last name, phone, full tag, other members, or exact coordinates.
  if (notice.kind === 'nearby_ask' || notice.kind === 'nearby_clear') {
    const info = facts.nearby;
    if (!info) return null;
    const first = oneLine(info.firstName);
    const area = oneLine(info.areaLabel);
    if (notice.kind === 'nearby_clear') {
      return email(
        info.status === 'stopped' ? `Update: request about ${first} was stopped` : `All clear: ${first} is safe`,
        [
          info.status === 'stopped'
            ? `The request asking nearby hunters about ${first} near ${area} has been stopped.`
            : `${first} has checked in as safe, or their group has ended the request near ${area}.`,
          'Thank you for keeping an eye out.',
        ],
        { label: 'View update', url: links.seen(info.askId) },
        'You received this because you opted in to nearby safety requests on your account page.',
      );
    }
    const vehicle = info.vehicleLine ? [`Vehicle: ${oneLine(info.vehicleLine)}`] : [];
    return email(
      `Have you seen ${first}? (${area})`,
      [
        `${oneLine(info.requesterLabel)} is asking opted-in hunters near ${area} if anyone has seen ${first}, who is overdue since ${tripMoment(info.overdueSince, now)}.`,
        ...vehicle,
        'Open the link below to report if you saw them or their vehicle, or to report this request if anything looks wrong.',
        HELP,
      ],
      { label: 'Answer request', url: links.seen(info.askId) },
      'You received this because you opted in to nearby safety requests on your account page.',
    );
  }

  if (notice.followerId !== null) return followerNoticeEmail(facts, links, now);
  const viewer = { userId: notice.toId };
  const view = visibleTrip(trip, viewer);
  if (!view) return null;
  const tripLink = links.trip(trip.id);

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

  if (notice.kind === 'save_photos') {
    if (trip.endedAt === null || (facts.photoCount ?? trip.photoCount ?? 0) === 0) return null;
    const deleteOn = new Date(Date.parse(trip.endedAt) + TRIP_LOG_KEPT_DAYS * 24 * 60 * 60_000)
      .toISOString()
      .slice(0, 10);
    return email(
      `Save your photos from ${oneLine(trip.name)}`,
      [
        `Messages and photos from “${oneLine(trip.name)}” will be deleted on ${dayWords(deleteOn)} (90 days after everyone got home).`,
        'Open the trip to download them as a ZIP file before they are removed.',
      ],
      { label: 'Save photos', url: `${tripLink}?tab=messages&save=photos` },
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

  switch (notice.kind) {
    case 'asked':
    case 'again':
    case 'late_you': {
      const question = view.question;
      if (!question || !due) return null;
      // Theirs alone to know: the question goes to nobody else.
      const told = [
        ...trip.members
          .filter((m) => m.status === 'going' && m.user.id !== about.id)
          .map((m) => firstName(oneLine(m.user.name))),
        ...followersTold(trip, about.id).map((f) => (f.friend ? firstName(oneLine(f.name)) : oneLine(f.name))),
      ];
      const said = `You said you’d be ${dueWhere(question.due.what, question.place)} by ${tripMoment(question.due.at, now)}, and we haven’t heard from you.`;
      return email(
        questionSubject(notice.kind, question),
        [said, ...whatNext(notice.kind, question, told, now), HELP],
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
    case 'outage':
      if (!due) return null;
      return email(
        `${full} is overdue, and this site was down`,
        outageLines(first, due, member?.contact ?? null, now),
        { label: 'See the trip', url: tripLink },
        NO_TURNING_OFF,
      );
    case 'clear':
    case 'check_in':
    case 'marked': {
      const [line] = facts.event ? visibleLog(trip, [facts.event], viewer, -1).events : [];
      if (!line) return null;
      if (notice.kind === 'marked' && line.byPhone) {
        return email(
          isAlone(trip, about.id) ? 'We marked you home safe. Not home?' : 'We told everyone you’re home. Not home?',
          [
            `Your phone got home at ${tripMoment(line.at, now)}, so we marked you home safe.`,
            'If you’re home, there is nothing to do. If you aren’t, open the trip and tap “I’m not home”.',
          ],
          { label: 'Open the trip', url: tripLink },
          'You get this because your phone checks in for you. You can turn that off on your account page.',
        );
      }
      if (notice.kind === 'marked') {
        const by = oneLine(line.follower?.name ?? line.by?.name ?? sayerName(line));
        const home = line.kind === 'home';
        return email(
          `${line.by ? firstName(by) : by} says you’re ${home ? 'home safe' : 'OK'}`,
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
      return email(
        checkInSubject(full, line, notice.kind === 'clear'),
        [
          tripSentence(line, (iso) => tripClock(iso, now)) ?? '',
          ...saidAtLines(line, facts.event?.createdAt ?? line.at, now),
        ],
        { label: 'See the trip', url: tripLink },
        notice.kind === 'clear' ? NO_TURNING_OFF : TURN_OFF,
      );
    }
    case 'phone_home':
      return email(
        'Are you home?',
        [
          'Your phone got home, but you left only a short while ago, so we didn’t mark you home safe.',
          'If you’re home, check in. If you aren’t, there is nothing to do.',
        ],
        { label: 'Check in', url: tripLink },
        'You get this because your phone checks in for you. You can turn that off on your account page.',
      );
    case 'phone_wrong':
      return email(
        `${full} isn’t home yet`,
        phoneWrongLines(first),
        { label: 'See the trip', url: tripLink },
        NO_TURNING_OFF,
      );
    case 'sighting': {
      const [line] = facts.event ? visibleLog(trip, [facts.event], viewer, -1).events : [];
      if (!line) return null;
      return email(
        `Possible sighting of ${first}`,
        [
          tripSentence(line, (iso) => tripClock(iso, now)) ?? `Someone nearby reported a sighting of ${first}.`,
          ...(line.note ? [`Note: ${oneLine(line.note)}`] : []),
          'This does not end the overdue alarm. Call 911 if you believe something is wrong.',
        ],
        { label: 'Open the trip', url: tripLink },
        NO_TURNING_OFF,
      );
    }
    // Only ever to a follower, or push-only.
    case 'following':
    case 'message':
      return null;
  }
}

function questionSubject(kind: 'asked' | 'again' | 'late_you', question: VisibleQuestion): string {
  if (kind === 'asked') return question.due.what === 'home' ? 'Are you home?' : 'Are you back?';
  return kind === 'again' ? 'You’re overdue. Are you OK?' : 'You’re 3 hours overdue. Are you OK?';
}

/** `told`: who hears it if they don't answer, on the trip and at home. */
function whatNext(
  kind: 'asked' | 'again' | 'late_you',
  question: VisibleQuestion,
  told: readonly string[],
  now: Date,
): string[] {
  const who = nameList(told);
  const next = question.nextAt === null ? '' : tripClock(question.nextAt, now);
  const alone = 'You’re the only one on this trip, so there is nobody for us to tell.';
  if (kind === 'late_you') {
    return [
      told.length === 0
        ? alone
        : `We told ${who}, and the trip shows them where you were last. Answer, and we tell them that you’re OK.`,
    ];
  }
  if (kind === 'again') {
    return [
      `The trip now shows you as overdue. ${told.length === 0 ? alone : `At ${next} we tell ${who}, and show them where you were last.`}`,
    ];
  }
  const tells =
    question.nextAt === null ? '' : tripClock(new Date(Date.parse(question.nextAt) + TELL_MS).toISOString(), now);
  return [
    `If you don’t answer, the trip shows you as overdue at ${next}. ${told.length === 0 ? alone : `At ${tells} we tell ${who}.`}`,
  ];
}

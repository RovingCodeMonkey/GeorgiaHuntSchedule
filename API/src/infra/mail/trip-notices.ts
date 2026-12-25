/**
 * The words of a trip's notices (`domain/trip-notices.ts`), written as each goes out. An email gets forwarded, so it never
 * holds coordinates: a place's name, the phone number, the county, and the trip's page for the rest. Every place in one is
 * as its reader may see it (`visibleTrip`), so a private spot stays one here too. Those to people following from home are
 * `follower-notices.ts`'s.
 */
import { linkKeys } from '../../domain/link-keys.js';
import type { MailMessage } from '../../domain/mail.js';
import { TELL_MS } from '../../domain/trip-due.js';
import { firstName, nameList, sayerName, tripClock, tripMoment, tripSentence } from '../../domain/trip-events.js';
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
  phoneHomeLines,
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
  if (notice.followerId !== null) return followerNoticeEmail(facts, links, now);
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
    case 'phone_home': {
      if (notice.toId !== about.id) {
        const at = due?.phoneHomeAt ?? null;
        if (at === null) return null;
        return email(
          `${first}’s phone got home, but not a word from ${first}`,
          phoneHomeLines(first, at, member?.contact ?? null, now),
          { label: `See where ${first} was last`, url: tripLink },
          NO_TURNING_OFF,
        );
      }
      const yours = 'You get this because your phone checks in for you. You can turn that off on your account page.';
      if (notice.nonce === null) {
        return email(
          'Are you home?',
          [
            'Your phone got home, but you left only a short while ago, so we didn’t mark you home safe.',
            'If you’re home, check in. If you aren’t, there is nothing to do.',
          ],
          { label: 'Check in', url: tripLink },
          yours,
        );
      }
      if (!due) return null;
      return email(
        'Your phone got home. Are you OK?',
        [
          'Your phone got home, but the others still think that you’re overdue. A phone can get home without you, so we need to hear it from you.',
          'Answer, and we tell them that you’re OK.',
          HELP,
        ],
        // The answer page can say "home" only when that is what they were asked.
        due.what === 'home'
          ? { label: 'Answer', url: links.answer(due.id, due.nonce) }
          : { label: 'Check in', url: tripLink },
        yours,
      );
    }
    case 'phone_wrong':
      return email(
        `${full} isn’t home yet`,
        phoneWrongLines(first),
        { label: 'See the trip', url: tripLink },
        NO_TURNING_OFF,
      );
    // Only ever to a follower.
    case 'following':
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

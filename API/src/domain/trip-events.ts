/**
 * Check-ins (trips, stage 2): what someone can say, where that leaves them, who sees which part of it, and the words
 * for it. Pure, and shared with the Web (`@ga-hunts/api/trip-events`). `visibleTrip` and `visibleLog` (`trips.ts`) use
 * these, so a place a viewer may not see is only ever "a private spot". Where a phone was isn't here at all: it has its
 * own table, read only for someone three hours overdue (`trip-due.ts`). Plan: docs/history/2026-12-trips-2-check-ins.md.
 */
import { z } from 'zod';
import { decodeSightingMeta, sightingSentence } from './nearby.js';
import { MAX_PHOTOS_PER_MESSAGE, TripPhotoSlotSchema, type TripPhotoState } from './photos.js';

/** What someone says themselves. */
export const CHECK_INS = ['leaving', 'arrived', 'home'] as const;
export type CheckInWhat = (typeof CHECK_INS)[number];

/** The lines that say where someone is: `out` is "Sam is OK", and `not_going` someone who never left. */
export const TRIP_STATES = [...CHECK_INS, 'out', 'not_going'] as const;
export type TripStateKind = (typeof TRIP_STATES)[number];

/** The lines the site writes when someone misses their time (`trip-due.ts`). They change nobody's status. */
export const TRIP_DUE_KINDS = ['asked', 'overdue', 'told'] as const;

/**
 * "I'm not home", to someone's own phone that said so too early (`home-shortcut.ts`). It changes nobody's status either.
 */
export const TRIP_PHONE_KINDS = ['phone_wrong'] as const;

/** Chat messages in the trip's conversation (trips, stage 3). They never change anyone's status or trip end. */
export const TRIP_MESSAGE_KINDS = ['message'] as const;

/** Sightings reported by another group nearby (trips, stage 4). They never end an alarm or change anyone's status. */
export const TRIP_SIGHTING_KINDS = ['sighting'] as const;

/** The kinds of line in a trip's log. A page skips the words for one it doesn't know. */
export const TRIP_EVENT_KINDS = [
  ...TRIP_STATES,
  ...TRIP_DUE_KINDS,
  ...TRIP_PHONE_KINDS,
  ...TRIP_MESSAGE_KINDS,
  ...TRIP_SIGHTING_KINDS,
] as const;
export type TripEventKind = (typeof TRIP_EVENT_KINDS)[number];

/** Home safe, or never left. */
export const isBack = (state: string | null): boolean => state === 'home' || state === 'not_going';

/** Undo in the green message, and what the server allows on top for a slow connection. */
export const CHECK_IN_UNDO_MS = 10_000;
export const CHECK_IN_UNDO_GRACE_MS = 5_000;
/** "I'm not home", when the phone said so by itself (`home-shortcut.ts`): nobody was there to undo it at once. */
export const PHONE_HOME_UNDO_MS = 24 * 60 * 60_000;
/** The phone's place comes in this long after its check-in at most. */
export const PHONE_PLACE_WINDOW_MS = 10 * 60_000;
/** A check-in that took longer than this to get here waited for a signal. */
export const NO_SIGNAL_MS = 10 * 60_000;
/** Phone places go this long after everyone is home safe, so one wrong tap can still be put right. */
export const PHONE_PLACES_KEPT_MS = 60 * 60_000;
/** A phone keeps a trip for when it has no signal from this many days before it until as many after. */
export const PHONE_TRIP_DAYS = 7;
/** The log, the vehicles and how to reach people go this many days after everyone is home safe. */
export const TRIP_LOG_KEPT_DAYS = 90;
/** The furthest ahead someone can say they'll be back. */
export const MAX_BACK_BY_DAYS = 14;
export const MAX_CHECK_IN_NOTE = 300;
/** A place in words: "Behind the church on Hwy 253". */
export const MAX_PLACE_WORDS = 80;
/** Lines about one person on one trip: only a runaway script gets there. "Home safe" is never refused. */
export const MAX_CHECK_INS = 1_000;
/** Trip conversation messages (trips, stage 3). */
export const MAX_MESSAGE_LENGTH = 2_000;
export const MESSAGE_NOTICE_HOLD_MS = 5_000;
export const MAX_MESSAGES_PER_MIN = 30;
export const MESSAGE_GROUP_MS = 5 * 60_000;
export const DEFAULT_LOG_PAGE = 100;
/** Reporting a trip message for staff review (trips, stage 3). */
export const MAX_REPORT_REASON = 500;
export const MAX_REPORTS_PER_HOUR = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------

const Moment = z.iso.datetime({ offset: true }).transform((v) => new Date(v).toISOString());
const ClientId = z.string().regex(/^[\w-]{8,64}$/, { error: 'Not an id' });
const Note = z.string().trim().max(MAX_CHECK_IN_NOTE);
const Words = z.string().trim().min(1).max(MAX_PLACE_WORDS);
const ItemId = z.number().int().positive();

/** A plan of the trip, home, or words. */
const WhereSchema = z.union([
  z.strictObject({ item_id: ItemId }),
  z.strictObject({ home: z.literal(true) }),
  z.strictObject({ words: Words }),
]);

/** A parking pin (or any other), where they are now, or somewhere else, in words when they like. */
const VehicleSchema = z.union([
  z.strictObject({ item_id: ItemId }),
  z.strictObject({ here: z.literal(true) }),
  z.strictObject({ elsewhere: z.string().trim().max(MAX_PLACE_WORDS) }),
]);

/** Where the phone was. Only ever in a body, and in no answer before its person is overdue. */
export const PhonePlaceBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  accuracy_m: z.number().nonnegative().max(1_000_000).optional(),
  at: Moment.optional(),
});

/**
 * POST /api/trips/:id/check-ins. `at` is when it was tapped, which can be hours before it arrives; `sent_at` is the phone's
 * own time as it sends it, by which the server puts a wrong clock right (`tappedAt`). `phone`: where the phone was, for a
 * check-in that waited for a signal; else that comes after it (`PUT .../place`).
 */
export const CheckInBodySchema = z
  .object({
    client_id: ClientId,
    what: z.enum(CHECK_INS),
    where: WhereSchema.optional(),
    at: Moment,
    sent_at: Moment.optional(),
    back_by: Moment.optional(),
    vehicle: VehicleSchema.optional(),
    note: Note.optional(),
    phone: PhonePlaceBodySchema.optional(),
  })
  .refine((b) => b.what !== 'arrived' || b.where !== undefined, { error: 'Say where you are' })
  .refine((b) => b.what !== 'arrived' || !(b.where && 'home' in b.where), { error: 'Check in as home safe instead' })
  .refine((b) => b.what !== 'home' || (!b.where && !b.back_by), { error: 'Home safe has no place or time' })
  .refine((b) => b.what === 'arrived' || !b.vehicle, { error: 'Say where your vehicle is when you arrive' })
  .refine((b) => b.what !== 'home' || !b.phone, { error: 'Home safe has no place' });
export type CheckInBody = z.infer<typeof CheckInBodySchema>;

/** POST /api/trips/:id/people/:userId/heard: someone else on the trip heard from them. */
export const HeardBodySchema = z
  .object({ client_id: ClientId, how: z.enum(['out', 'home']), back_by: Moment.optional() })
  .refine((b) => b.how === 'out' || !b.back_by, { error: 'Home safe has no time' });
export type HeardBody = z.infer<typeof HeardBodySchema>;

/** Followers a member can have on one trip. */
export const MAX_FOLLOWERS = 10;
/** Emails to follow a trip one user can have sent in a day. */
export const FOLLOWER_EMAILS_A_DAY = 5;
export const MAX_FOLLOWER_NAME = 40;
/** A follower's link works this many days after everyone is home safe, and then their name and address go. */
export const FOLLOWERS_KEPT_DAYS = 7;

/** POST /api/trips/:id/followers: someone at home by a private link (emailed too, with an address), or a friend. */
export const FollowerBodySchema = z.union([
  z.strictObject({
    name: z.string().trim().min(1, { error: 'Say who it is for' }).max(MAX_FOLLOWER_NAME),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: 'That isn’t an email address' }).max(254))
      .optional(),
  }),
  z.strictObject({ user_id: z.string().trim().min(1).max(100) }),
]);
export type FollowerBody = z.infer<typeof FollowerBodySchema>;

/** What someone the site asks "Are you back?" can answer: back (or home), an hour more, or they never left. */
export const DUE_ANSWERS = ['back', 'later', 'not_going'] as const;
export type DueAnswer = (typeof DUE_ANSWERS)[number];

const DueAnswerFields = { client_id: ClientId, answer: z.enum(DUE_ANSWERS), at: Moment, sent_at: Moment.optional() };

/** POST /api/trips/:id/messages: a chat message (and optional photo slots) in the trip's conversation. */
export const MessageBodySchema = z
  .object({
    client_id: ClientId,
    text: z.string().trim().max(MAX_MESSAGE_LENGTH).default(''),
    photos: z.array(TripPhotoSlotSchema).max(MAX_PHOTOS_PER_MESSAGE).optional(),
    at: Moment,
    sent_at: Moment.optional(),
  })
  .refine((b) => b.text.length > 0 || (b.photos !== undefined && b.photos.length > 0), {
    error: 'Write a message or add a photo',
  });
export type MessageBody = z.infer<typeof MessageBodySchema>;

/** PUT /api/trips/:id/seen: newest `rev` this person has had on screen. Never bumps `trips.rev`. */
export const TripSeenBodySchema = z.object({ rev: z.number().int().min(0) });
export type TripSeenBody = z.infer<typeof TripSeenBodySchema>;

/** POST /api/trips/:id/messages/:eventId/report: reports one message to staff. */
export const ReportMessageBodySchema = z.object({
  reason: z.string().trim().min(1, { error: 'Say why you are reporting this message' }).max(MAX_REPORT_REASON),
});
export type ReportMessageBody = z.infer<typeof ReportMessageBodySchema>;

/** POST /api/trips/:id/due. `at` and `sent_at` as for a check-in: "1 more hour" is an hour from the tap. */
export const DueAnswerBodySchema = z.object(DueAnswerFields);

/** The key in an email's link: it only ever travels in a body. */
const LinkKey = z.string().min(1).max(200);
/** POST /api/answers/look and /api/answers: the same question from its email, without signing in. */
export const LinkKeyBodySchema = z.object({ key: LinkKey });
export const LinkAnswerBodySchema = z.object({ key: LinkKey, ...DueAnswerFields });
/** POST /api/follow/heard and /api/follow/undo: a follower by their link heard from the person, or takes that back. */
export const LinkHeardBodySchema = LinkKeyBodySchema.and(HeardBodySchema);
export const LinkUndoBodySchema = LinkKeyBodySchema.extend({ check_in_id: ItemId });

// ---------------------------------------------------------------------------
// State, as the store loads it
// ---------------------------------------------------------------------------

interface Person {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

/** A place as it was when someone named it (copies: renaming or removing a pin doesn't rewrite the past). */
export interface PlaceState {
  readonly kind: 'plan' | 'home' | 'words' | 'spot';
  /** The plan, while the trip still has it. */
  readonly itemId: number | null;
  readonly name: string;
  readonly area: string | null;
  readonly seenBy: 'trip' | 'followers' | 'me';
  /** Who the plan was for; null when it was for everyone. */
  readonly people: readonly string[] | null;
}

export interface TripEventState {
  readonly id: number;
  readonly about: Person;
  /** Null for the site, a follower, or once the account of whoever said it is gone. */
  readonly by: Person | null;
  /** Someone following from home said it: which one, and their name, both null once their link is off. */
  readonly follower: { readonly id: number | null; readonly name: string | null } | null;
  readonly kind: string;
  /** Their phone said it by itself (`home-shortcut.ts`), without a tap. */
  readonly byPhone: boolean;
  readonly place: PlaceState | null;
  readonly note: string;
  readonly backBy: string | null;
  readonly at: string;
  readonly createdAt: string;
  readonly rev: number;
  /** Taken back: the row stays without its content. */
  readonly removed: boolean;
  /** Attached photos (messages only; empty for removed messages and other kinds). */
  readonly photos?: readonly TripPhotoState[];
}

export interface TripVehicleState {
  readonly userId: string;
  readonly place: PlaceState;
  /** Its exact spot, when there is one. */
  readonly lat: number | null;
  readonly lon: number | null;
  readonly note: string;
  readonly since: string;
}

// ---------------------------------------------------------------------------
// Where someone is
// ---------------------------------------------------------------------------

/**
 * When something was tapped, by the server's clock: `at` moved by how far the phone's clock is off, which is its time as it
 * sent it (`sentAt`) against `now`. Never ahead of `now`. Without this, a phone running slow would put someone's own
 * check-in before "Dale says Sam is home safe", and lose to it.
 */
export function tappedAt(at: string, sentAt: string | null, now: Date): string {
  const off = sentAt === null ? 0 : now.getTime() - Date.parse(sentAt);
  return new Date(Math.min(Date.parse(at) + off, now.getTime())).toISOString();
}

/**
 * When someone's own word got here, if their phone had no signal when they tapped (`NO_SIGNAL_MS`): "Sam's phone had no signal
 * until 8:40 PM". Null for one that came at once, and for what others say.
 */
export function heardLateAt(e: Pick<TripEventState, 'about' | 'by' | 'at' | 'createdAt'>): string | null {
  return e.by?.id === e.about.id && Date.parse(e.createdAt) - Date.parse(e.at) > NO_SIGNAL_MS ? e.createdAt : null;
}

/** Earlier first: by when it was tapped, then by when it arrived. */
export const byTapped = (a: Pick<TripEventState, 'at' | 'id'>, b: Pick<TripEventState, 'at' | 'id'>): number =>
  a.at.localeCompare(b.at) || a.id - b.id;

/** `out`: heard from since they were last home (or before any check-in), so nobody knows where they are. */
export interface TripStatus {
  readonly state: TripStateKind;
  readonly place: PlaceState | null;
  /** Since when they are there, or on the way. */
  readonly since: string;
  readonly backBy: string | null;
  /** The time they gave is for being home, not back at a place. */
  readonly toHome: boolean;
  /** The line of someone else who heard from them, when that is the latest word. */
  readonly heard: TripEventState | null;
  /** The latest word: the line, and so when it was tapped. */
  readonly latest: TripEventState;
}

/**
 * Someone's status from the lines about them: the latest by when it was tapped, so "Leaving camp" arriving late never
 * undoes "Home safe". "Dale says Sam is OK" keeps where Sam was and moves only the time. Null before any check-in.
 */
export function statusOf(events: readonly TripEventState[]): TripStatus | null {
  const known = events.filter((e) => !e.removed && (TRIP_STATES as readonly string[]).includes(e.kind));
  /** Someone else said it. "1 more hour" is the person's own `out`. */
  const other = (e: TripEventState): TripEventState | null => (e.by?.id === e.about.id ? null : e);
  const own = known
    .filter((e) => e.kind !== 'out')
    .sort(byTapped)
    .at(-1);
  const last = known
    .filter((e) => e.kind === 'out')
    .sort(byTapped)
    .at(-1);
  const out = last && (!own || byTapped(own, last) < 0) ? last : null;
  if (own && (!isBack(own.kind) || !out)) {
    const latest = out ?? own;
    return {
      state: own.kind as TripStateKind,
      place: own.place,
      since: own.at,
      backBy: latest.backBy,
      toHome: (latest.place ?? own.place)?.kind === 'home',
      heard: other(latest),
      latest,
    };
  }
  return out
    ? {
        state: 'out',
        place: null,
        since: out.at,
        backBy: out.backBy,
        toHome: out.place?.kind === 'home',
        heard: other(out),
        latest: out,
      }
    : null;
}

/** Checked in, and not home safe yet: they can't leave the trip or be taken off it. */
export const isOut = (status: TripStatus | null): boolean => status !== null && !isBack(status.state);

// ---------------------------------------------------------------------------
// Who sees a place
// ---------------------------------------------------------------------------

/** A place as a viewer may see it. `private`: its area and nothing else. */
export interface VisiblePlace {
  readonly kind: PlaceState['kind'] | 'private';
  readonly itemId: number | null;
  readonly name: string | null;
  readonly area: string | null;
}

/**
 * Whether a viewer may see a place `ownerId` named: as it was then, and as its plan is now (`hiddenNow`), so hiding a pin
 * also hides it in what was said before.
 */
export function canSeePlace(
  place: PlaceState,
  ownerId: string,
  viewerId: string,
  hiddenNow: (itemId: number) => boolean,
): boolean {
  if (viewerId === ownerId) return true;
  if (place.itemId !== null && hiddenNow(place.itemId)) return false;
  return place.people === null || place.seenBy === 'trip' || place.people.includes(viewerId);
}

export function visiblePlace(place: PlaceState, seen: boolean): VisiblePlace {
  return seen
    ? { kind: place.kind, itemId: place.itemId, name: place.name, area: place.area }
    : { kind: 'private', itemId: null, name: null, area: place.area };
}

/** "Food plot stand", "home", "a private spot in Lake Seminole WMA". */
export function placeWords(place: {
  readonly kind: VisiblePlace['kind'];
  readonly name: string | null;
  readonly area: string | null;
}): string {
  if (place.kind === 'home') return 'home';
  if (place.kind === 'private') return place.area ? `a private spot in ${place.area}` : 'a private spot';
  return place.name === null || place.name === '' ? 'somewhere else' : place.name;
}

// ---------------------------------------------------------------------------
// Georgia's clock
// ---------------------------------------------------------------------------

/** Trips always run on Eastern time: near the Chattahoochee a phone can pick up a tower on Central time. */
export const TRIP_ZONE = 'America/New_York';

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TRIP_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const clock = new Intl.DateTimeFormat('en-US', { timeZone: TRIP_ZONE, hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: TRIP_ZONE, weekday: 'short' });
const fullDay = new Intl.DateTimeFormat('en-US', {
  timeZone: TRIP_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

/** The day (ISO) and the minutes since midnight in Georgia. */
export function easternTime(at: Date): { readonly day: string; readonly minutes: number } {
  const p = new Map(parts.formatToParts(at).map((x) => [x.type, x.value]));
  const get = (type: Intl.DateTimeFormatPartTypes): string => p.get(type) ?? '';
  return {
    day: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

/** The moment it is `minutes` past midnight in Georgia on `day`; a time the clock skips in March is an hour later. */
export function easternMoment(day: string, minutes: number): Date {
  const asUtc = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  for (const offset of [4, 5]) {
    const at = new Date(asUtc + offset * 3_600_000);
    const there = easternTime(at);
    if (there.day === day && there.minutes === minutes) return at;
  }
  return new Date(asUtc + 5 * 3_600_000);
}

/** "6:30 PM"; on another day than `now`, "Mon 6:30 PM", and a week or more away "Mon, Jan 4, 6:30 PM". */
export function tripClock(iso: string, now: Date): string {
  const at = new Date(iso);
  // The narrow no-break space some systems put before AM and PM reads as an odd gap.
  const time = clock.format(at).replace(/\u202f/g, ' ');
  const days = Math.abs(Date.parse(easternTime(at).day) - Date.parse(easternTime(now).day)) / DAY_MS;
  if (days === 0) return time;
  return days < 6 ? `${weekday.format(at)} ${time}` : `${fullDay.format(at)}, ${time}`;
}

/** For an email, read on another day than it was sent: "6:30 PM today (Sun, Dec 27)", "6:30 PM on Sat, Dec 26". */
export function tripMoment(iso: string, now: Date): string {
  const at = new Date(iso);
  const time = clock.format(at).replace(/\u202f/g, ' ');
  const today = easternTime(at).day === easternTime(now).day;
  return today ? `${time} today (${fullDay.format(at)})` : `${time} on ${fullDay.format(at)}`;
}

// ---------------------------------------------------------------------------
// When a trip is on
// ---------------------------------------------------------------------------

/** The last day a trip can start and be on already: from noon, tomorrow. */
export function startsBy(now: Date): string {
  const { day, minutes } = easternTime(now);
  return minutes < 12 * 60 ? day : new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/**
 * Whether a trip is on for someone: from noon the day before their first day, or their first check-in, until they are
 * home safe. Someone who never checked in isn't asked for ever: for them it is over after their last day.
 */
export function tripIsOn(
  dates: { readonly from: string; readonly to: string },
  state: TripStateKind | null,
  now: { readonly today: string; readonly startsBy: string },
): boolean {
  if (state !== null) return !isBack(state);
  return dates.from <= now.startsBy && dates.to >= now.today;
}

/** From the evening of their last day, the trip's page asks whether someone is home. */
export function shouldBeHome(lastDay: string, now: Date): boolean {
  const { day, minutes } = easternTime(now);
  return day > lastDay || (day === lastDay && minutes >= 18 * 60);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** "Dale", "Dale and Marcus", "Dale, Marcus and 3 others". */
export function nameList(names: readonly string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${String(names.length - 2)} others`] : [...names];
  const last = shown.pop() ?? '';
  return shown.length === 0 ? last : `${shown.join(', ')} and ${last}`;
}

/** "(404) 555-0142" for a US number; another as it is. */
export function phoneWords(phone: string): string {
  const [, area, first, last] = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone) ?? [];
  return area && first && last ? `(${area}) ${first}-${last}` : phone;
}

/** "Seminole County", "Decatur or Seminole County"; '' for none. */
export function countyWords(counties: readonly string[]): string {
  const [last, ...rest] = [...counties].reverse();
  if (last === undefined) return '';
  return `${rest.length === 0 ? '' : `${rest.reverse().join(', ')} or `}${last} County`;
}

type PlaceLike = Parameters<typeof placeWords>[0];

/** What a line of the log says, as this viewer may read it. */
export interface TripLine {
  readonly kind: string;
  readonly about: { readonly id: string; readonly name: string };
  readonly by: { readonly id: string; readonly name: string } | null;
  /** Said by someone following from home. */
  readonly follower?: { readonly name: string | null } | null;
  /** Their phone noticed it by itself. */
  readonly byPhone?: boolean;
  readonly place: PlaceLike | null;
  /** For leaving: where they were, when they had said so. */
  readonly from: PlaceLike | null;
  readonly backBy: string | null;
}

/** Who said a line, as its sentence names them: "Dale", "Mom" (what the person called their follower), "Someone on the trip". */
export const sayerName = (line: Pick<TripLine, 'by' | 'follower'>): string => {
  if (line.follower) return line.follower.name ?? 'Someone following from home';
  return line.by ? firstName(line.by.name) : 'Someone on the trip';
};

/**
 * The sentence others read: "Sam is leaving Food plot stand, heading to Camp, site 14. Back by 6:30 PM.", "Dale says
 * Sam is home safe." Null for a kind this doesn't know. `time` writes the moment they expect to be back.
 */
export function tripSentence(line: TripLine, time: (iso: string) => string): string | null {
  const name = firstName(line.about.name);
  const says = line.by?.id === line.about.id ? '' : `${sayerName(line)} says `;
  const toHome = line.place?.kind === 'home';
  const back = line.backBy === null ? '' : ` ${toHome ? 'Home' : 'Back'} by ${time(line.backBy)}.`;
  switch (line.kind) {
    case 'leaving': {
      const heading = line.place === null ? '' : toHome ? 'heading home' : `heading to ${placeWords(line.place)}`;
      if (!line.from) return `${name} is ${heading || 'on the way'}.${back}`;
      return `${name} is leaving ${placeWords(line.from)}${heading ? `, ${heading}` : ''}.${back}`;
    }
    case 'arrived':
      return line.place ? `${name} has arrived at ${placeWords(line.place)}.${back}` : `${name} is back.${back}`;
    case 'home':
      return `${says}${name} is home safe${line.byPhone === true ? `, noticed by ${name}’s phone` : ''}.`;
    case 'out':
      return `${says}${name} is OK.${back}`;
    case 'not_going':
      return `${name} didn’t go.`;
    case 'asked':
      return toHome
        ? 'We asked if you’re home.'
        : `We asked if you’re back${line.place ? ` at ${placeWords(line.place)}` : ''}.`;
    case 'overdue': {
      const where = toHome ? ' home' : line.place ? ` at ${placeWords(line.place)}` : ' back';
      return `${name} is overdue.${line.backBy === null ? '' : ` Due${where} by ${time(line.backBy)}.`}`;
    }
    case 'told':
      return `${name} is 3 hours overdue.${line.place ? ` Last heard from at ${placeWords(line.place)}.` : ''}`;
    case 'phone_wrong':
      return `${name} isn’t home yet. ${name}’s phone said so too early.`;
    case 'sighting': {
      const { saw, who } = decodeSightingMeta(line.place?.area ?? null);
      return `${sightingSentence(saw, name, who, line.place?.name ?? '')}.`;
    }
    default:
      return null;
  }
}

/**
 * Check-ins that wait on the phone for a signal, and trips opened from the phone's own copy (pure). A waiting check-in is
 * never called sent: the page shows it as this user's own word, marked as waiting, and says what the others still go by.
 * Plan: docs/history/2026-12-trips-2-check-ins.md, section 8.
 */
import type {
  PublicLandDto,
  TripDto,
  TripEventDto,
  TripNowDto,
  TripPlaceDto,
  TripStatusDto,
  TripSummaryDto,
  TripsResponse,
} from '@ga-hunts/api/rpc';
import {
  easternTime,
  isBack,
  PHONE_TRIP_DAYS,
  placeWords,
  startsBy,
  tripClock,
  tripIsOn,
  type DueAnswer,
} from '@ga-hunts/api/trip-events';
import { planName, statusFor, whereWords } from './checkIn';
import { ownDates } from './plan';
import { isMessage, type CheckInDraft, type WaitingCheckIn } from './waitingItem';

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

type Shown = WaitingCheckIn['shown'];

/** A trip as the phone keeps it. */
export interface SavedTrip {
  /** Whose copy it is: a name to go by, never a session. */
  readonly user: { readonly id: string; readonly name: string };
  readonly trip: TripDto;
  readonly log: readonly TripEventDto[];
  /** The site has older lines than `log`. Missing in copies from before messages. */
  readonly more?: boolean;
  readonly lands: readonly PublicLandDto[];
  /** When the site gave it. */
  readonly at: string;
}

// ---------------------------------------------------------------------------
// What is sent
// ---------------------------------------------------------------------------

/** The place a draft names, as the trip knows it. */
function placeOf(trip: Pick<TripDto, 'plans'>, where: CheckInDraft['where']): TripPlaceDto | null {
  if (where === undefined) return null;
  if ('home' in where) return { kind: 'home', item_id: null, name: 'Home', area: null };
  if ('words' in where) return { kind: 'words', item_id: null, name: where.words, area: null };
  const plan = trip.plans.find((p) => p.id === where.item_id);
  return {
    kind: 'plan',
    item_id: where.item_id,
    name: plan ? planName(plan) : null,
    area: plan?.public_land?.name ?? plan?.hunt?.location_name ?? null,
  };
}

/** What a check-in makes of this user's status. */
export const shownFor = (trip: Pick<TripDto, 'plans'>, draft: CheckInDraft): Shown => ({
  state: draft.what,
  place: placeOf(trip, draft.where),
  back_by: draft.back_by ?? null,
});

/** The same for an answer to the trip's question, tapped at `at`. */
export function shownForAnswer(trip: Pick<TripDto, 'question' | 'now' | 'me'>, answer: DueAnswer, at: string): Shown {
  if (answer === 'not_going') return { state: 'not_going', place: null, back_by: null };
  if (answer === 'back') {
    return trip.question?.what === 'home'
      ? { state: 'home', place: null, back_by: null }
      : { state: 'arrived', place: trip.question?.place ?? null, back_by: null };
  }
  // An hour more: they are where they said they were.
  const now = statusFor(trip, trip.me.user.id);
  return {
    state: now?.state ?? 'out',
    place: now?.place ?? null,
    back_by: new Date(Date.parse(at) + HOUR_MS).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// What the page shows
// ---------------------------------------------------------------------------

/** This user's own waiting ones for a trip that can still go, the first tapped first. */
export const waitingFor = (
  waiting: readonly WaitingCheckIn[],
  trip: Pick<TripDto, 'id'> & { readonly me: { readonly user: { readonly id: string } } },
): WaitingCheckIn[] =>
  waiting
    .filter((w) => w.trip_id === trip.id && w.user_id === trip.me.user.id)
    .sort((a, b) => a.at.localeCompare(b.at));

/** Waiting check-ins (not messages) for this trip, oldest first. */
export const waitingCheckInsFor = (
  waiting: readonly WaitingCheckIn[],
  trip: Pick<TripDto, 'id'> & { readonly me: { readonly user: { readonly id: string } } },
): WaitingCheckIn[] => waitingFor(waiting, trip).filter((w) => !isMessage(w));

/** Waiting chat messages for this trip, oldest first. */
export const waitingMessagesFor = (
  waiting: readonly WaitingCheckIn[],
  trip: Pick<TripDto, 'id'> & { readonly me: { readonly user: { readonly id: string } } },
): WaitingCheckIn[] => waitingFor(waiting, trip).filter(isMessage);

/** "1 check-in and 1 message are waiting to send." */
export function waitingCountsText(checkIns: number, messages: number): string | null {
  const parts = [
    ...(checkIns > 0 ? [`${String(checkIns)} ${checkIns === 1 ? 'check-in' : 'check-ins'}`] : []),
    ...(messages > 0 ? [`${String(messages)} ${messages === 1 ? 'message' : 'messages'}`] : []),
  ];
  if (parts.length === 0) return null;
  const total = checkIns + messages;
  return `${parts.join(' and ')} ${total === 1 ? 'is' : 'are'} waiting to send.`;
}

/**
 * The trip with this user where they last said, although that is still on the phone: the sheet then offers the right next
 * step, and a question that was answered is gone. The others are as the site has them.
 */
export function withWaiting(trip: TripDto, waiting: readonly WaitingCheckIn[]): TripDto {
  const last = waiting.filter((w) => w.refused === null && !isMessage(w)).at(-1);
  const before = statusFor(trip, trip.me.user.id);
  if (!last || (before?.since && before.since > last.at)) return trip;
  const later = 'answer' in last.said && last.said.answer === 'later' && before?.state;
  const mine: TripStatusDto = {
    user_id: trip.me.user.id,
    ...last.shown,
    since: later ? before.since : last.at,
    heard: null,
    received_at: null,
    by_phone: false,
    vehicle: before?.vehicle ?? null,
    late: null,
  };
  return {
    ...trip,
    question: null,
    phone_said_home: null,
    now: [...trip.now.filter((s) => s.user_id !== mine.user_id), mine],
  };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "At Camp, site 14, tapped 6:10 PM", "Home safe, tapped 6:10 PM", "1 more hour, tapped 6:10 PM". */
export function waitingLine(item: WaitingCheckIn, now: Date): string {
  const later = 'answer' in item.said && item.said.answer === 'later';
  const words = later ? '1 more hour' : capital(whereWords(item.shown) ?? 'OK');
  return `${words}, tapped ${tripClock(item.at, now)}`;
}

/**
 * What the others go by until it is through: the time the site still has. "The site still expects you by 6:30 PM and tells the
 * others at 9:30 PM." Null when it expects nobody. `trip`: as the site gave it.
 */
export function stillExpected(trip: TripDto, now: Date): string | null {
  const status = statusFor(trip, trip.me.user.id);
  if (isBack(status?.state ?? null)) return null;
  const ahead = trip.home_by !== null && Date.parse(trip.home_by) > now.getTime() ? trip.home_by : null;
  const by = trip.question?.at ?? status?.back_by ?? ahead;
  if (!by) return null;
  const alone = trip.people.every((p) => p.status !== 'going' || p.user.id === trip.me.user.id);
  const time = tripClock(by, now);
  if (alone && trip.followers.length === 0) return `Until then, the site still expects you by ${time}.`;
  const told = Date.parse(by) + 3 * HOUR_MS;
  return told <= now.getTime()
    ? `Until then, the others may be told that you’re overdue: the site expected you by ${time}.`
    : `Until then, the site still expects you by ${time}, and tells the others at ${tripClock(new Date(told).toISOString(), now)}.`;
}

/** Someone's check-ins on this trip came late, or one still waits: signal is poor there. */
export const poorSignal = (trip: Pick<TripDto, 'now'>, waiting: readonly WaitingCheckIn[]): boolean =>
  waiting.length > 0 || trip.now.some((s) => s.received_at !== null);

// ---------------------------------------------------------------------------
// The copy on the phone
// ---------------------------------------------------------------------------

/** A week after this user's last day of the trip, as that day's midnight in UTC. */
const lastDayKept = (trip: TripDto): number =>
  Date.parse(`${ownDates(trip, trip.me).to}T00:00:00Z`) + PHONE_TRIP_DAYS * DAY_MS;

function stillOut(trip: TripDto): boolean {
  const state = statusFor(trip, trip.me.user.id)?.state ?? null;
  return trip.ended_at === null && state !== null && !isBack(state);
}

/** Whether a copy's time is over: a week after this user's last day, unless they are still out. */
export function copyIsOver(trip: TripDto, now: Date): boolean {
  if (stillOut(trip)) return false;
  return Date.parse(`${easternTime(now).day}T00:00:00Z`) > lastDayKept(trip);
}

/**
 * Until when a message, or a photo, sent now waits for a signal: as long as the copy of its trip, which the Privacy page
 * promises. One written after that waits a day, or a week while its user is still out, as the copy then stays. A check-in has no
 * such time: that someone is safe is worth the wait.
 */
export function messageKeptUntil(trip: TripDto, now: Date): string {
  const atLeast = now.getTime() + (stillOut(trip) ? PHONE_TRIP_DAYS : 1) * DAY_MS;
  return new Date(Math.max(lastDayKept(trip) + DAY_MS, atLeast)).toISOString();
}

/** The trips list from the copies, as the site would give it: these trips and no others. */
export function savedList(saved: readonly SavedTrip[], now: Date): TripsResponse {
  const today = easternTime(now).day;
  const summaries = saved.map(({ trip }) => summaryOf(trip)).sort((a, b) => a.from.localeCompare(b.from));
  return {
    now: summaries.filter((t) => t.from <= today && t.to >= today),
    invites: [],
    coming: summaries.filter((t) => t.from > today),
    past: summaries.filter((t) => t.to < today),
    following: [],
  };
}

function summaryOf(trip: TripDto): TripSummaryDto {
  const people = (status: string): TripSummaryDto['people'] =>
    trip.people.filter((p) => p.status === status).map((p) => p.user);
  return {
    id: trip.id,
    name: trip.name,
    from: trip.from,
    to: trip.to,
    role: trip.me.role,
    status: 'going',
    invited_by: null,
    areas: [...new Set(trip.plans.flatMap((p) => p.hunt?.location_name ?? p.public_land?.name ?? []))],
    people: people('going'),
    waiting: people('invited'),
    hunt_ids: trip.plans.flatMap((p) => (p.hunt ? [p.hunt.id] : [])),
  };
}

/** The trip for the strip, when it is on for this user; else null. */
export function tripNowOf(trip: TripDto, now: Date): TripNowDto | null {
  const dates = ownDates(trip, trip.me);
  const status = statusFor(trip, trip.me.user.id);
  const state = status?.state ?? null;
  if (state === 'home' || state === 'not_going') return null;
  if (!tripIsOn(dates, state, { today: easternTime(now).day, startsBy: startsBy(now) })) return null;
  const { question } = trip;
  return {
    id: trip.id,
    name: trip.name,
    ...dates,
    state,
    place: status?.place ? placeWords(status.place) : null,
    back_by: status?.back_by ?? null,
    question: question && {
      what: question.what,
      at: question.at,
      place: question.place && placeWords(question.place),
      step: question.step,
    },
  };
}

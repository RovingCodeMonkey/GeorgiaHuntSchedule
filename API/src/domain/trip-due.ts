/**
 * When someone on a trip misses the time they gave (trips, stage 2): asked, asked again an hour later, and two hours after
 * that the others are told. Pure. The store writes each step with its log line and notices in one transaction
 * (`infra/db/sqlite/trip-due.ts`), and `services/trips/due-timer.ts` looks for what is due. Nothing here ends an alarm: a
 * tap does, or the person's own phone getting home (`home-shortcut.ts`). Plan: docs/history/2026-12-trips-2-check-ins.md, section 4.
 */
import { isBack, type PlaceState, type TripStatus } from './trip-events.js';

const HOUR_MS = 60 * 60_000;
/** From asking to asking again, and from there to telling the others. */
export const ASK_AGAIN_MS = HOUR_MS;
export const TELL_MS = 2 * HOUR_MS;
/** This long after their time the others should know. A step before that, this late, means that the site was down. */
export const TOLD_AFTER_MS = ASK_AGAIN_MS + TELL_MS;
/** "1 more hour". */
export const LATER_MS = HOUR_MS;

/** How far it is: nothing sent, asked, overdue and asked again, the others told. */
export const DUE_STEP = { waiting: 0, asked: 1, overdue: 2, told: 3 } as const;
export type DueStep = (typeof DUE_STEP)[keyof typeof DUE_STEP];

/** The time someone gave, and what for: back at a place, or home from the trip. */
export interface DueTime {
  readonly what: 'back' | 'home';
  readonly at: string;
}

/** One person's row on one trip while a time of theirs is watched. */
export interface TripDueState extends DueTime {
  readonly id: number;
  readonly userId: string;
  readonly step: DueStep;
  /** When the next step comes; null once the others are told. */
  readonly nextAt: string | null;
  /** When the site learned of this time: a check-in without signal can bring one that is long over. */
  readonly setAt: string;
  /** This question's own random value: its email link, and the notices about it, hold only for it. */
  readonly nonce: string;
  readonly askedAt: string | null;
  readonly overdueAt: string | null;
  readonly toldAt: string | null;
}

/** Summary of the active or latest nearby ask for an overdue member. */
export interface TripNearbyAskSummary {
  readonly id: number;
  readonly status: 'open' | 'cleared' | 'stopped';
  readonly requestedByKind: 'member' | 'follower' | 'auto';
  readonly requestedAt: string;
  readonly recipientCount: number;
  readonly answeredCount: number;
  readonly sightingCount: number;
  readonly autoAskAt: string | null;
}

/** One sighting reported by another opted-in group or hunter. */
export interface TripSightingState {
  readonly id: number;
  readonly askId: number;
  readonly saw: 'person' | 'vehicle';
  readonly who: string;
  readonly at: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly placeWords: string;
  readonly note: string;
}

/** Where someone three hours overdue was last, for the others: loaded for nobody else. */
export interface TripSearchState {
  readonly phone: {
    readonly lat: number;
    readonly lon: number;
    readonly accuracyM: number | null;
    readonly at: string;
  } | null;
  /** The Georgia counties to name to 911, from the last place known; empty when it is in none, or nothing is known. */
  readonly counties: readonly string[];
  /** When their last live connection closed; cleared with phone places an hour after everyone is home safe. */
  readonly lastOnlineAt: string | null;
  readonly nearbyAsk?: TripNearbyAskSummary | null;
  readonly sightings?: readonly TripSightingState[];
  readonly canAskNearby?: boolean;
}

/**
 * What to watch for someone: the earlier of the time in their latest word and their home-by time. Nothing once they are
 * home safe. A home-by time that had passed when they last gave word is settled: they have been heard from since.
 */
export function dueOf(status: TripStatus | null, homeBy: string | null): DueTime | null {
  if (status !== null && isBack(status.state)) return null;
  const back: DueTime | null =
    status !== null && status.backBy !== null ? { what: status.toHome ? 'home' : 'back', at: status.backBy } : null;
  const home: DueTime | null =
    homeBy !== null && (status === null || homeBy > status.latest.at) ? { what: 'home', at: homeBy } : null;
  if (back === null || home === null) return back ?? home;
  return home.at < back.at ? home : back;
}

/** Whether they are being asked, or the others are told. */
export const isAlarm = (due: Pick<TripDueState, 'step'> | null | undefined): due is TripDueState =>
  due !== null && due !== undefined && due.step !== DUE_STEP.waiting;

/** Someone's latest word, as it counts for an alarm. */
export interface LatestWord {
  /** When it was tapped. */
  readonly at: string;
  readonly backBy: string | null;
  /** It says that they were safe: home, never left, or arrived where they stay. */
  readonly safe: boolean;
}

/**
 * Whether a change leaves the row as it is. A check-in tapped before their time that arrives after it (no signal) answers
 * nothing, unless it says that they were safe or gives a time still to come: the alarm goes on. Any other new word or time
 * starts from the top.
 */
export function keepsDue(
  due: Pick<TripDueState, 'what' | 'at' | 'step'>,
  wanted: DueTime | null,
  word: LatestWord | null,
  now: string,
): boolean {
  if (wanted?.at === due.at && wanted.what === due.what) return true;
  if (!isAlarm(due) || word === null || word.at > due.at) return false;
  if (wanted !== null && wanted.at <= now) return true;
  return !word.safe && (word.backBy === null || word.backBy <= now);
}

export interface DueMove {
  readonly step: Exclude<DueStep, 0>;
  readonly nextAt: string | null;
  /** The others should have known by now, and the site was down: they hear that too. */
  readonly late: boolean;
}

/** The step to take now, or null when it isn't time. The next one counts from now, so an outage skips no question. */
export function nextStep(due: Pick<TripDueState, 'step' | 'nextAt' | 'at' | 'setAt'>, now: Date): DueMove | null {
  if (due.nextAt === null || due.nextAt > now.toISOString()) return null;
  const after = (ms: number): string => new Date(now.getTime() + ms).toISOString();
  const since = Math.max(Date.parse(due.at), Date.parse(due.setAt));
  const late = now.getTime() - since >= TOLD_AFTER_MS;
  switch (due.step) {
    case DUE_STEP.waiting:
      return { step: DUE_STEP.asked, nextAt: after(ASK_AGAIN_MS), late };
    case DUE_STEP.asked:
      return { step: DUE_STEP.overdue, nextAt: after(TELL_MS), late };
    case DUE_STEP.overdue:
      return { step: DUE_STEP.told, nextAt: null, late: false };
    default:
      return null;
  }
}

/** When the others are told if nobody answers; null once they are. */
export function tellsAt(due: Pick<TripDueState, 'step' | 'nextAt'>): string | null {
  if (due.nextAt === null) return null;
  const wait = due.step === DUE_STEP.overdue ? 0 : due.step === DUE_STEP.asked ? TELL_MS : TOLD_AFTER_MS;
  return new Date(Date.parse(due.nextAt) + wait).toISOString();
}

/** A row that can't be handled is tried again after 1, 2, 4… minutes, at most 15, and never holds up the others. */
export const retryAt = (failures: number, now: Date): string =>
  new Date(now.getTime() + Math.min(2 ** Math.min(failures, 4), 15) * 60_000).toISOString();

/** The place someone was due at, for the words: home, or a place of the trip (null: nobody said which). */
export const HOME_PLACE: PlaceState = {
  kind: 'home',
  itemId: null,
  name: 'Home',
  area: null,
  seenBy: 'trip',
  people: null,
};

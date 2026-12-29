/**
 * A check-in that waits on the phone for a signal, and the request it becomes (pure). The service worker sends it too, so
 * only types are imported here: anything more would be downloaded with the worker by every visitor.
 */
import type { CheckInBody, TripStatusDto } from '@ga-hunts/api/rpc';
import type { DueAnswer } from '@ga-hunts/api/trip-events';

/** What the sheet says; the id and the time it was tapped are added to it. */
export type CheckInDraft = Omit<CheckInBody, 'client_id' | 'at' | 'sent_at' | 'phone'>;

/** Where the phone was at the tap. */
export type PhoneSpot = NonNullable<CheckInBody['phone']>;

/** One check-in, or answer to "Are you back?", kept on the phone until the site has it. */
export interface WaitingCheckIn {
  /** The phone's own id for it: sent twice, it counts once. */
  readonly client_id: string;
  /** Whose it is: it goes only while they are signed in. */
  readonly user_id: string;
  readonly trip_id: number;
  /** When it was tapped. */
  readonly at: string;
  /** When it is given up at the latest (ISO), for a message only (`messageKeptUntil`). A check-in waits for as long as it may matter. */
  readonly until?: string;
  /** `home`: the question was whether they are home. `message`: a trip conversation message. */
  readonly said:
    | { readonly draft: CheckInDraft }
    | { readonly answer: DueAnswer; readonly home: boolean }
    | { readonly message: string };
  /** What it makes of this user's status, for their own page while it waits. */
  readonly shown: Pick<TripStatusDto, 'state' | 'place' | 'back_by'>;
  readonly phone: PhoneSpot | null;
  /** A request went out, so the site may have it although no answer came. */
  readonly tried: boolean;
  /** The browser said it will send it by itself, with the page closed too. */
  readonly by_itself: boolean;
  /** Why the site didn't take it; it stays until the user has read that. */
  readonly refused: string | null;
}

/** Words for the others on the trip, not where someone is. */
export const isMessage = (item: Pick<WaitingCheckIn, 'said'>): boolean => 'message' in item.said;

/** One request: the end of its address under `/api/trips/<id>/`, and its body. */
export interface WaitingRequest {
  readonly path: 'check-ins' | 'due' | 'messages';
  readonly body: object;
}

/** The request for a waiting one. `now`: the phone's clock as it goes, by which the server puts a wrong clock right. */
export function requestFor(item: WaitingCheckIn, now: Date): WaitingRequest {
  const stamp = { client_id: item.client_id, at: item.at, sent_at: now.toISOString() };
  if ('message' in item.said) return { path: 'messages', body: { ...stamp, text: item.said.message } };
  if ('answer' in item.said) return { path: 'due', body: { ...stamp, answer: item.said.answer } };
  const phone = item.phone && item.said.draft.what !== 'home' ? { phone: item.phone } : {};
  return { path: 'check-ins', body: { ...item.said.draft, ...stamp, ...phone } };
}

/**
 * What to try when the site refuses one: while it waited, the pin was taken off the trip (404), or the question was closed
 * because someone else heard from them (409). That they are OK must get through all the same. Null when nothing is left.
 */
export function secondTry(item: WaitingCheckIn, status: number): WaitingCheckIn | null {
  if ('message' in item.said) return null;
  if ('answer' in item.said) {
    if (status !== 409 || item.said.answer !== 'back') return null;
    if (item.said.home) return { ...item, said: { draft: { what: 'home' } } };
    const where = { words: item.shown.place?.name ?? 'the place they said' };
    return { ...item, said: { draft: { what: 'arrived', where } } };
  }
  const { where, vehicle, ...rest } = item.said.draft;
  const gone = where !== undefined && 'item_id' in where;
  if (status !== 404 || !(gone || (vehicle !== undefined && 'item_id' in vehicle))) return null;
  // Without the pin's name: someone on the trip may not have been allowed to see it.
  const place = gone ? { words: 'a pin no longer on the trip' } : where;
  return { ...item, said: { draft: { ...rest, ...(place ? { where: place } : {}) } } };
}

/** Any is given up this long after its tap, also when its own time (`until`) is later: its trip can be a year away. */
const GIVE_UP_MS = 30 * 24 * 60 * 60_000;
export const waitedTooLong = ({ at, until }: Pick<WaitingCheckIn, 'at' | 'until'>, now: Date): boolean =>
  now.getTime() > Math.min(Date.parse(at) + GIVE_UP_MS, until === undefined ? Infinity : Date.parse(until));

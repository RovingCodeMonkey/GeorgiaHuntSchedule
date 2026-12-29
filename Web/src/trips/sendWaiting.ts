/**
 * Sends the check-ins that wait on the phone (`phoneStore.ts`): from an open page, and from the service worker when the
 * browser says there is signal again. One sender at a time, whoever it is, check-ins before messages, and nothing leaves the
 * phone's list before the site has answered for it. No React and no `window` here.
 */
import type { MeResponse, TripCheckInResponse, TripMessageResponse } from '@ga-hunts/api/rpc';
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import {
  isMessage,
  requestFor,
  secondTry,
  waitedTooLong,
  type PhoneSpot,
  type WaitingCheckIn,
} from './core/waitingItem';
import { changeCheckIn, dropCheckIns, waitingCheckIns } from './phoneStore';

/** The browser calls the service worker with this name when there is signal again (Background Sync). */
export const SYNC_TAG = 'trip-check-ins';

/** A weak signal can hold a request for ever. */
const REQUEST_MS = 20_000;
/**
 * Refusals that say nothing about the check-in: signed out, or someone else signed in here since (401), too many requests. The
 * site being down is the same.
 */
const TRY_LATER = new Set([401, 408, 429]);

/** What became of a waiting check-in. */
export type Outcome =
  | {
      readonly kind: 'sent';
      readonly item: WaitingCheckIn;
      readonly event_id: number;
      readonly trip: TripCheckInResponse['trip'];
    }
  | { readonly kind: 'refused'; readonly item: WaitingCheckIn; readonly message: string };

// ---------------------------------------------------------------------------
// News for every open page
// ---------------------------------------------------------------------------

/** An outcome, or null when the list changed in another way. */
type News = Outcome | null;
const listeners = new Set<(news: News) => void>();
let channel: BroadcastChannel | null = null;

/** The channel to the site's other pages and its service worker; none in a browser without them. */
function others(): BroadcastChannel | null {
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('ga-hunts-check-ins');
    channel.onmessage = (event: MessageEvent<News>) => {
      noteSent(event.data);
      for (const listen of listeners) listen(event.data);
    };
  }
  return channel;
}

/** Hears of every change to the list, from this page and the others. Returns how to stop. */
export function onCheckInNews(listen: (news: News) => void): () => void {
  others();
  listeners.add(listen);
  return () => {
    listeners.delete(listen);
  };
}

export function tellCheckInNews(news: News): void {
  others()?.postMessage(news);
  for (const listen of listeners) listen(news);
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Asks the site; null when no answer came that it gave itself. */
async function ask(path: string, init?: RequestInit): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetch(path, { ...init, signal: AbortSignal.timeout(REQUEST_MS) });
    // A page that asks to sign in to a camp's Wi-Fi isn't JSON.
    return { status: response.status, body: await response.json() };
  } catch {
    return null;
  }
}

/** `userId`: whose it is. The browser sends whoever's sign-in it has, which can be another's by now: the site refuses it then. */
const withBody = (method: 'POST' | 'PUT', userId: string, body: object): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json', [PAGE_USER_HEADER]: userId },
  body: JSON.stringify(body),
});

const tripPath = (tripId: number, rest: string): string => `/api/trips/${String(tripId)}/${rest}`;

/** Sends one; null when it has to wait on. */
async function sendOne(item: WaitingCheckIn, again = true): Promise<Outcome | null> {
  const { path, body } = requestFor(item, new Date());
  const answer = await ask(tripPath(item.trip_id, path), withBody('POST', item.user_id, body));
  if (!answer || answer.status >= 500 || TRY_LATER.has(answer.status)) return null;
  const given = answer.body as Partial<TripCheckInResponse> &
    Partial<TripMessageResponse> & { readonly error?: { readonly message?: string } };
  if (answer.status >= 400) {
    const next = again ? secondTry(item, answer.status) : null;
    if (next) return sendOne(next, false);
    return { kind: 'refused', item, message: given.error?.message ?? 'The site didn’t take it.' };
  }
  const eventId = given.check_in?.id ?? given.message?.id;
  const trip = given.trip ?? null;
  return eventId === undefined ? null : { kind: 'sent', item, event_id: eventId, trip };
}

let before: Promise<unknown> = Promise.resolve();

/** Runs one at a time in this browser, pages and service worker together. */
function alone<R>(run: () => Promise<R>): Promise<R> {
  if (typeof navigator.locks !== 'undefined') return navigator.locks.request('ga-hunts-check-ins', run);
  // Without locks (an old browser) two pages may send the same one, which its id makes harmless; one page never does.
  const mine = before.then(run);
  before = mine.catch(() => undefined);
  return mine;
}

/** What can go for this user: check-ins first, then messages, each the first tapped first. */
async function readyFor(user: string): Promise<WaitingCheckIn[]> {
  const mine = (await waitingCheckIns()).filter((i) => i.user_id === user && i.refused === null);
  return [...mine.filter((i) => !isMessage(i)), ...mine.filter(isMessage)];
}

/**
 * Sends what waits: check-ins before messages, the oldest of each first. That someone is safe never waits for a
 * conversation, so a message that can't go holds back only the messages after it; a check-in that can't go holds back
 * everything. The list is read again after each one: a check-in tapped meanwhile goes next. `userId`: who is signed in, when
 * the page knows; else the site is asked, and only that user's go. `told` hears what the site said to each. Resolves to how
 * many of theirs still wait.
 */
export async function sendWaiting(userId?: string, told?: (outcome: Outcome) => void): Promise<number> {
  return alone(async () => {
    const now = new Date();
    const all = await waitingCheckIns();
    const old = all.filter((i) => waitedTooLong(i, now));
    if (old.length > 0) await dropCheckIns(old.map((i) => i.client_id));
    const ready = all.filter((i) => i.refused === null && !old.includes(i));
    if (ready.length === 0) return 0;
    // "Offline" is always true when the browser says so; "online" often isn't.
    if (!navigator.onLine) return ready.length;
    const user = userId ?? ((await ask('/api/me'))?.body as Partial<MeResponse> | undefined)?.user?.id;
    // Nobody is signed in, or the site didn't say: all of them wait on.
    if (user === undefined) return ready.length;
    // Each goes once a run, also where the browser failed to take one off its list.
    const answered = new Set<string>();
    let messagesWait = false;
    for (;;) {
      const left = (await readyFor(user)).filter((i) => !answered.has(i.client_id));
      const item = left.find((i) => !(messagesWait && isMessage(i)));
      if (!item) return left.length;
      if (!item.tried) {
        await changeCheckIn(item.client_id, (i) => ({ ...i, tried: true }));
        tellCheckInNews(null);
      }
      const outcome = await sendOne(item);
      if (outcome === null) {
        if (!isMessage(item)) return left.length;
        messagesWait = true;
        continue;
      }
      answered.add(item.client_id);
      await finish(outcome);
      told?.(outcome);
    }
  });
}

/** Takes a check-in the site has answered for off the list; a refused one stays, with why, until it was read. */
async function finish(outcome: Outcome): Promise<void> {
  const { item } = outcome;
  if (outcome.kind === 'refused') {
    await changeCheckIn(item.client_id, (i) => ({ ...i, refused: outcome.message }));
  } else {
    noteSent(outcome);
    // The phone may have found out where it is while the check-in was on its way.
    const phone = (await waitingCheckIns()).find((i) => i.client_id === item.client_id)?.phone ?? null;
    await dropCheckIns([item.client_id]);
    if (phone && !item.phone) await addPhone(item.client_id, phone);
  }
  tellCheckInNews(outcome);
}

/** Those sent from this browser since the page opened, without where the phone was. */
const wentWithout = new Map<string, Pick<WaitingCheckIn, 'user_id' | 'trip_id'> & { readonly event_id: number }>();

function noteSent(outcome: News): void {
  if (outcome?.kind !== 'sent' || outcome.item.phone || isMessage(outcome.item)) return;
  const { client_id: clientId, user_id, trip_id } = outcome.item;
  wentWithout.set(clientId, { user_id, trip_id, event_id: outcome.event_id });
}

/** Where the phone was, once it knows: with the check-in while that waits, else after it. */
export async function addPhone(clientId: string, phone: PhoneSpot): Promise<void> {
  const gone = wentWithout.get(clientId);
  if (gone) {
    wentWithout.delete(clientId);
    // Nothing depends on it now, and the check-in stands without it: a failure isn't worth a message.
    const path = tripPath(gone.trip_id, `check-ins/${String(gone.event_id)}/place`);
    void ask(path, withBody('PUT', gone.user_id, phone));
    return;
  }
  await changeCheckIn(clientId, (i) => ({ ...i, phone }));
}

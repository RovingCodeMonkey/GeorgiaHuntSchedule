/**
 * The check-ins that wait on this phone, for the pages: the list as it is now, and sending one or keeping it when there is no
 * signal. `TripKeeper` sends what is left while the site is open, and the service worker when it is closed.
 */
import { useSyncExternalStore } from 'react';
import { useUiStore } from '../state/ui';
import type { WaitingCheckIn } from './core/waitingItem';
import { changeCheckIn, dropCheckIns, keepCheckIn, waitingCheckIns } from './phoneStore';
import { onCheckInNews, sendWaiting, SYNC_TAG, tellCheckInNews, type Outcome } from './sendWaiting';

/** How long the sheet waits for an answer before it says that the check-in is waiting for signal. */
const ANSWER_MS = 6_000;

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

let list: readonly WaitingCheckIn[] = [];
const readers = new Set<() => void>();
let stopListening: (() => void) | null = null;

async function readAgain(): Promise<void> {
  list = await waitingCheckIns();
  for (const read of readers) read();
}

function subscribe(read: () => void): () => void {
  readers.add(read);
  if (stopListening === null) {
    stopListening = onCheckInNews(() => void readAgain());
    void readAgain();
  }
  return () => {
    readers.delete(read);
    if (readers.size > 0) return;
    stopListening?.();
    stopListening = null;
  };
}

/** Everything that waits, the first tapped first, whoever's it is (`waitingFor` picks a trip's). */
export const useWaitingCheckIns = (): readonly WaitingCheckIn[] => useSyncExternalStore(subscribe, () => list);

/** Takes check-ins off the phone: taken back, or refused and read. */
export async function forgetCheckIns(ids: readonly string[]): Promise<void> {
  await dropCheckIns(ids);
  tellCheckInNews(null);
}

// ---------------------------------------------------------------------------
// Sending one
// ---------------------------------------------------------------------------

/** This page's own: those whose sheet still waits for the answer, and those it said are waiting for signal. */
const awaited = new Set<string>();
const saidWaiting = new Set<string>();

/** Whether the sheet says itself that this one went, here or in another tab. Else it was waiting, and that it went is news. */
export function sheetSaysIt({ client_id: id, at }: WaitingCheckIn): boolean {
  return awaited.has(id) || (!saidWaiting.has(id) && Date.now() - Date.parse(at) < ANSWER_MS);
}

/** No answer yet: it waits. `by_itself`: the browser sends it with the site closed too. */
export interface Waits {
  readonly kind: 'waiting';
  readonly by_itself: boolean;
}

/**
 * Keeps a check-in on the phone, then sends it: it is safe before anything can go wrong. Resolves to what the site said, or to
 * its waiting on. `userId`: who is signed in, when the page knows.
 */
export async function sendOrKeep(item: WaitingCheckIn, userId: string | undefined): Promise<Outcome | Waits> {
  const id = item.client_id;
  awaited.add(id);
  await keepCheckIn(item);
  useUiStore.getState().setTripsOnPhone(true);
  tellCheckInNews(null);
  // At once: the user may close the site before there is an answer.
  const byItself = sendByItself(id);
  const outcome = await new Promise<Outcome | null>((resolve) => {
    const done = (what: Outcome | null): void => {
      stop();
      clearTimeout(timer);
      resolve(what);
    };
    const stop = onCheckInNews((news) => {
      if (news?.item.client_id === id) done(news);
    });
    const timer = setTimeout(() => {
      done(null);
    }, ANSWER_MS);
    sendWaiting(userId).then(
      (left) => {
        if (left > 0) done(null);
      },
      () => {
        done(null);
      },
    );
  });
  awaited.delete(id);
  if (outcome === null) saidWaiting.add(id);
  // The sheet stays open and says why: nothing is left to wait for.
  if (outcome?.kind === 'refused') await forgetCheckIns([id]);
  return outcome ?? { kind: 'waiting', by_itself: await byItself };
}

/** Background Sync, which only some browsers have (Chrome on Android, not an iPhone). */
interface WithSync {
  readonly sync?: { register(tag: string): Promise<void> };
}

/** Asks the browser to wake the service worker when there is signal; resolves to whether it will. */
export async function sendByItself(clientId: string): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const sync = (registration as WithSync | undefined)?.sync;
    if (!sync) return false;
    await sync.register(SYNC_TAG);
  } catch {
    // No service worker here, or the user turned background sync off.
    return false;
  }
  await changeCheckIn(clientId, (i) => ({ ...i, by_itself: true }));
  tellCheckInNews(null);
  return true;
}

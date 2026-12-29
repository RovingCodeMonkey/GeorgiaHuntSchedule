/**
 * Notifications in the service worker: showing what the site sends, opening its page, and answering "Are you back?" from the
 * button on it. Only types and the smallest helpers are imported: every visitor downloads the worker.
 */
import type { AnswerSavedResponse, PushPayload } from '@ga-hunts/api/rpc';
import { isMessage } from '../trips/core/waitingItem';
import type { Outcome } from '../trips/sendWaiting';

/** A weak signal can hold a request for ever. */
const REQUEST_MS = 20_000;

/**
 * The part of the service worker used here. `ServiceWorkerGlobalScope` has it, but that type can't be named in files the
 * page's own types cover, such as the tests.
 */
export interface NoticeWorker {
  readonly registration: Pick<ServiceWorkerRegistration, 'showNotification' | 'pushManager'>;
  readonly clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<
      readonly {
        readonly url: string;
        readonly visibilityState: string;
        postMessage(message: unknown): void;
        focus(): Promise<unknown>;
      }[]
    >;
    openWindow(path: string): Promise<unknown>;
  };
  addEventListener(type: 'push', listener: (event: PushArrived) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: NoticeTapped) => void): void;
}
interface PushArrived {
  readonly data: { json(): unknown } | null;
  waitUntil(work: Promise<unknown>): void;
}
interface NoticeTapped {
  readonly notification: Notification;
  readonly action: string;
  waitUntil(work: Promise<unknown>): void;
}

/** Not in TypeScript's own types: only some browsers have them, and the others leave them out. */
interface MoreOptions extends NotificationOptions {
  readonly renotify?: boolean;
  readonly actions?: readonly { readonly action: string; readonly title: string }[];
}

/** What a notification keeps for the tap on it. */
interface Kept {
  readonly path: string;
  /** Answers one question, without a sign-in. */
  readonly key: string | null;
}

type Shown = Pick<PushPayload, 'title' | 'body' | 'tag' | 'path'> & { readonly question?: PushPayload['question'] };

/** Something always shows, or an iPhone takes the permission back. */
const UNREADABLE: Shown = {
  title: 'News about a trip',
  body: 'Tap to open your trips.',
  tag: 'trips',
  path: '/trips',
};

function read(data: PushArrived['data']): Shown {
  try {
    const given = data?.json() as Partial<PushPayload> | null | undefined;
    // A page of this site, never another address.
    const here = typeof given?.path === 'string' && /^\/(?![/\\])/.test(given.path);
    return typeof given?.title === 'string' && here ? { ...UNREADABLE, ...given } : UNREADABLE;
  } catch {
    return UNREADABLE;
  }
}

export async function show(sw: NoticeWorker, { title, body, tag, path, question }: Shown): Promise<void> {
  const kept: Kept = { path, key: question?.key ?? null };
  const options: MoreOptions = {
    body,
    tag,
    // One that takes the place of another still makes a sound.
    renotify: true,
    icon: '/icon-192.png',
    data: kept,
    actions: question?.buttons.map((b) => ({ action: b.answer, title: b.label })) ?? [],
  };
  await sw.registration.showNotification(title, options);
}

/** Tells an open page which address a tapped notification asked for (`trips/useOpenedByNotice.ts`): it opens that tab. */
export interface OpenedByNotice {
  readonly type: 'opened-by-notice';
  readonly path: string;
}

/** The page is brought to the front where it is open, whichever of its tabs is, else opened. */
async function open(sw: NoticeWorker, path: string): Promise<void> {
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const there = windows.find((w) => new URL(w.url).pathname === path.split('?')[0]);
  if (!there) {
    await sw.clients.openWindow(path);
    return;
  }
  there.postMessage({ type: 'opened-by-notice', path } satisfies OpenedByNotice);
  await there.focus();
}

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
/** "6:10 PM" in Georgia. */
const timeOf = (iso: string): string => clock.format(new Date(iso)).replace(/\u202f/g, ' ');

/** Sends the answer, and says whether it got there: the person may put the phone away on the strength of it. */
async function answer(sw: NoticeWorker, given: 'back' | 'later', kept: Kept, tag: string): Promise<void> {
  const say = (title: string, body: string): Promise<void> => show(sw, { title, body, tag, path: kept.path });
  let response: Response;
  try {
    response = await fetch('/api/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: kept.key,
        client_id: crypto.randomUUID(),
        answer: given,
        at: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    if (response.ok) {
      const { back_by: backBy } = (await response.json()) as AnswerSavedResponse;
      if (given === 'back') await say('You’re checked in', 'The others can see it now.');
      else if (backBy === null) await say('Got it', 'We ask you again in an hour.');
      else await say('Got it', `We ask you again at ${timeOf(backBy)}.`);
      return;
    }
  } catch {
    await say('Your answer didn’t go out', 'No signal. Tap to open the trip and check in there.');
    return;
  }
  // The question was answered already, or a new one is being asked.
  if (response.status === 404 || response.status === 409) await say('That question is over', 'Tap to see the trip.');
  else await say('Your answer didn’t go out', 'Tap to open the trip and check in there.');
}

/** Listens for what the site sends, and for taps on it. */
export function addNoticeListeners(sw: NoticeWorker): void {
  sw.addEventListener('push', (event) => {
    event.waitUntil(show(sw, read(event.data)));
  });
  sw.addEventListener('notificationclick', (event) => {
    const { notification, action } = event;
    const kept = notification.data as Kept;
    notification.close();
    event.waitUntil(
      (action === 'back' || action === 'later') && kept.key !== null
        ? answer(sw, action, kept, notification.tag)
        : open(sw, kept.path),
    );
  });
}

/**
 * What became of a check-in or message that waited for a signal, when no page of the site is in front to say it. Only for someone who
 * gets notifications here.
 */
export async function tellOutcomes(sw: NoticeWorker, outcomes: readonly Outcome[]): Promise<void> {
  if (outcomes.length === 0 || (await sw.registration.pushManager.getSubscription()) === null) return;
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (windows.some((w) => w.visibilityState === 'visible')) return;
  for (const outcome of outcomes) {
    const { item } = outcome;
    const sent = outcome.kind === 'sent';
    const message = isMessage(item);
    // That a message went can wait until someone looks; that a check-in did is what they put the phone away for.
    if (message && sent) continue;
    await show(sw, {
      title: sent ? 'Your check-in went out' : `Your ${message ? 'message' : 'check-in'} didn’t go`,
      body: sent ? `The one you tapped at ${timeOf(item.at)}.` : outcome.message,
      tag: `check-in-${item.client_id}`,
      path: `/trips/${String(item.trip_id)}${message ? '?tab=messages' : ''}`,
    });
  }
}

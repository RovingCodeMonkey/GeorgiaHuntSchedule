/**
 * Notifications in the browser tests, without a push service: a page subscribes to an address nothing sends to, the staff
 * server writes what it would send into files, and a test hands those to the browser's service worker.
 */
import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PushPayload } from '@ga-hunts/api/rpc';
import type { BrowserContext, Worker } from '@playwright/test';
import { ADMIN_E2E_PUSHES } from './admin-env';

/** Lets every page of `context` turn notifications on. Returns the address the site gets for this browser. */
export async function withPush(context: BrowserContext): Promise<string> {
  await context.grantPermissions(['notifications']);
  const keys = createECDH('prime256v1');
  keys.generateKeys();
  const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${randomBytes(8).toString('hex')}`;
  const json = {
    endpoint,
    keys: { p256dh: keys.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') },
  };
  await context.addInitScript((made) => {
    let current: PushSubscription | null = null;
    const subscription = (key: string): PushSubscription => {
      const bytes = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
      return {
        endpoint: made.endpoint,
        expirationTime: null,
        options: { applicationServerKey: bytes.buffer, userVisibleOnly: true },
        getKey: () => null,
        toJSON: () => made,
        unsubscribe: () => {
          current = null;
          localStorage.removeItem('e2e-push-key');
          return Promise.resolve(true);
        },
      };
    };
    // Kept from one page to the next, as a browser keeps it. A page without an address has no storage.
    const saved = location.protocol === 'about:' ? null : localStorage.getItem('e2e-push-key');
    if (saved !== null) current = subscription(saved);
    PushManager.prototype.getSubscription = () => Promise.resolve(current);
    PushManager.prototype.subscribe = (options) => {
      const key = options?.applicationServerKey as string;
      localStorage.setItem('e2e-push-key', key);
      current = subscription(key);
      return Promise.resolve(current);
    };
  }, json);
  return endpoint;
}

/** Pages see a browser that could notify and hasn't been asked. The headless shell always says "denied". */
export async function couldNotify(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'default' });
  });
}

/** What the server sent to `endpoint`, oldest first. */
export function pushesTo(endpoint: string): PushPayload[] {
  if (!existsSync(ADMIN_E2E_PUSHES)) return [];
  return readdirSync(ADMIN_E2E_PUSHES)
    .filter((file) => file.endsWith('.json'))
    .map((file) => {
      const [at = 0, n = 0] = file.replace('.json', '').split('-').map(Number);
      return { file, at, n };
    })
    .sort((a, b) => a.at - b.at || a.n - b.n)
    .map(
      ({ file }) =>
        JSON.parse(readFileSync(join(ADMIN_E2E_PUSHES, file), 'utf8')) as { endpoint: string; message: PushPayload },
    )
    .filter((sent) => sent.endpoint === endpoint)
    .map((sent) => sent.message);
}

export interface OnScreen {
  readonly title: string;
  readonly body: string;
  readonly buttons: readonly string[];
}

/** What is on the screen now. */
export function onScreen(worker: Worker): Promise<OnScreen[]> {
  return worker.evaluate(async () => {
    const { registration } = self as unknown as { registration: ServiceWorkerRegistration };
    return (await registration.getNotifications()).map((n) => ({
      title: n.title,
      body: n.body,
      buttons: ((n as { actions?: readonly { title: string }[] }).actions ?? []).map((a) => a.title),
    }));
  });
}

/** An event of the service worker, as the page's types don't have them. */
type WorkerEvent = new (type: string, init: object) => Event & { waitUntil: (work: Promise<unknown>) => void };

/** Hands a message to the service worker as the browser would, and answers what is on the screen then. */
export async function deliver(worker: Worker, message: PushPayload): Promise<OnScreen[]> {
  await worker.evaluate(async (text) => {
    const { PushEvent } = self as unknown as { PushEvent: WorkerEvent };
    const work: Promise<unknown>[] = [];
    const event = new PushEvent('push', { data: text });
    event.waitUntil = (p) => void work.push(p);
    self.dispatchEvent(event);
    await Promise.all(work);
  }, JSON.stringify(message));
  return onScreen(worker);
}

/** Taps a button on the notification with this title. */
export async function tapButton(worker: Worker, title: string, action: string): Promise<void> {
  await worker.evaluate(
    async (tap) => {
      const { registration, NotificationEvent } = self as unknown as {
        registration: ServiceWorkerRegistration;
        NotificationEvent: WorkerEvent;
      };
      const notification = (await registration.getNotifications()).find((n) => n.title === tap.title);
      if (!notification) throw new Error(`no notification says ${tap.title}`);
      const work: Promise<unknown>[] = [];
      const event = new NotificationEvent('notificationclick', { notification, action: tap.action });
      event.waitUntil = (p) => void work.push(p);
      self.dispatchEvent(event);
      await Promise.all(work);
    },
    { title, action },
  );
}

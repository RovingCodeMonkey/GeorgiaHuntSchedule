/** Notifications for tests of the pages: a browser that has them, and the site's side of them. */
import type { MeUser } from '@ga-hunts/api/rpc';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { INVITE_CONFIG } from '../msw/auth';

/** The site's public key, as `/api/me` gives it (65 bytes in base64url). */
export const KEY = btoa(String.fromCharCode(4, ...Array.from({ length: 64 }, (_, i) => i)))
  .replaceAll('+', '-')
  .replaceAll('/', '_')
  .replace(/=+$/, '');

const bytesOf = (key: string): ArrayBuffer =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)).buffer;

interface FakeSubscription {
  readonly endpoint: string;
  readonly options: { readonly applicationServerKey: ArrayBuffer };
  toJSON(): object;
  unsubscribe(): Promise<boolean>;
}

export interface FakeBrowser {
  permission: NotificationPermission;
  /** What its owner answers when asked. */
  answers: NotificationPermission;
  asked: number;
  /** Happens while the browser’s question stands open. */
  meanwhile: () => void;
  subscription: FakeSubscription | null;
  /** Notifications still on the screen. */
  shown: number;
  /** Subscribed already, with this key. */
  subscribe(key: string): void;
}

/** Gives jsdom notifications. Undone by `vi.unstubAllGlobals()` and `noNotifications()`. */
export function withNotifications(over: Partial<Pick<FakeBrowser, 'permission' | 'answers'>> = {}): FakeBrowser {
  let made = 0;
  const browser: FakeBrowser = {
    permission: 'default',
    answers: 'granted',
    asked: 0,
    meanwhile: () => undefined,
    subscription: null,
    shown: 0,
    subscribe(key) {
      made += 1;
      const endpoint = `https://push.example/${String(made)}`;
      browser.subscription = {
        endpoint,
        options: { applicationServerKey: bytesOf(key) },
        toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
        unsubscribe: () => {
          browser.subscription = null;
          return Promise.resolve(true);
        },
      };
    },
    ...over,
  };
  const registration = {
    pushManager: {
      getSubscription: () => Promise.resolve(browser.subscription),
      subscribe: ({ applicationServerKey }: { applicationServerKey: string }) => {
        // As browsers do: the one there is, when there is one.
        if (!browser.subscription) browser.subscribe(applicationServerKey);
        return Promise.resolve(browser.subscription);
      },
    },
    getNotifications: () =>
      Promise.resolve(
        Array.from({ length: browser.shown }, () => ({
          close: () => {
            browser.shown -= 1;
          },
        })),
      ),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  vi.stubGlobal('PushManager', vi.fn());
  vi.stubGlobal('Notification', {
    get permission() {
      return browser.permission;
    },
    requestPermission: () => {
      browser.asked += 1;
      browser.meanwhile();
      browser.permission = browser.answers;
      return Promise.resolve(browser.permission);
    },
  });
  return browser;
}

export function noNotifications(): void {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.unstubAllGlobals();
}

export interface PushSite {
  onSince: string | null;
  checkIns: boolean;
  readonly sent: { readonly route: string; readonly body?: unknown }[];
}

/** `/api/me` for this user and `/api/me/notifications`, kept in memory as the API keeps them. */
export function pushHandlers(user: () => MeUser, over: Partial<Pick<PushSite, 'onSince' | 'checkIns'>> = {}) {
  const site: PushSite = { onSince: null, checkIns: true, sent: [], ...over };
  const answer = (): Response => HttpResponse.json({ on_since: site.onSince, check_ins: site.checkIns });
  const handlers = [
    http.get('*/api/me', () => {
      const me = user();
      return HttpResponse.json({
        config: INVITE_CONFIG,
        user: { ...me, push: me.push && { ...me.push, on: site.onSince !== null } },
      });
    }),
    http.get('*/api/me/notifications', answer),
    http.put('*/api/me/notifications/device', async ({ request }) => {
      site.sent.push({ route: 'PUT device', body: await request.json() });
      site.onSince = '2026-12-22T17:00:00.000Z';
      return answer();
    }),
    http.delete('*/api/me/notifications/device', () => {
      site.sent.push({ route: 'DELETE device' });
      site.onSince = null;
      return answer();
    }),
    http.put('*/api/me/notifications/choices', async ({ request }) => {
      const body = (await request.json()) as { check_ins: boolean };
      site.sent.push({ route: 'PUT choices', body });
      site.checkIns = body.check_ins;
      return answer();
    }),
    http.post('*/api/me/notifications/test', () => {
      site.sent.push({ route: 'POST test' });
      return HttpResponse.json({ sent: true });
    }),
  ];
  return { site, handlers };
}

/**
 * Notifications on this phone or computer: whether this browser can show them, and turning them on and off. The site keeps this
 * browser's address with the sign-in (`/api/me/notifications`), and the service worker shows what arrives (`sw/notices.ts`).
 * No React here.
 */
import { api, unwrap } from '../api/client';
import { pageUserId } from '../api/pageUser';
import { useUiStore } from '../state/ui';

/**
 * - `yes`: it can, and nobody has said no (it may not have been asked yet).
 * - `home-screen`: an iPhone or iPad, where only a site on the Home Screen can.
 * - `blocked`: its owner said no. Only the browser's own settings change that.
 * - `no`: it can't.
 */
export type CanNotify = 'yes' | 'home-screen' | 'blocked' | 'no';

/** iPads say they are Macs, but no Mac has a touch screen. */
const isApplePhone = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);

const onHomeScreen = (): boolean =>
  (navigator as { readonly standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

export function canNotify(): CanNotify {
  if (isApplePhone() && !onHomeScreen()) return 'home-screen';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'no';
  return Notification.permission === 'denied' ? 'blocked' : 'yes';
}

/** What this is called on the page. */
export const thisDevice = (): 'phone' | 'computer' =>
  isApplePhone() || /Android|Mobile/.test(navigator.userAgent) ? 'phone' : 'computer';

/** A page whose service worker never starts (a private window) must say so, not wait for ever. */
const WORKER_MS = 10_000;

function worker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error('This browser didn’t get ready for notifications. Reload the page and try again.'));
      }, WORKER_MS);
    }),
  ]);
}

const base64url = (bytes: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** Made for this site's key as it is now: with another key the site can't write to it any more. */
const isFor = (subscription: PushSubscription, key: string): boolean => {
  const { applicationServerKey } = subscription.options;
  return applicationServerKey !== null && base64url(applicationServerKey) === key;
};

/** Gives this browser's address to the site, for this user. */
async function register(userId: string, key: string): Promise<void> {
  const { pushManager } = await worker();
  const old = await pushManager.getSubscription();
  if (old && !isFor(old, key)) await old.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = subscription.toJSON();
  // The browser's question can stand there for minutes: the page may be someone else's by the answer.
  if (pageUserId() !== userId) throw new Error('Someone else is signed in here now.');
  await unwrap(
    api.me.notifications.device.$put({
      json: { endpoint: endpoint ?? '', keys: { p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' } },
    }),
  );
}

/**
 * Asks, and turns them on. Only from a tap: browsers refuse the question otherwise. `no`: they said no, or closed the
 * question. Rejects when it didn't work. The caller then says whose they are (`setPushFor`), once the page knows they are on.
 */
export async function turnOn(userId: string, key: string): Promise<'on' | 'no'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'no';
  await register(userId, key);
  return 'on';
}

export async function turnOff(): Promise<void> {
  await unwrap(api.me.notifications.device.$delete());
  await forgetHere();
}

/** Ends them in this browser: after signing out, or when they were turned off. Never fails. */
export async function forgetHere(): Promise<void> {
  useUiStore.getState().setPushFor(null);
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    // What is still on the screen names people on a trip.
    for (const shown of (await registration?.getNotifications()) ?? []) shown.close();
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // The site has forgotten this browser already: nothing more arrives.
  }
}

/**
 * Keeps them working for someone who turned them on here (`PushKeeper`): after a new sign-in (also the one a changed password
 * brings), with a new key of the site, and when the browser dropped them. Returns whether they are on.
 */
export async function keepOn(userId: string, push: { readonly key: string; readonly on: boolean }): Promise<boolean> {
  if (useUiStore.getState().pushFor !== userId) {
    // Someone else signed in here.
    await forgetHere();
    return false;
  }
  if (canNotify() !== 'yes' || Notification.permission !== 'granted') {
    // Taken back in the browser's settings: the site must know, or it would leave the emails out.
    if (push.on) await turnOff();
    else await forgetHere();
    return false;
  }
  const subscription = await (await worker()).pushManager.getSubscription();
  if (!push.on || !subscription || !isFor(subscription, push.key)) await register(userId, push.key);
  return true;
}

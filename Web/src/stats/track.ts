/**
 * Sends visit counts to our own counter (GoatCounter, `STATS_URL`): which public pages are opened and which search
 * features are used. No cookie, and never a place, a location, typed words, a friend, a mark or an address's query.
 * Our own few lines rather than GoatCounter's script, which sends the query (`near=`) and takes more room.
 *
 * Only `countPage` (public pages' own addresses) and `countUse` (names from fixed lists, `names.ts`) add a count.
 * Each is sent once a visit, when the browser is idle, and a failure is ignored: the site never waits for it.
 */
import { useUiStore } from '../state/ui';

/** Links we hand out carry `?utm_source=<one of these>`; any other value is ignored. The runbook lists them. */
export const LINK_SOURCES = ['gon', 'facebook', 'reddit', 'friends', 'flyer'] as const;

/** Where a sign-in sends people back from: not where they found the site. */
const SIGN_IN_HOSTS: ReadonlySet<string> = new Set([
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
]);

/** Counts kept while the counter's address isn't known yet. */
const MAX_WAITING = 50;
const IDLE_MS = 3000;

/** undefined: not known yet. null: the site counts nothing. */
let counter: string | null | undefined;
let waiting: string[] = [];
let scheduled = false;
const counted = new Set<string>();
/** Where the visit came from, sent with its first page only. */
let arrival: Readonly<Record<string, string>> = {};

/** Reads where the visit came from: the first address and referrer, as `count.ts` kept them. */
export function noteArrival(address: string, referrer: string): void {
  const url = new URL(address);
  const source = LINK_SOURCES.find((s) => s === url.searchParams.get('utm_source'));
  const from = otherSite(referrer, url.host);
  arrival = {
    ...(from === null ? {} : { r: from }),
    ...(source === undefined ? {} : { q: `utm_source=${source}` }),
  };
}

/** The other site's address without its path ("https://www.google.com"); null for our own pages and sign-in. */
function otherSite(referrer: string, ownHost: string): string | null {
  if (!URL.canParse(referrer)) return null;
  const { protocol, host, origin } = new URL(referrer);
  if (!/^https?:$/.test(protocol) || host === ownHost || SIGN_IN_HOSTS.has(host)) return null;
  return origin;
}

/** Counts wait until this is known. */
export function setCounter(url: string | null): void {
  counter = url;
  if (url === null) waiting = [];
  else if (waiting.length > 0) sendWhenIdle();
}

/** Counts a public page, by its own address without a query. */
export function countPage(path: string): void {
  if (add(path, { p: path, ...arrival })) arrival = {};
}

/** Counts a feature or action by its fixed name ("Animal: Deer", "Share"). */
export function countUse(name: string): void {
  add(name, { p: name, e: 'true' });
}

function add(key: string, count: Readonly<Record<string, string>>): boolean {
  if (counter === null || counted.has(key) || waiting.length >= MAX_WAITING || !allowed()) return false;
  counted.add(key);
  waiting.push(new URLSearchParams(count).toString());
  if (counter !== undefined) sendWhenIdle();
  return true;
}

/** False with Global Privacy Control on, on a device staff left out, and offline. */
function allowed(): boolean {
  const { globalPrivacyControl } = navigator as { globalPrivacyControl?: boolean };
  return globalPrivacyControl !== true && !useUiStore.getState().notCounted && navigator.onLine;
}

function sendWhenIdle(): void {
  if (scheduled) return;
  scheduled = true;
  // Safari has no requestIdleCallback.
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(send, { timeout: IDLE_MS });
  else window.setTimeout(send, IDLE_MS / 3);
}

function send(): void {
  scheduled = false;
  // Out of signal for a moment: they go when it is back.
  if (typeof counter !== 'string' || !navigator.onLine) return;
  const counts = waiting;
  waiting = [];
  // Asked again: the switch may have changed since.
  if (!allowed()) return;
  for (const count of counts) navigator.sendBeacon(`${counter}/count?${count}`);
}

// Leaving: what still waits goes now.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && waiting.length > 0) send();
});

window.addEventListener('online', () => {
  if (waiting.length > 0) sendWhenIdle();
});

/** For tests: a fresh visit. */
export function resetCounts(): void {
  counter = undefined;
  waiting = [];
  scheduled = false;
  counted.clear();
  arrival = {};
}

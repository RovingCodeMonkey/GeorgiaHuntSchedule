/**
 * The site's service worker: keeps the public pages for use without a connection, the trips' pages for those who have a trip
 * (`trips/TripKeeper.tsx` asks for them), sends the check-ins that waited for a signal with the site closed, and shows
 * notifications (`notices.ts`).
 * Everything under `/api` goes to the network untouched. Built by `vite-plugin-pwa`, which fills in the list of files.
 */
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { changeCheckIn, waitingCheckIns } from '../trips/phoneStore';
import { sendWaiting, SYNC_TAG, tellCheckInNews, type Outcome } from '../trips/sendWaiting';
import { addNoticeListeners, tellOutcomes } from './notices';
import { ON_DEMAND_ADDRESSES, SERVER_ADDRESSES, TRIP_ADDRESSES, TRIP_PAGES } from './addresses';

declare const self: ServiceWorkerGlobalScope;

/** Background Sync isn't in TypeScript's own types: only some browsers have it. */
interface SyncEvent extends ExtendableEvent {
  readonly tag: string;
  readonly lastChance: boolean;
}

/** The trips' pages, there only on a phone that has a trip. */
const TRIP_CACHE = 'ga-hunts-trip-pages';
/** Small trip photo thumbnails (`?size=thumb`), cleared on sign-out. Full 1600 px photos are never auto-cached here. */
const TRIP_PHOTO_CACHE = 'ga-hunts-trip-photos';
const MAX_CACHED_THUMBS = 200;
const TRIP_PHOTO_PATH = /^\/api\/trips\/\d+\/photos\/\d+$/;

/** The build puts the list here, each file with its `revision`. */
const files = self.__WB_MANIFEST as readonly PrecacheEntry[];
const tripPaths = new Set(
  files.filter((f) => f.revision === TRIP_PAGES).map((f) => new URL(f.url, self.location.origin).pathname),
);

// A new version takes over at once, and a first visit is kept from its first page on.
void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(files.filter((f) => f.revision !== TRIP_PAGES));

// ---------------------------------------------------------------------------
// The trips' pages
// ---------------------------------------------------------------------------

/** Each file on its own, so on a weak signal the next try goes on where this one stopped. */
async function keepTripPages(): Promise<void> {
  const cache = await caches.open(TRIP_CACHE);
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  await Promise.all([...tripPaths].filter((path) => !have.has(path)).map((path) => cache.add(path)));
}

/** Whether they are all here, for this version of the site. */
async function tripPagesKept(): Promise<boolean> {
  if (!(await caches.has(TRIP_CACHE))) return false;
  const cache = await caches.open(TRIP_CACHE);
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  return [...tripPaths].every((path) => have.has(path));
}

async function dropOldTripPages(): Promise<void> {
  if (!(await caches.has(TRIP_CACHE))) return;
  const cache = await caches.open(TRIP_CACHE);
  const old = (await cache.keys()).filter((r) => !tripPaths.has(new URL(r.url).pathname));
  await Promise.all(old.map((r) => cache.delete(r)));
}

self.addEventListener('install', (event) => {
  // Without them this version isn't installed: the one before goes on, whose files are all here.
  event.waitUntil(caches.has(TRIP_CACHE).then((kept) => (kept ? keepTripPages() : undefined)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(dropOldTripPages());
});
self.addEventListener('message', (event) => {
  const { type } = (event.data ?? {}) as { readonly type?: unknown };
  // Without signal the rest is fetched when the page next asks.
  if (type === 'keep-trip-pages') event.waitUntil(keepTripPages().catch(() => undefined));
  if (type === 'drop-trip-pages') {
    event.waitUntil(Promise.all([caches.delete(TRIP_CACHE), caches.delete(TRIP_PHOTO_CACHE)]));
  }
  if (type === 'drop-trip-photos') event.waitUntil(caches.delete(TRIP_PHOTO_CACHE));
});

registerRoute(
  ({ url, sameOrigin, request }) =>
    sameOrigin &&
    request.method === 'GET' &&
    TRIP_PHOTO_PATH.test(url.pathname) &&
    url.searchParams.get('size') === 'thumb',
  async ({ request }) => {
    const cache = await caches.open(TRIP_PHOTO_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > MAX_CACHED_THUMBS) {
        const dropCount = keys.length - MAX_CACHED_THUMBS;
        await Promise.all(keys.slice(0, dropCount).map((k) => cache.delete(k)));
      }
    }
    return response;
  },
);

registerRoute(
  ({ url, sameOrigin }) => sameOrigin && tripPaths.has(url.pathname),
  async ({ request }) =>
    (await caches.match(request, { cacheName: TRIP_CACHE, ignoreVary: true })) ?? (await fetch(request)),
);

// ---------------------------------------------------------------------------
// Opening an address
// ---------------------------------------------------------------------------

const app = createHandlerBoundToURL('/index.html');

/**
 * Pages whose files aren't kept open from the network: the app kept here may be of an earlier version, whose files for them are
 * neither here nor on the server any more. Without a connection the app still opens and says so. A trip's page opens
 * from here once its files are kept: a weak signal would hold it for minutes.
 */
registerRoute(
  new NavigationRoute(
    async (options) => {
      if (TRIP_ADDRESSES.test(options.url.pathname) && (await tripPagesKept())) return app(options);
      try {
        return await fetch(options.request);
      } catch {
        return app(options);
      }
    },
    { allowlist: [ON_DEMAND_ADDRESSES] },
  ),
);
registerRoute(new NavigationRoute(app, { denylist: [...SERVER_ADDRESSES, ON_DEMAND_ADDRESSES] }));

// ---------------------------------------------------------------------------
// Check-ins that waited for a signal
// ---------------------------------------------------------------------------

self.addEventListener('sync', (event) => {
  const { tag, lastChance } = event as SyncEvent;
  if (tag === SYNC_TAG) (event as SyncEvent).waitUntil(sendOrTryLater(lastChance));
});

/** Fails while some still wait: the browser then tries again later, a few times. */
async function sendOrTryLater(lastChance: boolean): Promise<void> {
  const outcomes: Outcome[] = [];
  const left = await sendWaiting(undefined, (outcome) => outcomes.push(outcome));
  // Nothing the site has answered is sent again because this failed.
  await tellOutcomes(self, outcomes).catch(() => undefined);
  if (left === 0) return;
  if (lastChance) {
    // From here on only an open page sends them, and it says so.
    for (const { client_id: id } of await waitingCheckIns())
      await changeCheckIn(id, (i) => ({ ...i, by_itself: false }));
    tellCheckInNews(null);
  }
  throw new Error('Check-ins still wait for a signal');
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

addNoticeListeners(self);

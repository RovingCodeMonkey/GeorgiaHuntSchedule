/**
 * Everything the site can keep in this browser: its databases and caches, `localStorage` and `sessionStorage`. Signing out
 * empties it. A new store is in here by itself: it is empty after signing out, or it is named in `PUBLIC_STORES`, `STAYS` or
 * `SETTINGS_THAT_STAY` with the reason.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { SAM, samTrip, tripHandlers } from '../msw/trips';
import { addServiceWorker } from '../serviceWorker';

/** Databases that hold nothing of anyone's. */
const PUBLIC_STORES: Readonly<Record<string, string>> = {
  'keyval-store':
    'the saved copy of public answers: `shouldDehydratePublicQuery` lets nothing personal in (queryPersist.test.ts), and the searches made from a place go with the location (useMarksOwner.test.tsx)',
};
/** What may still be in `localStorage` and `sessionStorage` after signing out. The site's own are the first three. */
const STAYS: Readonly<Record<string, string>> = {
  'ga-hunts-ui': 'how the page looks on this device: field by field in `SETTINGS_THAT_STAY`',
  'ga-hunts-notify-not-now': 'the numbers of trips where they said "Not now" to notifications: a number opens no trip',
  'ga-hunts-calendar-return':
    'the calendar’s own address, for "Back to calendar" in this tab only, whose history has it too. The user’s saved location is never in an address; the place of a shared link can be (`near`, rounded)',
  'mantine-color-scheme-value': 'light or dark, for this device',
  'better-auth.message': 'the auth library tells the other tabs that someone signed in or out, and not who',
  'tsr-scroll-restoration-v1_3': 'the router: how far each page of this tab was scrolled',
};
/** The fields of `ga-hunts-ui` that may keep what they were set to. The others are as on a first visit. */
const SETTINGS_THAT_STAY: Readonly<Record<string, string>> = {
  basemap: 'the look of the map',
  accent: 'the site’s colour',
  filtersHidden: 'the look of the page',
  filterSections: 'which sections of the filters are open, not what is picked in them',
  notCounted: 'staff said it of the device, for when nobody is signed in too',
};
/** Workbox's own: the site's public files. */
const PRECACHE = 'workbox-precache-v2-https://example.org/';

/** The browser's databases by name, each with its records: jsdom has none. */
const databases = vi.hoisted(() => new Map<string, Map<string, unknown>>());
vi.mock('idb-keyval', () => {
  type Store = Map<string, unknown>;
  const createStore = (name: string): Store => {
    const records = databases.get(name) ?? new Map<string, unknown>();
    databases.set(name, records);
    return records;
  };
  // The library's own database, when a call names none.
  const own = (store?: Store): Store => store ?? createStore('keyval-store');
  return {
    createStore,
    entries: (store?: Store) => Promise.resolve([...own(store)]),
    get: (key: string, store?: Store) => Promise.resolve(own(store).get(key)),
    getMany: (keys: string[], store?: Store) => Promise.resolve(keys.map((key) => own(store).get(key))),
    set: (key: string, value: unknown, store?: Store) => Promise.resolve(void own(store).set(key, value)),
    delMany: (keys: string[], store?: Store) => {
      for (const key of keys) own(store).delete(key);
      return Promise.resolve();
    },
    promisifyRequest: () => Promise.resolve(),
  };
});
// Their part here is only to keep and serve the public files.
vi.mock('workbox-core', () => ({ clientsClaim: vi.fn() }));
vi.mock('workbox-precaching', () => ({
  cleanupOutdatedCaches: vi.fn(),
  createHandlerBoundToURL: vi.fn(),
  precacheAndRoute: vi.fn(),
}));
vi.mock('workbox-routing', () => ({ NavigationRoute: vi.fn(), registerRoute: vi.fn() }));

const sources = Object.entries(
  import.meta.glob<string>('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }),
).map(([path, text]) => ({ path: path.replace('../../src/', ''), text }));
const modules = import.meta.glob('../../src/**/*.{ts,tsx}');

/** The names of every cache the site opens. Throws on one this can't read, so none goes unseen. */
function cacheNames(files: typeof sources): string[] {
  return files.flatMap(({ path, text }) =>
    [...text.matchAll(/caches\s*\.\s*open\(\s*([^)]*?)\s*\)|\bcacheName:\s*([^,}\s]+)/g)].map((match) => {
      const name = match[1] ?? match[2] ?? '';
      const literal = /^'([^']+)'$/.exec(name)?.[1];
      const constant = /^\w+$/.test(name) ? new RegExp(`const ${name} = '([^']+)'`).exec(text)?.[1] : undefined;
      const found = literal ?? constant;
      if (found === undefined) throw new Error(`${path}: name the cache "${name}" in a constant of the same file`);
      return found;
    }),
  );
}

/** The names under which the site's stores (zustand) are kept. Throws on one this can't read. */
function storeNames(files: typeof sources): string[] {
  return files.flatMap(({ path, text }) => {
    if (!text.includes("from 'zustand/middleware'")) return [];
    const names = [...text.matchAll(/\bname: '([^']+)'/g)].map((match) => match[1] ?? '');
    const stores = [...text.matchAll(/\bpersist\(/g)];
    if (names.length !== stores.length)
      throw new Error(`${path}: write each store's name as name: '…', and nothing else so`);
    return names;
  });
}

/** What `ga-hunts-ui` holds now, field by field. */
const savedSettings = (): Record<string, unknown> =>
  (JSON.parse(localStorage.getItem('ga-hunts-ui') ?? '{}') as { state?: Record<string, unknown> }).state ?? {};

/** The site's own files, loaded anew: test/setup.ts loads some of them before the databases above are in place. */
async function loadSite() {
  vi.resetModules();
  return {
    ...(await import('../../src/app/App')),
    ...(await import('../../src/app/providers')),
    ...(await import('../../src/app/router')),
    ...(await import('../../src/notify/notNow')),
    ...(await import('../../src/state/calendarReturn')),
    ...(await import('../../src/state/ui')),
    ...(await import('../../src/trips/phoneStore')),
  };
}
let site: Awaited<ReturnType<typeof loadSite>>;

const worker = { listeners: [] as ((event: unknown) => void)[] };
const cacheStorage = new Set<string>();
const server = setupServer();

beforeAll(async () => {
  server.listen({ onUnhandledFrame: 'error' });
  site = await loadSite();
  vi.stubGlobal('caches', {
    has: (name: string) => Promise.resolve(cacheStorage.has(name)),
    delete: (name: string) => Promise.resolve(cacheStorage.delete(name)),
  });
  // The real worker, run in this page: what it does with the page's messages is what counts.
  Object.assign(self, { __WB_MANIFEST: [], skipWaiting: () => Promise.resolve() });
  const add = vi.spyOn(self, 'addEventListener').mockImplementation((type: string, listener: unknown) => {
    if (type === 'message') worker.listeners.push(listener as (event: unknown) => void);
  });
  await modules['../../src/sw/sw.ts']?.();
  add.mockRestore();
});
afterEach(() => {
  server.resetHandlers();
  cacheStorage.clear();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

describe('what the site keeps in the browser', () => {
  it('goes into databases and caches that this test can see', async () => {
    // `createStore` of `idb-keyval` is the one way to a database: the mock above names each.
    const others = sources.filter(({ text }) => /\bindexedDB\s*\.\s*open|\bopenDB\(|from 'idb'/.test(text));
    expect(others.map((f) => f.path)).toEqual([]);
    // Its strategies open caches of their own, named by a setting that can be left out.
    expect(sources.filter(({ text }) => /from 'workbox-(?:strategies|recipes)'/.test(text)).map((f) => f.path)).toEqual(
      [],
    );

    for (const { path, text } of sources) if (text.includes("'idb-keyval'")) await modules[`../../src/${path}`]?.();
    expect([...databases.keys()].sort()).toEqual(
      ['ga-hunts-check-ins', 'ga-hunts-photo-uploads', 'ga-hunts-trips', ...Object.keys(PUBLIC_STORES)].sort(),
    );
    expect(cacheNames(sources)).toContain('ga-hunts-trip-photos');
    expect(() => cacheNames([{ path: 'x.ts', text: 'caches.open(nameOf(user))' }])).toThrow(/x\.ts/);
  });

  it('goes into `localStorage` and `sessionStorage` only through stores that this test can see', () => {
    expect(storeNames(sources).sort()).toEqual(Object.keys(STAYS).slice(0, 3).sort());
    const store = "import { persist } from 'zustand/middleware'; persist(make, { name: nameOf(user) })";
    expect(() => storeNames([{ path: 'x.ts', text: store }])).toThrow(/x\.ts/);
    // Written to directly, or handed on: only `createJSONStorage(() => localStorage)` may name them in code.
    const direct =
      /\b(?:local|session)Storage\s*(?:\??\.\s*\w|\[)|(?<!createJSONStorage\(\(\) => )\b(?:local|session)Storage\s*[),;]/;
    expect(direct.test("window.localStorage.setItem('a', 'b')")).toBe(true);
    expect(direct.test('const kept = sessionStorage;')).toBe(true);
    const others = sources.filter(({ text }) => direct.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
    expect(others.map((f) => f.path)).toEqual([]);
  });

  it('is gone after signing out, although the site’s own note says that nothing is on the phone', async () => {
    const { App, createAppRouter, createQueryClient, keepCheckIn, keepPhotoUpload, saveTrip } = site;
    const { useCalendarReturn, useNotNow, useUiStore } = site;
    const phone = addServiceWorker();
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name }) }),
      ...tripHandlers(() => samTrip(), []),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
      http.post('*/api/auth/sign-out', () => {
        server.use(meHandler());
        return HttpResponse.json({ success: true });
      }),
    );
    // Only now: the test server's handlers above would look for a real one.
    vi.stubGlobal('indexedDB', {});
    render(<App router={createAppRouter('/trips')} queryClient={createQueryClient({ retry: false })} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Account menu/ }));

    // One of each, that signing out doesn't wait for: the site refused them.
    const blob = new Blob(['jpeg']);
    const at = new Date().toISOString();
    await saveTrip({ user: { id: SAM.id, name: SAM.name }, trip: samTrip(), log: [], lands: [], at });
    await keepPhotoUpload({
      key: '5/8',
      userId: SAM.id,
      tripId: 5,
      photoId: 8,
      thumb: blob,
      full: blob,
      attempts: 1,
      error: 'No',
    });
    await keepCheckIn({
      client_id: 'tap-00001',
      user_id: SAM.id,
      trip_id: 5,
      at,
      said: { draft: { what: 'home' } },
      shown: { state: 'home', place: null, back_by: null },
      phone: null,
      tried: true,
      by_itself: false,
      refused: 'No',
    });
    const kept = [...databases.keys()].filter((name) => !(name in PUBLIC_STORES));
    expect(kept).not.toEqual([]);
    // A new database: put something of Sam's in it above.
    expect(kept.filter((name) => databases.get(name)?.size === 0)).toEqual([]);
    for (const name of [PRECACHE, ...cacheNames(sources)]) cacheStorage.add(name);
    useNotNow.getState().say(5);
    useCalendarReturn.getState().set({ view: 'calendar', cal: 'mine' });
    useUiStore.setState({
      userLocation: { lat: 33.748997, lon: -84.387985, source: 'gps', accuracyMeters: 12 },
      basemap: 'topo',
      accent: 'river',
      shareWithLocation: true,
      filtersHidden: true,
      filterSections: ['distance'],
      pushFor: SAM.id,
      notCounted: true,
      tripsOnPhone: false,
    });
    const first: Readonly<Record<string, unknown>> = { ...useUiStore.getInitialState() };
    const set = (): string[] =>
      Object.entries(savedSettings()).flatMap(([field, value]) =>
        JSON.stringify(value) === JSON.stringify(first[field]) ? [] : [field],
      );
    // A new setting: give it a value of Sam's above.
    expect(Object.keys(savedSettings()).filter((field) => !set().includes(field))).toEqual(['tripsOnPhone']);
    // Another tab said that they were gone, and this one hasn't heard that they signed in again: the page is still Sam's.
    useUiStore.setState({ wasSignedIn: false, signedInAs: null });

    await user.click(await screen.findByRole('menuitem', { name: 'Sign out', hidden: true }));
    await waitFor(() => {
      expect(kept.filter((name) => databases.get(name)?.size !== 0)).toEqual([]);
      expect(phone.told).not.toEqual([]);
    });
    await waitFor(() => {
      for (const data of phone.told.splice(0)) {
        for (const listener of worker.listeners) listener({ data, waitUntil: () => undefined });
      }
      expect([...cacheStorage]).toEqual([PRECACHE]);
    });
    await waitFor(() => {
      expect(set().sort()).toEqual(Object.keys(SETTINGS_THAT_STAY).sort());
    });
    const storages = [localStorage, sessionStorage];
    expect(storages.flatMap((storage) => Object.keys(storage)).filter((key) => !(key in STAYS))).toEqual([]);
    const texts = storages.flatMap((storage) => Object.values(storage) as string[]).join('\n');
    for (const theirs of ['33.7', '-84.3', SAM.name, `"${SAM.id}"`]) expect(texts).not.toContain(theirs);
    phone.remove();
  });
});

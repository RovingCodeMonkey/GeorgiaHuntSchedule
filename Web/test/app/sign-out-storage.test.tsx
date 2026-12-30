/**
 * Everything the site can keep in this browser's databases and caches, and that signing out empties it. A new store is in here
 * by itself: it is empty after signing out, or it is named in `PUBLIC_STORES` with the reason.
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
    'the saved copy of public answers: `shouldDehydratePublicQuery` lets nothing personal in (queryPersist.test.ts)',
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

/** The site's own files, loaded anew: test/setup.ts loads some of them before the databases above are in place. */
async function loadSite() {
  vi.resetModules();
  return {
    ...(await import('../../src/app/App')),
    ...(await import('../../src/app/providers')),
    ...(await import('../../src/app/router')),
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

  it('is gone after signing out, although the site’s own note says that nothing is on the phone', async () => {
    const { App, createAppRouter, createQueryClient, keepCheckIn, keepPhotoUpload, saveTrip, useUiStore } = site;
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
    useUiStore.setState({ tripsOnPhone: false });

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
    phone.remove();
  });
});

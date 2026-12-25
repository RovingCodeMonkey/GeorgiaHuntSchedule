import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStores } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { HUNT_SORT_KEYS, type Stores } from '../../src/domain/stores.js';
import type { AreaSearchResponse, HuntSearchResponse } from '../../src/http/rpc.js';
import { openDatabase, type Database } from '../../src/infra/db/index.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

/** A small seeded generator (mulberry32), so a failure repeats. */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const FILTERS: readonly object[] = [
  {},
  { animal: ['Deer'] },
  { animal: ['Deer'], weapon: ['Archery'], start_date: '2026-10-17', end_date: '2026-10-17' },
  { animal: ['Deer'], rut_stage: ['peak'] },
  { animal: ['Bear', 'Turkey'] },
  { animal_group: ['small-game'], hide_specialty: true },
  { animal_group: ['small-game'], animal: ['Deer'], start_date: '2026-11-01', end_date: '2026-12-15' },
  { start_date: '2026-12-01', end_date: '2026-12-31', include_undated: true },
  { hide_specialty: true, specialty: ['Quota'], only_specialty: true },
  { land_change: ['new', 'expanded'] },
  { county: ['Jasper', 'Jones'] },
  { animal: ['Deer'], specification: ['Antlerless Only'] },
];
const SEASONS = [2026, 2026, 'latest', 2025, []];
const RADII = [undefined, undefined, 5, 50, 150];
const MARKS = [undefined, ['none', 'interested', 'going'], ['going', 'interested'], ['ignored'], ['none']];

/**
 * Searches near a point or with marks are sorted in memory from shared lists (`HuntLists`), with the SQL search as the
 * reference. Both answer here, over the real booklets: `lists` as the app runs, and `sql` with a data version that never
 * stands still, for which no shared value may be used.
 */
describe('searches from the shared lists', () => {
  let dir: string;
  let database: Database;
  let lists: AuthApp;
  let sql: AuthApp;
  let cookie: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-lists-'));
    const url = `sqlite:${join(dir, 'hunts.db')}`;
    const config = loadConfig({ DATABASE_URL: url, LLM_PROVIDER: 'none' });
    await (await openStores(config, georgiaProfile, createLogger('error'))).close();
    database = openDatabase(url);
    const limits = { PUBLIC_REQUESTS_PER_MINUTE: '1000000' };
    lists = authApp(limits, {}, database);
    let version = 0;
    // Its facts would be read again for each search, for an answer that is then dropped: give it none.
    const hunts = Object.create(database.stores.hunts) as Stores['hunts'];
    hunts.huntFacts = () => Promise.resolve([]);
    const restless: Stores = { ...database.stores, hunts, dataVersion: () => Promise.resolve(String(++version)) };
    sql = authApp(limits, {}, { ...database, stores: restless });

    const user = await signedInUser(lists, { email: 'ann@example.org', role: 'user' });
    cookie = user.cookie;
    const found = await database.stores.hunts.searchHunts({ seasonStartYears: [2026] }, { limit: 5000 });
    for (const [i, hunt] of found.hunts.entries()) {
      if (i % 97 !== 0) continue;
      await database.stores.marks.set(
        user.userId,
        hunt.id,
        (['going', 'interested', 'ignored'] as const)[i % 3] ?? 'going',
      );
    }
  }, 180_000);
  afterAll(async () => {
    await database.stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ask = async (app: AuthApp, path: string, json: object, signedIn: boolean): Promise<unknown> => {
    const res = await app.request(`/api/hunts/${path}`, { json, ...(signedIn ? { cookie } : {}) });
    expect(res.status, JSON.stringify(json)).toBe(200);
    return res.json();
  };

  it('gives the hunts, order, distances and totals of the SQL search, for every sort', async () => {
    const random = randomFrom(20261223);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    let found = 0;
    const search = async (sort: string[], near: boolean): Promise<void> => {
      const signedIn = !near || random() < 0.4;
      const marks = signedIn ? pick(MARKS) : undefined;
      const body = {
        ...pick(FILTERS),
        season: pick(SEASONS),
        scope: 'public',
        ...(near ? { lat: 30.5 + random() * 4.5, lon: -85.5 + random() * 4.5, radius_miles: pick(RADII) } : {}),
        ...(marks ? { marks } : {}),
      };
      const page = { sort, limit: 10, offset: pick([0, 0, 10, 40]) };
      const expected = (await ask(sql, 'search', { ...body, ...page }, signedIn)) as HuntSearchResponse;
      expect(await ask(lists, 'search', { ...body, ...page }, signedIn), JSON.stringify({ body, page })).toEqual(
        expected,
      );
      expect(
        await ask(lists, 'areas/search', { ...body, ...page }, signedIn),
        `areas ${JSON.stringify({ body, page })}`,
      ).toEqual(await ask(sql, 'areas/search', { ...body, ...page }, signedIn));
      if (expected.hunts.length > 0) found += 1;
      if (random() < 0.25) {
        for (const path of ['locations/search', 'quick-filters/search', 'names/search']) {
          expect(await ask(lists, path, body, signedIn), `${path} ${JSON.stringify(body)}`).toEqual(
            await ask(sql, path, body, signedIn),
          );
        }
      }
    };
    for (const key of HUNT_SORT_KEYS) {
      for (const first of [key, `-${key}`]) {
        const near = key === 'distance';
        await search([first], true);
        await search([first, pick(['-start_date', 'counties', 'avg_success'])], true);
        await search([first, 'location_name'], near || random() < 0.5);
      }
    }
    for (let i = 0; i < 20; i++) await search([], true);
    // Most of them have to find something to prove anything.
    expect(found).toBeGreaterThan(80);
  }, 180_000);

  describe('areas', () => {
    const DEC_22 = {
      season: 2026,
      scope: 'public',
      hide_specialty: true,
      start_date: '2026-12-22',
      end_date: '2026-12-22',
    };
    const ATLANTA = { lat: 33.75, lon: -84.39 };
    const key = (landId: number | null, name: string): string => (landId === null ? name : String(landId));

    it.each([
      ['soonest', { sort: ['start_date', 'location_name'] }],
      ['by name, last first', { sort: ['-location_name'] }],
      ['nearest', { ...ATLANTA, sort: ['distance', 'start_date'] }],
      ['nearest within 60 miles', { ...ATLANTA, radius_miles: 60 }],
    ])('puts each area where its first hunt is, and counts them all: %s', async (_name, order) => {
      const body = { ...DEC_22, ...order };
      // The most hunts one search gives; the day has more, so the last area may be cut short.
      const { hunts, total } = (await ask(sql, 'search', { ...body, limit: 1000 }, false)) as HuntSearchResponse;
      const areas = (await ask(lists, 'areas/search', { ...body, limit: 1000 }, false)) as AreaSearchResponse;
      const inOrder = [...new Set(hunts.map((h) => key(h.public_land_id, h.location_name)))];
      expect(inOrder.length).toBeGreaterThan(10);
      expect(areas.areas.slice(0, inOrder.length).map((a) => key(a.public_land_id, a.name))).toEqual(inOrder);
      expect(areas.hunt_total).toBe(total);
      expect(areas.areas.reduce((sum, a) => sum + a.hunt_count, 0)).toBe(total);
      expect(areas.total).toBe(areas.areas.length);

      const second = (await ask(
        lists,
        'areas/search',
        { ...body, limit: 10, offset: 10 },
        false,
      )) as AreaSearchResponse;
      expect(second).toEqual({ ...areas, limit: 10, offset: 10, areas: areas.areas.slice(10, 20) });
    });

    it('finds as many hunts for an area as its card says, with `public_land` or the listing’s name', async () => {
      const { areas } = (await ask(lists, 'areas/search', { ...DEC_22, limit: 1000 }, false)) as AreaSearchResponse;
      const loose = areas.filter((a) => a.public_land_id === null);
      for (const area of [...areas.slice(0, 5), ...loose]) {
        const one =
          area.public_land_id === null ? { location_name: [area.name] } : { public_land: [area.public_land_id] };
        const found = (await ask(lists, 'search', { ...DEC_22, ...one }, false)) as HuntSearchResponse;
        expect(found.total, area.name).toBe(area.hunt_count);
      }
    });

    it('is one card for Altamaha’s waterfowl area, which the booklet lists under four names', async () => {
      const year = { season: 2026, scope: 'public', limit: 1000 };
      const { areas } = (await ask(lists, 'areas/search', year, false)) as AreaSearchResponse;
      const altamaha = areas.filter((a) => /^Altamaha.*Waterfowl/.test(a.name));
      expect(altamaha.map((a) => a.name)).toEqual(['Altamaha WMA— Waterfowl Management Area']);
      const { hunts } = (await ask(
        lists,
        'search',
        { ...year, public_land: [altamaha[0]?.public_land_id] },
        false,
      )) as HuntSearchResponse;
      expect(new Set(hunts.map((h) => h.location_name)).size).toBe(4);
      expect(altamaha[0]?.hunt_count).toBe(hunts.length);
    });

    it('says what a card shows besides its lines: the CWD notice with deer, and where the map apps go', async () => {
      const body = { season: 2026, scope: 'public', limit: 1000 };
      const { areas } = (await ask(lists, 'areas/search', body, false)) as AreaSearchResponse;
      const noticed = areas.filter((a) => a.notices.length > 0);
      expect(noticed.length).toBeGreaterThan(0);
      for (const area of noticed) expect(area.lines.map((l) => l.label)).toContain('Deer');
      expect(areas.filter((a) => a.land_map !== null).length).toBeGreaterThan(100);
      const birds = { ...body, animal_group: ['migratory-birds'] };
      const without = (await ask(lists, 'areas/search', birds, false)) as AreaSearchResponse;
      expect(without.areas.flatMap((a) => a.notices)).toEqual([]);
    });
  });
});

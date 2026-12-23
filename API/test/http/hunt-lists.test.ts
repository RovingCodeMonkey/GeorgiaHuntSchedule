import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStores } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { HUNT_SORT_KEYS, type Stores } from '../../src/domain/stores.js';
import type { HuntSearchResponse } from '../../src/http/rpc.js';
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
});

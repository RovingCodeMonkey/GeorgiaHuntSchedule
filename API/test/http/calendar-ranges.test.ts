import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { CalendarRangesResponse, HuntSearchResponse } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const RANGES = [
  { from: '2026-09-12', to: '2026-09-13' },
  { from: '2026-10-16', to: '2026-10-17' },
  { from: '2026-12-24', to: '2027-01-03' },
  { from: '2027-05-16', to: '2027-05-20' },
  { from: '2026-09-01', to: '2027-05-31' },
];

describe('POST /api/hunts/calendar/ranges/search', () => {
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => {
    const stores = memoryStores();
    await seedHunts(stores);
    app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
  });

  const post = (path: string, json: object) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) });
  const ranges = async (json: object) =>
    ((await (await post('/api/hunts/calendar/ranges/search', json)).json()) as CalendarRangesResponse).ranges;
  const listCount = async (json: object, from: string, to: string) =>
    (
      (await (
        await post('/api/hunts/search', { ...json, start_date: from, end_date: to, limit: 1 })
      ).json()) as HuntSearchResponse
    ).hunt_total;

  it.each([
    ['no filter', { season: [2026] }],
    ['an animal', { season: [2026], animal: ['Deer'] }],
    ['an animal group', { season: [2026], animal_group: ['big-game'] }],
    ['a weapon and the statewide side', { season: [2026], scope: 'statewide', weapon: ['Small Game Weapons'] }],
    ['a place nearby', { season: [2026], lat: 33.0, lon: -84.0, radius_miles: 10 }],
  ])('gives each run the List’s own count, with %s', async (_name, body) => {
    const counted = await ranges({ ...body, ranges: RANGES });
    expect(counted.map((r) => ({ from: r.from, to: r.to }))).toEqual(RANGES);
    for (const r of counted) expect(r.hunts).toBe(await listCount(body, r.from, r.to));
    expect(counted.some((r) => r.hunts > 0)).toBe(true);
  });

  it('ignores the search’s own dates and keeps the order asked', async () => {
    const counted = await ranges({
      season: [2026],
      start_date: '2026-11-01',
      end_date: '2026-11-02',
      ranges: [RANGES[2], RANGES[0]],
    });
    expect(counted.map((r) => r.from)).toEqual(['2026-12-24', '2026-09-12']);
  });

  it('refuses no runs, too many, and a run that ends before it starts', async () => {
    const many = Array.from({ length: 201 }, () => ({ from: '2026-09-12', to: '2026-09-12' }));
    for (const bad of [[], many, [{ from: '2026-09-13', to: '2026-09-12' }]]) {
      expect((await post('/api/hunts/calendar/ranges/search', { season: [2026], ranges: bad })).status).toBe(400);
    }
  });
});

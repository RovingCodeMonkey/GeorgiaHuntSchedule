import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Stores } from '../../src/domain/stores.js';
import type { FilterOptionsResponse, QuickFiltersResponse } from '../../src/http/routes/hunts.js';
import { createLogger } from '../../src/lib/logger.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

describe('POST /api/hunts/quick-filters/search', () => {
  let app: ReturnType<typeof createApp>;
  let stores: Stores;

  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
    app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
  });

  // What the Web sends: a quick filter's search without its animal (Open soon from Sep 10, 2026).
  const SOON = {
    season: 2026,
    scope: 'public',
    hide_specialty: true,
    start_date: '2026-09-10',
    end_date: '2026-09-24',
  } as const;

  const counts = async (body: object): Promise<Record<string, number>> => {
    const res = await app.request('/api/hunts/quick-filters/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as QuickFiltersResponse;
    return Object.fromEntries(json.quick_filters.map((q) => [q.key, q.hunt_count]));
  };

  it('answers every profile entry in order, with its icon, 0 included', async () => {
    const res = await app.request('/api/hunts/quick-filters/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(SOON),
    });
    const json = (await res.json()) as QuickFiltersResponse;
    expect(json.quick_filters).toEqual([
      { key: 'deer', label: 'Deer', animal: 'Deer', group: null, icon: 'deer', hunt_count: 1 },
      { key: 'bear', label: 'Bear', animal: 'Bear', group: null, icon: 'bear', hunt_count: 0 },
      { key: 'turkey', label: 'Turkey', animal: 'Turkey', group: null, icon: 'turkey', hunt_count: 0 },
      {
        key: 'migratory-birds',
        label: 'Migratory birds',
        animal: null,
        group: 'migratory-birds',
        icon: 'duck',
        hunt_count: 0,
      },
      { key: 'small-game', label: 'Small game', animal: null, group: 'small-game', icon: 'squirrel', hunt_count: 0 },
    ]);
  });

  it('counts what the button opens: the search total for the same body plus its animal', async () => {
    for (const [key, animal] of [
      ['deer', 'Deer'],
      ['bear', 'Bear'],
    ] as const) {
      for (const body of [
        SOON,
        { ...SOON, hide_specialty: false },
        { ...SOON, start_date: '2026-11-01', end_date: '2026-11-30' },
      ]) {
        const search = await app.request('/api/hunts/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, animal: [animal] }),
        });
        const { total } = (await search.json()) as { total: number };
        expect((await counts(body))[key]).toBe(total);
      }
    }
  });

  it('follows the specialty rule, the side and undated hunts like the search', async () => {
    // The Youth bear hunt shows only without the specialty rule.
    expect((await counts({ ...SOON, hide_specialty: false })).bear).toBe(1);
    // The statewide squirrel season isn't on public land.
    expect((await counts({ ...SOON, scope: 'statewide' }))['small-game']).toBe(1);
    // The undated dove hunt counts only when undated hunts are asked for.
    expect((await counts({ ...SOON, include_undated: true }))['migratory-birds']).toBe(1);
  });

  it("ignores the body's own animals, groups, sort and paging", async () => {
    const plain = await counts(SOON);
    expect(
      await counts({ ...SOON, animal: ['Bear'], animal_group: ['trapping'], sort: ['-recommended'], limit: 1 }),
    ).toEqual(plain);
  });

  it('needs a sign-in for marked counts', async () => {
    const res = await app.request('/api/hunts/quick-filters/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...SOON, marks: ['going'] }),
    });
    expect(res.status).toBe(401);
  });

  it('lists the entries without counts in the filter options', async () => {
    const res = await app.request('/api/hunts/filters');
    const json = (await res.json()) as FilterOptionsResponse;
    expect(json.quickFilters.map((q) => [q.key, q.icon])).toEqual([
      ['deer', 'deer'],
      ['bear', 'bear'],
      ['turkey', 'turkey'],
      ['migratory-birds', 'duck'],
      ['small-game', 'squirrel'],
    ]);
    expect(json.quickFilters[3]).toEqual({
      key: 'migratory-birds',
      label: 'Migratory birds',
      animal: null,
      group: 'migratory-birds',
      icon: 'duck',
    });
  });
});

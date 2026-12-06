import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DataLoad } from '../../src/domain/data-sources.js';
import type { HarvestSource } from '../../src/domain/harvest.js';
import type { HarvestStatsResponse } from '../../src/http/routes/harvest-stats.js';
import { createLogger } from '../../src/lib/logger.js';
import { importHarvestStats } from '../../src/services/harvest-stats.js';
import { authApp, signedInUser } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const FETCH = '/api/admin/data/sources/wma-summaries/fetch';

/** One 2025 deer archery row at the fixture's "Near WMA" (its hunt runs Sep 13–Oct 17). */
const SOURCE: HarvestSource = {
  fetchSeason: (year) =>
    Promise.resolve(
      year === 2025
        ? [
            {
              objectId: 1,
              wmaName: 'Near WMA',
              hunt: 'Deer Archery Either Sex',
              numHunters: 50,
              numBucks: 4,
              numDoes: 6,
              totalDeer: 10,
              totalBears: 0,
            },
          ]
        : [],
    ),
};

describe('harvest statistics over HTTP', () => {
  it('fetches a season through the data sources (staff), applies it and serves it publicly', async () => {
    const ctx = authApp({}, { harvestSource: SOURCE });
    const ids = await seedHunts(ctx.stores);
    const { cookie } = await signedInUser(ctx, { totp: true });

    const res = await ctx.request(FETCH, { json: { season: 2025 }, cookie });
    expect(res.status).toBe(201);
    const load = (await res.json()) as DataLoad;
    expect(load).toMatchObject({ status: 'staged', origin: 'fetch', seasonStartYear: 2025 });
    expect(load.preview.counts).toEqual({ added: 1, changed: 0, removed: 0, unchanged: 0 });
    expect(load.preview.facts).toContainEqual({ label: 'Hunts they describe', value: 1 });
    expect((await ctx.request('/api/harvest-stats')).status).toBe(200);
    const applied = await ctx.request(`/api/admin/data/loads/${String(load.id)}/apply`, { json: {}, cookie });
    expect(applied.status).toBe(200);
    expect(((await applied.json()) as DataLoad).status).toBe('applied');

    const list = await ctx.request('/api/harvest-stats');
    const body = (await list.json()) as HarvestStatsResponse;
    expect(body.season).toBe(2025);
    expect(body.seasons).toEqual([2025]);
    expect(body.stats).toEqual([
      expect.objectContaining({
        publicLandName: 'Near WMA',
        animal: 'Deer',
        weaponType: 'Archery',
        startDate: null,
        hunterNumber: 50,
        harvestedMale: 4,
        harvestedFemale: 6,
        harvestedTotal: 10,
        huntIds: [ids.get('nearDeerArchery2025')],
      }),
    ]);

    const byHunt = await ctx.request(
      `/api/harvest-stats?hunt_id=${String(ids.get('nearDeerArchery2025'))}&animal=Deer`,
    );
    expect(((await byHunt.json()) as HarvestStatsResponse).stats).toHaveLength(1);
    const otherSeason = await ctx.request('/api/harvest-stats?season=2024');
    expect(((await otherSeason.json()) as HarvestStatsResponse).stats).toEqual([]);
  });

  it('answers 404 for a season the source has nothing for, and refuses bad years', async () => {
    const ctx = authApp({}, { harvestSource: SOURCE });
    const { cookie } = await signedInUser(ctx, { totp: true });
    expect((await ctx.request(FETCH, { json: { season: 2024 }, cookie })).status).toBe(404);
    expect((await ctx.request(FETCH, { json: { season: 1999 }, cookie })).status).toBe(400);
    expect((await ctx.request(FETCH, { json: {}, cookie })).status).toBe(400);
  });

  it('is off without a source', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx, { totp: true });
    const res = await ctx.request(FETCH, { json: { season: 2025 }, cookie });
    expect(res.status).toBe(404);
  });

  it('serves several seasons at once, with tags and location type, revalidated by ETag', async () => {
    const ctx = authApp();
    await seedHunts(ctx.stores);
    const row = (objectId: number, hunt: string) => ({
      objectId,
      wmaName: 'Near WMA',
      hunt,
      numHunters: 20,
      numBucks: 2,
      numDoes: 1,
      totalDeer: 3,
      totalBears: 0,
    });
    const deps = { stores: ctx.stores, profile: georgiaProfile, logger: createLogger('error') };
    const actor = { userId: null, label: 'test', requestId: null };
    await importHarvestStats(
      2024,
      { ...deps, source: { fetchSeason: () => Promise.resolve([row(1, 'Deer Youth Archery Either Sex')]) } },
      actor,
    );
    await importHarvestStats(
      2025,
      { ...deps, source: { fetchSeason: () => Promise.resolve([row(2, 'Deer Archery Either Sex')]) } },
      actor,
    );

    const res = await ctx.request('/api/harvest-stats?season=2025&season=2024');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const body = (await res.json()) as HarvestStatsResponse;
    expect(body.season).toBe(2025);
    expect(body.seasons).toEqual([2024, 2025]);
    expect(body.stats.map((s) => [s.seasonStartYear, s.tags, s.locationType])).toEqual([
      [2024, ['Youth'], 'WMA'],
      [2025, [], 'WMA'],
    ]);

    const tag = res.headers.get('etag') ?? '';
    expect(tag).not.toBe('');
    const again = await ctx.request('/api/harvest-stats?season=2025&season=2024', {
      headers: { 'If-None-Match': tag },
    });
    expect(again.status).toBe(304);
    expect((await ctx.request('/api/harvest-stats?season=1999')).status).toBe(400);
  });

  it('lists nothing before any import', async () => {
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores: memoryStores(),
    });
    const body = (await (await app.request('/api/harvest-stats')).json()) as HarvestStatsResponse;
    expect(body).toEqual({ season: null, seasons: [], stats: [] });
  });
});

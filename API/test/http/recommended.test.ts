import { beforeAll, describe, expect, it } from 'vitest';
import type { HuntHarvestHistory } from '../../src/domain/harvest.js';
import { deerQuality, isSmallHunt, recommendScore } from '../../src/domain/recommend.js';
import type { FilterOptionsResponse, HuntSearchResponse } from '../../src/http/rpc.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';

/**
 * The 2026 deer hunts of the fixture: two at Near WMA (0 miles from the search point), one at Far
 * WMA (about 34.5 miles), one with no public land (unmeasured). Typical success is 15% for all.
 */
const TYPICAL = 0.15;

describe('sort=recommended', () => {
  let ctx: AuthApp;
  let labels: Map<string, number>;
  let ann: string;
  let bob: string;

  const id = (label: string): number => labels.get(label) ?? 0;
  const history = (label: string, avg: number, hunters: number): HuntHarvestHistory => ({
    huntId: id(label),
    lastSeason: 2025,
    lastStatId: null,
    lastHunters: hunters,
    lastHarvest: Math.round(avg * hunters),
    lastSuccess: avg,
    avgSuccess: avg,
    avgSeasons: 1,
    avgFirstSeason: 2025,
    typicalSuccess: TYPICAL,
  });

  beforeAll(async () => {
    ctx = authApp();
    labels = await seedHunts(ctx.stores);
    ann = (await signedInUser(ctx, { email: 'ann@example.org', role: 'user' })).cookie;
    bob = (await signedInUser(ctx, { email: 'bob@example.org', role: 'user' })).cookie;
  });

  const BODY = { season: 2026, animal: ['Deer'], lat: 33.0, lon: -84.0, sort: ['-recommended'] };
  const search = async (cookie?: string, body: object = BODY): Promise<{ res: Response; order: string[] }> => {
    const res = await ctx.request('/api/hunts/search', { json: body, ...(cookie ? { cookie } : {}) });
    expect(res.status).toBe(200);
    const data = (await res.clone().json()) as HuntSearchResponse;
    return { res, order: data.hunts.map((h) => h.source_text) };
  };

  it('ranks by quality × closeness like the pure function, unmeasured hunts last', async () => {
    // Near archery: 10% (quality 0.67); Far firearms: 18% (1.2) over 34.5 miles; Near firearms: no history (1).
    await ctx.stores.harvestStats.replaceHistory(
      [history('nearDeerArchery', 0.1, 300), history('farDeerFirearms', 0.18, 100)],
      '2026-12-08T00:00:00Z',
    );
    const { res, order } = await search();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(order).toEqual(['nearDeerFirearms', 'farDeerFirearms', 'nearDeerArchery', 'commaNameDeer']);

    // The SQL agrees with domain/recommend.ts on the measured hunts.
    const data = (await res.json()) as HuntSearchResponse;
    const scored = data.hunts
      .filter((h) => h.distance_miles !== null)
      .map((h) => ({
        label: h.source_text,
        score: recommendScore({
          quality: deerQuality(h.avg_success, h.avg_success === null ? null : TYPICAL),
          miles: h.distance_miles,
          small: isSmallHunt(h.animal, h.last_hunters),
        }),
      }));
    expect([...scored].sort((a, b) => b.score - a.score).map((s) => s.label)).toEqual(scored.map((s) => s.label));
  });

  it('gives deer hunts under 30 hunters the steeper distance curve', async () => {
    await ctx.stores.harvestStats.replaceHistory(
      [history('nearDeerArchery', 0.1, 300), history('farDeerFirearms', 0.18, 20)],
      '2026-12-08T00:00:00Z',
    );
    expect((await search()).order).toEqual(['nearDeerFirearms', 'nearDeerArchery', 'farDeerFirearms', 'commaNameDeer']);
  });

  it('ranks by quality alone without a search point', async () => {
    const { order } = await search(undefined, { season: 2026, animal: ['Deer'], sort: ['-recommended'] });
    expect(order.slice(0, 1)).toEqual(['farDeerFirearms']);
    expect(order.at(-1)).toBe('nearDeerArchery');
  });

  it('boosts the viewer’s own marks and lands, never another user’s', async () => {
    const mark = (label: string, status: string) =>
      ctx.request(`/api/me/marks/${String(id(label))}`, { method: 'PUT', json: { status }, cookie: ann });
    expect((await mark('nearDeerArchery', 'going')).status).toBe(200);
    // A bear hunt at Far WMA: its deer hunt gets the land boost (0.65 × 1.25 > 0.67).
    expect((await mark('farBearArchery', 'interested')).status).toBe(200);

    expect((await search(ann)).order).toEqual([
      'nearDeerArchery',
      'nearDeerFirearms',
      'farDeerFirearms',
      'commaNameDeer',
    ]);
    const base = ['nearDeerFirearms', 'nearDeerArchery', 'farDeerFirearms', 'commaNameDeer'];
    expect((await search(bob)).order).toEqual(base);
    expect((await search()).order).toEqual(base);

    // An Ignored hunt gets no boost, and gives its land none.
    await ctx.request(`/api/me/marks/${String(id('nearDeerArchery'))}`, {
      method: 'PUT',
      json: { status: 'ignored' },
      cookie: bob,
    });
    expect((await search(bob)).order).toEqual(base);
  });

  it('lists the animals it rates with the filter options', async () => {
    const res = await ctx.request('/api/hunts/filters?scope=public');
    expect(((await res.json()) as FilterOptionsResponse).recommendAnimals).toEqual(['Deer', 'Bear', 'Turkey']);
  });
});

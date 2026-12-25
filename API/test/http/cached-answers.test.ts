import { gunzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FilterOptionsResponse,
  HuntSearchResponse,
  SeasonAreasResponse,
  SeasonOverviewResponse,
  SeasonPageResponse,
} from '../../src/http/rpc.js';
import { ResponseCache } from '../../src/http/response-cache.js';
import type { LogFields, Logger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';

const ACTOR = { userId: null, label: 'test', requestId: null };

/** A logger that keeps the request lines. */
function recorder(): { logger: Logger; requests: LogFields[] } {
  const requests: LogFields[] = [];
  const quiet = (): void => undefined;
  const logger: Logger = {
    debug: quiet,
    warn: quiet,
    error: quiet,
    info: (msg, fields) => {
      if (msg === 'request' && fields) requests.push(fields);
    },
    child: () => logger,
  };
  return { logger, requests };
}

describe('public answers through the cache', () => {
  let ctx: AuthApp;
  let labels: Map<string, number>;
  let requests: LogFields[];

  beforeEach(async () => {
    const log = recorder();
    requests = log.requests;
    ctx = authApp({}, { logger: log.logger });
    labels = await seedHunts(ctx.stores);
  });

  const id = (label: string): number => labels.get(label) ?? 0;
  const post = async (path: string, json: object, cookie?: string): Promise<Response> => {
    const res = await ctx.request(path, { json, ...(cookie ? { cookie } : {}) });
    expect(res.status, path).toBe(200);
    return res;
  };
  const search = async (json: object, cookie?: string): Promise<HuntSearchResponse> =>
    (await (await post('/api/hunts/search', json, cookie)).json()) as HuntSearchResponse;
  /** How the last request was answered, as the log has it. */
  const last = (): unknown => requests.at(-1)?.cache;
  const user = async (name: string): Promise<string> =>
    (await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' })).cookie;
  const mark = (cookie: string, label: string, status: string) =>
    ctx.request(`/api/me/marks/${String(id(label))}`, { method: 'PUT', json: { status }, cookie });

  it('answers a repeated search from the cache, however its lists are ordered, but not another sort or page', async () => {
    const first = await search({ season: [2026], animal: ['Deer', 'Bear'], sort: ['start_date'] });
    expect(last()).toBe('miss');
    await search({ animal: ['Bear', 'Deer', 'Bear'], season: 2026, sort: ['start_date'] });
    const third = await search({ season: '2026', animal: ['Bear', 'Deer'], sort: ['start_date'] });
    expect(last()).toBe('hit');
    expect(third).toEqual(first);

    await search({ season: 2026, animal: ['Bear', 'Deer'], sort: ['-start_date'] });
    expect(last()).toBe('miss');
    await search({ season: 2026, animal: ['Bear', 'Deer'], sort: ['start_date'], offset: 1 });
    expect(last()).toBe('miss');
    // GET and POST are one search.
    await ctx.request('/api/hunts?season=2026&animal=Deer&animal=Bear&sort=start_date');
    expect(last()).toBe('hit');
  });

  it.each([
    ['/api/hunts/areas/search', {}],
    ['/api/hunts/locations/search', {}],
    ['/api/hunts/names/search', {}],
    ['/api/hunts/quick-filters/search', {}],
    ['/api/hunts/calendar/search', { from: '2026-09-06', to: '2026-09-12' }],
    ['/api/hunts/calendar/month/search', { from: '2026-08-31', to: '2026-10-11' }],
    ['/api/hunts/calendar/months/search', {}],
  ])('keeps %s, each endpoint and window apart', async (path, window) => {
    const body = { season: 2026, scope: 'public', ...window };
    const first = await (await post(path, body)).json();
    expect(last()).toBe('miss');
    await post(path, body);
    expect(await (await post(path, body)).json()).toEqual(first);
    expect(last()).toBe('hit');
    if ('from' in body) {
      await post(path, { ...body, from: '2026-09-07' });
      expect(last()).toBe('miss');
    }
    await search({ season: 2026, scope: 'public' });
    expect(last()).toBe('miss');
  });

  it.each([
    ['search', {}],
    ['areas/search', {}],
    ['locations/search', {}],
    ['names/search', {}],
    ['quick-filters/search', {}],
    ['calendar/search', { from: '2026-09-06', to: '2026-09-12' }],
    ['calendar/month/search', { from: '2026-08-31', to: '2026-10-11' }],
  ])('answers %s for the latest hunt year as for that year, from one stored answer', async (path, window) => {
    const ask = async (season: string | number): Promise<unknown> =>
      (await post(`/api/hunts/${path}`, { season, ...window })).json();
    const named = await ask(2026);
    expect(await ask('latest')).toEqual(named);
    await ask('Latest');
    expect(last()).toBe('hit');
  });

  it('never keeps a search with a location, the free-day counts or a download', async () => {
    const near = { season: 2026, lat: 33, lon: -84, radius_miles: 50, sort: ['distance'] };
    for (const path of ['search', 'areas/search', 'locations/search', 'names/search', 'quick-filters/search']) {
      for (let i = 0; i < 3; i++) {
        await post(`/api/hunts/${path}`, near);
        expect(last()).toBe('skip');
      }
    }
    const ranges = { season: 2026, ranges: [{ from: '2026-09-12', to: '2026-09-13' }] };
    for (let i = 0; i < 3; i++) await post('/api/hunts/calendar/ranges/search', ranges);
    expect(last()).toBe('skip');
    for (let i = 0; i < 3; i++) await post('/api/hunts/export', { season: 2026 });
    expect(last()).toBeUndefined();
    // The log says how, never what.
    expect(JSON.stringify(requests)).not.toMatch(/-84|2026-09-12/);
  });

  it('leaves a point without a radius out of counts, names and calendars, which it changes nothing in', async () => {
    const point = { season: 2026, lat: 33, lon: -84 };
    const week = { from: '2026-09-06', to: '2026-09-12' };
    for (const [path, extra] of [
      ['names/search', {}],
      ['quick-filters/search', {}],
      ['calendar/search', week],
    ] as const) {
      const everyones = await (await post(`/api/hunts/${path}`, { season: 2026, ...extra })).json();
      const near = await (await post(`/api/hunts/${path}`, { ...point, ...extra })).json();
      expect(near).toEqual(everyones);
      await post(`/api/hunts/${path}`, { ...point, ...extra });
      expect(last()).toBe('hit');
    }
    // Hunts and map points carry their distance, so those stay one person's.
    for (let i = 0; i < 3; i++) await search(point);
    expect(last()).toBe('skip');
  });

  it('shares lists, facts and cards between people and places, never a place, a user or a mark', async () => {
    const spies = [vi.spyOn(ResponseCache.prototype, 'keep'), vi.spyOn(ResponseCache.prototype, 'keepWhileUsed')];
    try {
      const ann = await user('ann');
      await mark(ann, 'farDeerFirearms', 'going');
      await mark(ann, 'nearDeerArchery', 'ignored');
      const deer = { season: 2026, animal: ['Deer'], sort: ['-recommended'] };
      const ids = vi.spyOn(ctx.stores.hunts, 'huntIds');
      const hers = await search({ ...deer, lat: 33.01, lon: -84.02, marks: ['none', 'interested', 'going'] }, ann);
      const his = await search({ ...deer, lat: 33.47, lon: -83.96 });
      expect(ids).toHaveBeenCalledTimes(1);
      expect(hers.hunts.map((h) => h.id)).not.toContain(id('nearDeerArchery'));
      expect(his.hunts.map((h) => h.id)).toContain(id('nearDeerArchery'));
      const milesTo = (answer: HuntSearchResponse) =>
        answer.hunts.find((h) => h.id === id('farDeerFirearms'))?.distance_miles;
      expect(milesTo(hers)).toBeGreaterThan(30);
      expect(milesTo(his)).toBeLessThan(5);

      const kept = spies.flatMap((spy) => spy.mock.calls.map(([key]) => key));
      const values = await Promise.all(spies.flatMap((spy) => spy.mock.results.map((r) => r.value as unknown)));
      // The hunt years held, 2026's facts, the cards, and the one list of deer hunts.
      expect(new Set(kept).size).toBe(4);
      const text = JSON.stringify([kept, values.map((v) => (v instanceof Map ? [...v] : v))]);
      expect(text).toContain('"distance_miles');
      expect(text).not.toMatch(/33\.01|84\.02|33\.47|83\.96|going|ignored|"marks|markedBy/);
      expect(text).not.toMatch(/distance_miles\\":[0-9]/);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('shows a staff change in the next search near a point', async () => {
    const near = { season: 2026, lat: 33, lon: -84, weapon: 'Archery' };
    expect((await search(near)).total).toBeGreaterThan(0);
    const archery = (await ctx.stores.lookups.list('weapon')).find((w) => w.name === 'Archery');
    await ctx.stores.lookups.rename('weapon', archery?.id ?? 0, 'Bow', ACTOR);
    expect((await search(near)).total).toBe(0);
    const bows = await search({ ...near, weapon: 'Bow' });
    expect(bows.hunts[0]?.weapon_type).toBe('Bow');
  });

  it('shows a staff change in the next answer, and says the data has another version', async () => {
    const filters = async () => {
      const res = await ctx.request('/api/hunts/filters?season=2026&scope=public');
      return { res, body: (await res.json()) as FilterOptionsResponse };
    };
    const first = await filters();
    expect(last()).toBe('miss');
    const again = await filters();
    expect(last()).toBe('hit');
    expect(again.res.headers.get('X-Data-Version')).toBe(first.res.headers.get('X-Data-Version'));
    for (let i = 0; i < 3; i++) await search({ season: 2026, weapon: 'Archery' });
    expect(last()).toBe('hit');

    const archery = (await ctx.stores.lookups.list('weapon')).find((w) => w.name === 'Archery');
    await ctx.stores.lookups.rename('weapon', archery?.id ?? 0, 'Bow', ACTOR);
    const renamed = await filters();
    expect(last()).toBe('miss');
    expect(renamed.body.weaponTypes).toContain('Bow');
    expect(renamed.res.headers.get('X-Data-Version')).not.toBe(first.res.headers.get('X-Data-Version'));
    expect((await search({ season: 2026, weapon: 'Archery' })).total).toBe(0);
  });

  it('keeps filters by their first year, and treats a year we lack as a search', async () => {
    const twice = async (query: string): Promise<unknown> => {
      await ctx.request(`/api/hunts/filters${query}`);
      await ctx.request(`/api/hunts/filters${query}`);
      return last();
    };
    expect(await twice('')).toBe('hit');
    expect(await twice('?season=2025')).toBe('hit');
    expect(await twice('?season=1950')).toBe('miss');
    // The land flags follow the first year asked for, so the order counts.
    expect(await twice('?season=2025&season=2026')).toBe('miss');
    expect(await twice('?season=2026&season=2025')).toBe('miss');
  });

  it('keeps the season overview from its first visit, with the days the filters give', async () => {
    const overview = async (): Promise<SeasonOverviewResponse['overview']> => {
      const res = await ctx.request('/api/hunts/season-overview');
      expect(res.status).toBe(200);
      return ((await res.json()) as SeasonOverviewResponse).overview;
    };
    const first = await overview();
    expect(last()).toBe('miss');
    expect(await overview()).toEqual(first);
    expect(last()).toBe('hit');
    // Whatever year and side the filters are asked for, the days are the latest year's on public land.
    const filters = (await (
      await ctx.request('/api/hunts/filters?season=2025&scope=statewide')
    ).json()) as FilterOptionsResponse;
    expect(filters.latestDates).toEqual(first?.dates);
    expect(filters.latestDates?.season).toBe(2026);
    expect(filters.regulations.bookletMonth).toBe('August');
    expect(first?.rows[0]).toMatchObject({ key: 'deer', label: 'Deer', animal: 'Deer', icon: 'deer' });
  });

  it('keeps a season page for each animal and hunt year held, and answers for the latest otherwise', async () => {
    const page = async (path: string): Promise<SeasonPageResponse['page']> => {
      const res = await ctx.request(`/api/seasons/${path}`);
      expect(res.status, path).toBe(200);
      return ((await res.json()) as SeasonPageResponse).page;
    };
    const latest = await page('deer');
    expect(last()).toBe('miss');
    expect(latest?.season).toBe(2026);
    expect(latest?.areas.map((a) => a.name)).toContain('Near WMA');
    // The same page, however it is asked for, so made-up years take no room.
    for (const path of ['deer', 'Deer', 'deer?season=2026', 'deer?season=1999']) {
      expect(await page(path)).toEqual(latest);
      expect(last(), path).toBe('hit');
    }
    expect((await page('deer?season=2025'))?.season).toBe(2025);
    expect(last()).toBe('miss');
    expect((await ctx.request('/api/seasons/fox')).status).toBe(404);
    expect((await ctx.request('/api/seasons/deer?season=x')).status).toBe(400);

    const areas = (await (await ctx.request('/api/seasons')).json()) as SeasonAreasResponse;
    expect(areas.areas.map((a) => a.name)).toEqual(['Far WMA', 'Near WMA', 'Other WMA']);
  });

  it('keeps an area page from its first visit, and builds it again after a staff change', async () => {
    const [land] = await ctx.stores.publicLands.listDetailed();
    const path = `/api/public-lands/${String(land?.id)}`;
    const get = vi.spyOn(ctx.stores.publicLands, 'get');
    const first = await (await ctx.request(path)).json();
    expect(last()).toBe('miss');
    get.mockClear();
    expect(await (await ctx.request(path)).json()).toEqual(first);
    expect(last()).toBe('hit');
    expect(get).not.toHaveBeenCalled();

    const archery = (await ctx.stores.lookups.list('weapon')).find((w) => w.name === 'Archery');
    await ctx.stores.lookups.rename('weapon', archery?.id ?? 0, 'Bow', ACTOR);
    await ctx.request(path);
    expect(last()).toBe('miss');
    // A land that isn't there is never kept.
    for (let i = 0; i < 2; i += 1) expect((await ctx.request('/api/public-lands/999999')).status).toBe(404);
  });

  it('reads nothing more for a search that finds nothing', async () => {
    const reads = [
      vi.spyOn(ctx.stores.rut, 'forLands'),
      vi.spyOn(ctx.stores.publicLands, 'mapTargets'),
      vi.spyOn(ctx.stores.notices, 'list'),
      vi.spyOn(ctx.stores.booklet, 'huntLinks'),
    ];
    for (const near of [{}, { lat: 33, lon: -84, radius_miles: 50 }]) {
      expect((await search({ season: 2026, animal: ['Unicorn'], ...near })).hunts).toEqual([]);
    }
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it('sends gzip to those who take it, plain text to the rest, and 304 to those who have it', async () => {
    const path = '/api/hunts/filters?season=2026';
    const plain = await ctx.request(path);
    expect(plain.headers.get('Content-Encoding')).toBeNull();
    expect(plain.headers.get('Content-Type')).toBe('application/json');
    const text = await plain.text();
    const zipped = await ctx.request(path, { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
    expect(zipped.headers.get('Content-Encoding')).toBe('gzip');
    expect(zipped.headers.get('Vary')).toContain('Accept-Encoding');
    expect(zipped.headers.get('Cache-Control')).toBe('no-cache');
    expect(gunzipSync(Buffer.from(await zipped.arrayBuffer())).toString()).toBe(text);
    const refused = await ctx.request(path, { headers: { 'Accept-Encoding': 'gzip;q=0' } });
    expect(refused.headers.get('Content-Encoding')).toBeNull();
    expect(await refused.text()).toBe(text);

    const tag = plain.headers.get('ETag') ?? '';
    const held = await ctx.request(path, { headers: { 'If-None-Match': `"other", ${tag}` } });
    expect(held.status).toBe(304);
    expect(await held.text()).toBe('');
    // A search can't be revalidated: it is a POST.
    expect((await post('/api/hunts/search', { season: 2026 })).headers.get('ETag')).toBeNull();
  });

  it('gives a signed-in person the public copy when nothing of theirs changes it', async () => {
    const ann = await user('ann');
    const body = { season: 2026, animal: ['Deer'], sort: ['-recommended'] };
    const mine = { ...body, marks: ['none', 'interested', 'going'] };
    for (let i = 0; i < 2; i++) await search(body);
    const res = await post('/api/hunts/search', mine, ann);
    expect(last()).toBe('hit');
    // Theirs may differ tomorrow: no browser keeps it.
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual(await search(body));
  });

  it('works a search out for a person whose marks change it, and shows it to nobody else', async () => {
    const [ann, bob] = [await user('ann'), await user('bob')];
    const body = { season: 2026, marks: ['none', 'interested', 'going'] };
    for (let i = 0; i < 3; i++) await search(body, bob);
    expect(last()).toBe('hit');
    const all = (await search(body, bob)).total;

    await mark(ann, 'nearDeerArchery', 'ignored');
    for (let i = 0; i < 3; i++) {
      expect((await search(body, ann)).total).toBe(all - 1);
      expect(last()).toBe('skip');
    }
    expect((await search(body, bob)).total).toBe(all);
    // An Ignored hunt raises nothing, so a ranked search that doesn't hide it is the public one.
    const ranked = { season: 2026, animal: ['Deer'], sort: ['-recommended'] };
    for (let i = 0; i < 3; i++) await search(ranked);
    await search(ranked, ann);
    expect(last()).toBe('hit');

    // Going raises it (and is shown, so `marks` hides nothing for Bob).
    await mark(bob, 'farDeerFirearms', 'going');
    const order = async (cookie?: string): Promise<number[]> => (await search(ranked, cookie)).hunts.map((h) => h.id);
    const forBob = await order(bob);
    expect(last()).toBe('skip');
    expect(forBob[0]).toBe(id('farDeerFirearms'));
    expect(await order()).not.toEqual(forBob);
    await search(body, bob);
    expect(last()).toBe('hit');
    // Only some marks asked for: always personal.
    expect((await search({ season: 2026, marks: ['going'] }, bob)).total).toBe(1);
    expect(last()).toBe('skip');
  });

  it('refuses a marked search signed out, also when the same one is kept', async () => {
    const body = { season: 2026, marks: ['none', 'interested', 'going', 'ignored'] };
    const ann = await user('ann');
    for (let i = 0; i < 3; i++) await search(body, ann);
    expect(last()).toBe('hit');
    expect((await ctx.request('/api/hunts/search', { json: body })).status).toBe(401);
  });

  it('counts a cached answer toward the rate limit', async () => {
    const limited = authApp({ PUBLIC_REQUESTS_PER_MINUTE: '3' });
    await seedHunts(limited.stores);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await limited.request('/api/hunts/filters')).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('gives every API answer the data version, also a refusal, and other pages none', async () => {
    const version = await ctx.stores.dataVersion();
    for (const path of ['/api/me', '/api/hunts?season=x', '/api/public-lands/999999', '/api/admin/hunts']) {
      expect((await ctx.request(path)).headers.get('X-Data-Version'), path).toBe(version);
    }
    expect((await ctx.request('/health')).headers.get('X-Data-Version')).toBeNull();
  });

  it('gives a "not changed" answer the version of now, not of the copy the browser holds', async () => {
    const path = '/api/hunts/filters';
    const first = await ctx.request(path);
    await ctx.stores.renewDataVersion();
    const res = await ctx.request(path, { headers: { 'If-None-Match': first.headers.get('ETag') ?? '' } });
    expect(res.status).toBe(304);
    expect(res.headers.get('X-Data-Version')).toBe(await ctx.stores.dataVersion());
    expect(res.headers.get('X-Data-Version')).not.toBe(first.headers.get('X-Data-Version'));
  });
});

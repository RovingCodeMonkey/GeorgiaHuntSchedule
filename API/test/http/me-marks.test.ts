import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntSearchResponse, MeResponse, MyMarksResponse } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe('/api/me marks with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no account routes (404), and a marked search needs a sign-in (401)', async () => {
    expect((await app.request('/api/me/marks')).status).toBe(404);
    expect((await app.request('/api/me/settings', { method: 'PUT' })).status).toBe(404);
    const res = await app.request('/api/hunts?marked=going');
    expect(res.status).toBe(401);
  });
});

describe('/api/me marks', () => {
  let ctx: AuthApp;
  let labels: Map<string, number>;
  let ann: string;
  let bob: string;
  beforeAll(async () => {
    ctx = authApp();
    labels = await seedHunts(ctx.stores);
    ann = (await signedInUser(ctx, { email: 'ann@example.org', role: 'user' })).cookie;
    bob = (await signedInUser(ctx, { email: 'bob@example.org', role: 'user' })).cookie;
  });

  const id = (label: string): number => labels.get(label) ?? 0;
  const mark = (cookie: string, label: string, status: string) =>
    ctx.request(`/api/me/marks/${String(id(label))}`, { method: 'PUT', json: { status }, cookie });

  it('needs a session (401) for every account route and for a marked search', async () => {
    expect((await ctx.request('/api/me/marks')).status).toBe(401);
    expect((await mark('', 'nearDeerArchery', 'going')).status).toBe(401);
    expect((await ctx.request('/api/me/settings', { method: 'PUT', json: { hunt_filter: 'going' } })).status).toBe(401);
    const search = await ctx.request('/api/hunts/search', { json: { marked: 'going', season: 2026 } });
    expect(search.status).toBe(401);
    expect(await errorCode(search)).toBe('UNAUTHORIZED');
  });

  it('marks, lists and clears hunts, refusing bad input', async () => {
    const set = await mark(ann, 'nearDeerArchery', 'interested');
    expect(set.status).toBe(200);
    expect(set.headers.get('cache-control')).toBe('no-store');
    // With what My hunts draws without a search: the side (location type) and the animal's icon.
    expect(await set.json()).toMatchObject({
      hunt_id: id('nearDeerArchery'),
      status: 'interested',
      animal: 'Deer',
      icon: 'deer',
      location_type: 'WMA',
    });
    await mark(ann, 'nearDeerArchery', 'going');
    await mark(ann, 'farBearArchery', 'interested');

    const list = (await (await ctx.request('/api/me/marks', { cookie: ann })).json()) as MyMarksResponse;
    expect(list.marks.map((m) => [m.hunt_id, m.status, m.icon]).sort()).toEqual(
      [
        [id('nearDeerArchery'), 'going', 'deer'],
        [id('farBearArchery'), 'interested', 'bear'],
      ].sort(),
    );

    expect((await mark(ann, 'nearDeerArchery', 'maybe')).status).toBe(400);
    expect(
      (await ctx.request('/api/me/marks/999999', { method: 'PUT', json: { status: 'going' }, cookie: ann })).status,
    ).toBe(404);

    const cleared = await ctx.request(`/api/me/marks/${String(id('farBearArchery'))}`, {
      method: 'DELETE',
      cookie: ann,
    });
    expect(cleared.status).toBe(200);
    const after = (await (await ctx.request('/api/me/marks', { cookie: ann })).json()) as MyMarksResponse;
    expect(after.marks.map((m) => m.hunt_id)).toEqual([id('nearDeerArchery')]);
  });

  it('saves the "Show hunts" choice on the account and reports it in /api/me', async () => {
    const me = async (cookie: string) => ((await (await ctx.request('/api/me', { cookie })).json()) as MeResponse).user;
    expect((await me(bob))?.hunt_filter).toBe('all');
    const res = await ctx.request('/api/me/settings', { method: 'PUT', json: { hunt_filter: 'going' }, cookie: bob });
    expect(await res.json()).toEqual({ hunt_filter: 'going' });
    expect((await me(bob))?.hunt_filter).toBe('going');
    expect((await me(ann))?.hunt_filter).toBe('all');
    expect(
      (await ctx.request('/api/me/settings', { method: 'PUT', json: { hunt_filter: 'some' }, cookie: bob })).status,
    ).toBe(400);
  });

  it('filters every search endpoint to the user’s own marks, never another user’s', async () => {
    await mark(ann, 'nearDeerFirearms', 'going');
    await mark(ann, 'farDeerFirearms', 'interested');
    await mark(bob, 'farBearArchery', 'going');
    const body = { season: 2026, marked: 'going' };

    const search = await ctx.request('/api/hunts/search', { json: body, cookie: ann });
    expect(search.headers.get('cache-control')).toBe('private, no-store');
    const going = ((await search.json()) as HuntSearchResponse).hunts.map((h) => h.id).sort();
    expect(going).toEqual([id('nearDeerArchery'), id('nearDeerFirearms')].sort());

    const both = (await (
      await ctx.request('/api/hunts/search', { json: { ...body, marked: 'both' }, cookie: ann })
    ).json()) as HuntSearchResponse;
    expect(both.total).toBe(3);

    const get = (await (
      await ctx.request('/api/hunts?season=2026&marked=going', { cookie: bob })
    ).json()) as HuntSearchResponse;
    expect(get.hunts.map((h) => h.id)).toEqual([id('farBearArchery')]);

    const locations = (await (
      await ctx.request('/api/hunts/locations/search', { json: body, cookie: bob })
    ).json()) as {
      features: { properties: { name: string } }[];
    };
    expect(locations.features.map((f) => f.properties.name)).toEqual(['Far WMA']);

    const names = (await (await ctx.request('/api/hunts/names/search', { json: body, cookie: ann })).json()) as {
      names: { location_name: string; hunt_count: number }[];
    };
    expect(names.names).toEqual([{ location_name: 'Near WMA', hunt_count: 2 }]);

    const calendar = (await (
      await ctx.request('/api/hunts/calendar/search', {
        json: { ...body, from: '2026-09-06', to: '2026-09-12' },
        cookie: bob,
      })
    ).json()) as { spans: { animal: string }[] };
    expect([...new Set(calendar.spans.map((s) => s.animal))]).toEqual(['Bear']);

    const csv = await ctx.request('/api/hunts/export?season=2026&marked=going&format=csv', { cookie: ann });
    expect(csv.headers.get('x-total-count')).toBe('2');
  });
});

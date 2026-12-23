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
    expect((await app.request('/api/hunts?marks=going')).status).toBe(401);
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
    expect((await ctx.request('/api/me/settings', { method: 'PUT', json: { show_marks: ['going'] } })).status).toBe(
      401,
    );
    const search = await ctx.request('/api/hunts/search', { json: { marks: ['none'], season: 2026 } });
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
    const ignoredWithDays = await ctx.request(`/api/me/marks/${String(id('nearDeerArchery'))}`, {
      method: 'PUT',
      json: { status: 'ignored', days: [{ from: '2026-09-12', to: '2026-09-13' }] },
      cookie: ann,
    });
    expect(ignoredWithDays.status).toBe(400);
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

  it('saves the "My marks" choice on the account and reports it in /api/me', async () => {
    const me = async (cookie: string) => ((await (await ctx.request('/api/me', { cookie })).json()) as MeResponse).user;
    const put = (json: unknown) => ctx.request('/api/me/settings', { method: 'PUT', json, cookie: bob });
    expect((await me(bob))?.show_marks).toEqual(['none', 'interested', 'going']);
    const res = await put({ show_marks: ['ignored', 'going'] });
    expect(await res.json()).toEqual({ show_marks: ['going', 'ignored'], remember_search: true });
    expect((await me(bob))?.show_marks).toEqual(['going', 'ignored']);
    expect((await me(ann))?.show_marks).toEqual(['none', 'interested', 'going']);
    expect((await put({ show_marks: ['some'] })).status).toBe(400);
    expect((await put({ show_marks: [] })).status).toBe(400);
    expect((await put({ show_marks: ['going', 'going'] })).status).toBe(400);
    expect((await put({})).status).toBe(400);
  });

  it('filters every search endpoint to the user’s own marks, never another user’s', async () => {
    await mark(ann, 'nearDeerFirearms', 'going');
    await mark(ann, 'farDeerFirearms', 'interested');
    await mark(bob, 'farBearArchery', 'going');
    const body = { season: 2026, marks: ['going'] };

    const search = await ctx.request('/api/hunts/search', { json: body, cookie: ann });
    expect(search.headers.get('cache-control')).toBe('private, no-store');
    const going = ((await search.json()) as HuntSearchResponse).hunts.map((h) => h.id).sort();
    expect(going).toEqual([id('nearDeerArchery'), id('nearDeerFirearms')].sort());

    const both = (await (
      await ctx.request('/api/hunts/search', { json: { ...body, marks: ['interested', 'going'] }, cookie: ann })
    ).json()) as HuntSearchResponse;
    expect(both.total).toBe(3);
    // The retired `marked` is ignored: a body with it alone gets every hunt, as signed out.
    const retired = (await (
      await ctx.request('/api/hunts/search', { json: { season: 2026, marked: 'both' }, cookie: ann })
    ).json()) as HuntSearchResponse;
    expect(retired.total).toBeGreaterThan(3);

    const get = (await (
      await ctx.request('/api/hunts?season=2026&marks=going', { cookie: bob })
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

    // The month grid and rail count only the user's own marked hunts, and are never cached.
    const grid = await ctx.request('/api/hunts/calendar/month/search', {
      json: { ...body, from: '2026-08-31', to: '2026-10-11' },
      cookie: bob,
    });
    expect(grid.headers.get('cache-control')).toBe('private, no-store');
    const days = ((await grid.json()) as { days: { date: string; open: number }[] }).days;
    expect(days.filter((d) => d.open > 0).map((d) => d.open)).toEqual(Array.from({ length: 30 }, () => 1));
    const rail = await ctx.request('/api/hunts/calendar/months/search', { json: body, cookie: ann });
    expect(rail.headers.get('cache-control')).toBe('private, no-store');
    const months = ((await rail.json()) as { months: { month: string; open: number; opens: number }[] }).months;
    expect(months.filter((m) => m.open > 0)).toEqual([
      { month: '2026-09', open: 1, opens: 1 },
      { month: '2026-10', open: 2, opens: 1 },
    ]);

    const csv = await ctx.request('/api/hunts/export', {
      json: { season: 2026, marks: ['going'], format: 'csv' },
      cookie: ann,
    });
    expect(csv.headers.get('x-total-count')).toBe('2');
  });

  it('hides Ignored hunts unless the search asks for them', async () => {
    const carol = (await signedInUser(ctx, { email: 'carol@example.org', role: 'user' })).cookie;
    const total = async (json: object) =>
      (
        (await (
          await ctx.request('/api/hunts/search', { json: { season: 2026, ...json }, cookie: carol })
        ).json()) as HuntSearchResponse
      ).total;
    const all = await total({});
    await mark(carol, 'nearDeerArchery', 'ignored');
    expect(await total({})).toBe(all);
    expect(await total({ marks: ['none', 'interested', 'going'] })).toBe(all - 1);
    expect(await total({ marks: ['ignored'] })).toBe(1);
    expect(await total({ marks: ['none', 'interested', 'going', 'ignored'] })).toBe(all);
    const get = await ctx.request('/api/hunts?season=2026&marks=none&marks=going', { cookie: carol });
    expect(((await get.json()) as HuntSearchResponse).total).toBe(all - 1);
  });
});

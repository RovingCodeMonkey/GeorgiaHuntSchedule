import { beforeAll, describe, expect, it } from 'vitest';
import { recommendScore } from '../../src/domain/recommend.js';
import { freshness as landFreshness } from '../../src/domain/land-changes.js';
import type {
  AdminLandChangeDto,
  AdminLandChangesResponse,
  FilterOptionsResponse,
  HuntSearchResponse,
  PublicLandDto,
} from '../../src/http/rpc.js';
import type { LandChangeSeedFiles } from '../../src/domain/seed.js';
import { createLogger } from '../../src/lib/logger.js';
import { findLandChanges, landChangesSeed, syncLandChanges } from '../../src/services/land-changes.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';

/**
 * The fixture holds Near WMA in 2025 and 2026, and Far WMA and Other WMA only in 2026: the rule
 * makes both of those New in 2026. No listing prints acres, so nothing is Expanded.
 */
describe('new and expanded land', () => {
  let ctx: AuthApp;
  let labels: Map<string, number>;
  let staff: string;
  let landIds: Map<string, number>;

  const land = (name: string): number => landIds.get(name) ?? 0;
  const search = async (body: object): Promise<HuntSearchResponse> => {
    const res = await ctx.request('/api/hunts/search', { json: body });
    expect(res.status).toBe(200);
    return (await res.json()) as HuntSearchResponse;
  };
  const adminList = async (): Promise<AdminLandChangesResponse> => {
    const res = await ctx.request('/api/admin/land-changes', { cookie: staff });
    expect(res.status).toBe(200);
    return (await res.json()) as AdminLandChangesResponse;
  };
  const flagOf = async (name: string, season = 2026): Promise<AdminLandChangeDto> => {
    const flag = (await adminList()).changes.find((c) => c.land_name === name && c.season === season);
    if (!flag) throw new Error(`no flag on ${name}`);
    return flag;
  };
  const post = (path: string, json: object): Promise<Response> =>
    ctx.request(`/api/admin/land-changes${path}`, { json, cookie: staff });

  beforeAll(async () => {
    ctx = authApp();
    labels = await seedHunts(ctx.stores);
    const { hunts } = await ctx.stores.hunts.searchHunts({}, { limit: 1000 });
    landIds = new Map(hunts.flatMap((h) => (h.publicLandId === null ? [] : [[h.location_name, h.publicLandId]])));
    expect(await findLandChanges(ctx.stores)).toEqual({ found: 2, added: 2, removed: 0 });
    staff = (await signedInUser(ctx, { totp: true })).cookie;
  });

  it('flags lands first held this hunt year as New, on hunts, the area page and the filter options', async () => {
    const { hunts } = await search({ season: 2026, scope: 'public', sort: ['location_name'] });
    const byLabel = new Map(hunts.map((h) => [h.source_text, h.land_change]));
    expect(byLabel.get('farDeerFirearms')).toMatchObject({ kind: 'new', season: 2026, age: 0, label: 'New' });
    expect(byLabel.get('otherDoveUndated')).toMatchObject({ kind: 'new', age: 0 });
    expect(byLabel.get('nearDeerArchery')).toBeNull();
    expect(byLabel.get('commaNameDeer')).toBeNull();

    // A 2027 search would read "New last season"; 2025's hunts at Near carry nothing.
    const [old] = (await search({ season: 2025 })).hunts;
    expect(old?.land_change).toBeNull();

    const area = (await (await ctx.request(`/api/public-lands/${String(land('Far WMA'))}`)).json()) as PublicLandDto;
    expect(area.changes).toMatchObject([{ kind: 'new', season: 2026 }]);

    const options = async (q: string): Promise<FilterOptionsResponse> =>
      (await (await ctx.request(`/api/hunts/filters?${q}`)).json()) as FilterOptionsResponse;
    expect((await options('season=2026&scope=public')).landChanges).toEqual(['new']);
    expect((await options('season=2026&scope=statewide')).landChanges).toEqual([]);
    expect((await options('season=2025&scope=public')).landChanges).toEqual([]);
  });

  it('filters by flag, any of the kinds asked for, and refuses an unknown one', async () => {
    const found = await search({ season: 2026, land_change: ['new'], sort: ['location_name'] });
    expect(new Set(found.hunts.map((h) => h.location_name))).toEqual(new Set(['Far WMA', 'Other WMA']));
    expect((await search({ season: 2026, land_change: ['expanded'] })).total).toBe(0);
    expect((await search({ season: 2026, land_change: ['new', 'expanded'] })).total).toBe(found.total);
    // Map points carry the flag for the popup.
    const points = await ctx.request('/api/hunts/locations/search', { json: { season: 2026, land_change: ['new'] } });
    const geo = (await points.json()) as { features: { properties: { land_change: unknown } }[] };
    expect(geo.features.length).toBeGreaterThan(0);
    expect(geo.features.every((f) => f.properties.land_change !== null)).toBe(true);

    const bad = await ctx.request('/api/hunts/search', { json: { season: 2026, land_change: ['renamed'] } });
    expect(bad.status).toBe(400);
  });

  it('lifts a new land in the Recommended sort as the pure function does', async () => {
    const res = await search({ season: 2026, animal: ['Deer'], lat: 33.0, lon: -84.0, sort: ['-recommended'] });
    const measured = res.hunts.filter((h) => h.distance_miles !== null);
    const scored = measured.map((h) => ({
      label: h.source_text,
      score: recommendScore({
        quality: 1,
        miles: h.distance_miles,
        freshness: landFreshness(h.land_change === null ? null : { kind: h.land_change.kind, age: h.land_change.age }),
      }),
    }));
    expect([...scored].sort((a, b) => b.score - a.score).map((s) => s.label)).toEqual(scored.map((s) => s.label));
    // Far WMA is 34.5 miles off: 0.635 × 1.3 (New) = 0.83, still under Near's 1 at 0 miles.
    expect(
      scored
        .map((s) => s.label)
        .slice(0, 2)
        .sort(),
    ).toEqual(['nearDeerArchery', 'nearDeerFirearms']);
  });

  it('lets staff remove, restore and keep a flag, with version checks and an audit', async () => {
    const before = await adminList();
    expect(before.latestSeason).toBe(2026);
    expect(before.unreviewed).toBe(2);

    const far = await flagOf('Far WMA');
    expect(far).toMatchObject({ origin: 'import', dismissed_at: null, reviewed_at: null });
    const dismissed = await post(`/${String(far.id)}/dismiss`, { version: far.version });
    expect(dismissed.status).toBe(200);
    expect(((await dismissed.json()) as AdminLandChangeDto).dismissed_at).not.toBeNull();
    expect((await post(`/${String(far.id)}/restore`, { version: far.version })).status).toBe(409);

    // Removed: off the public site, and the rule's next run keeps it removed.
    const hunts = (await search({ season: 2026, land_change: ['new'] })).hunts;
    expect(hunts.map((h) => h.location_name)).not.toContain('Far WMA');
    await findLandChanges(ctx.stores);
    expect((await flagOf('Far WMA')).dismissed_at).not.toBeNull();
    expect((await adminList()).unreviewed).toBe(1);

    const removed = await flagOf('Far WMA');
    expect((await post(`/${String(removed.id)}/restore`, { version: removed.version })).status).toBe(200);
    expect((await search({ season: 2026, land_change: ['new'] })).hunts.map((h) => h.location_name)).toContain(
      'Far WMA',
    );

    const other = await flagOf('Other WMA');
    expect((await post(`/${String(other.id)}/review`, { version: other.version })).status).toBe(200);
    expect((await adminList()).unreviewed).toBe(0);

    const audit = await ctx.request('/api/admin/audit?entity=publicLand&limit=200', { cookie: staff });
    const entries = ((await audit.json()) as { entries: { action: string; entity: string }[] }).entries;
    expect(entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(['land-change.dismiss', 'land-change.restore', 'land-change.review']),
    );
    // One spelling for land everywhere in the audit log, and the old one still finds the same entries.
    expect(new Set(entries.map((e) => e.entity))).toEqual(new Set(['publicLand']));
    const legacy = await ctx.request('/api/admin/audit?entity=public_land&limit=200', { cookie: staff });
    expect(((await legacy.json()) as { entries: unknown[] }).entries).toHaveLength(entries.length);
  });

  it('lets staff add a flag the booklet can’t show, once per land, year and kind', async () => {
    const body = {
      public_land_id: land('Near WMA'),
      season: 2026,
      kind: 'expanded',
      acres_before: 1000,
      acres_after: 1500,
      note: 'DNR bought the north tract.',
      source_url: 'https://georgiawildlife.com/news',
    };
    const added = await post('', body);
    expect(added.status).toBe(201);
    expect((await added.json()) as AdminLandChangeDto).toMatchObject({ origin: 'staff', kind: 'expanded' });
    expect((await post('', body)).status).toBe(409);
    expect((await post('', { ...body, public_land_id: 999_999 })).status).toBe(404);
    expect((await post('', { ...body, source_url: 'javascript:alert(1)' })).status).toBe(400);

    const near = (await search({ season: 2026, land_change: ['expanded'] })).hunts;
    expect(near.find((h) => h.source_text === 'nearDeerArchery')?.land_change).toMatchObject({
      kind: 'expanded',
      acres_before: 1000,
      acres_after: 1500,
      note: 'DNR bought the north tract.',
    });

    // The rule leaves staff's flags alone.
    await findLandChanges(ctx.stores);
    expect(await flagOf('Near WMA')).toMatchObject({ origin: 'staff' });
    expect(labels.size).toBeGreaterThan(0);
  });

  it('writes staff’s part to the seed file and reads it back into an empty database', async () => {
    const seed = await landChangesSeed(ctx.stores);
    expect(seed.added).toMatchObject([{ land: 'Near WMA', season: 2026, kind: 'expanded', dismissed: false }]);
    expect(seed.dismissed).toEqual([]);

    const fresh = authApp();
    await seedHunts(fresh.stores);
    const files: LandChangeSeedFiles = {
      read: () => Promise.resolve({ ...seed, dismissed: [{ land: 'Other WMA', season: 2026, kind: 'new' }] }),
      write: () => Promise.resolve(''),
    };
    await syncLandChanges(fresh.stores, files, createLogger('error'));
    const flags = await fresh.stores.landChanges.list();
    expect(flags.map((f) => [f.kind, f.origin, f.dismissedAt === null])).toEqual(
      expect.arrayContaining([
        ['expanded', 'staff', true],
        ['new', 'import', false],
        ['new', 'import', true],
      ]),
    );
  });
});

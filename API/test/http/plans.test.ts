import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { openStores } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { MAX_PLAN_DAY_SETS, MAX_PLAN_ITEMS, PlanBuildSchema } from '../../src/domain/season-plan-request.js';
import type { Stores } from '../../src/domain/stores.js';
import type { ErrorBody, PlanBuildResponse, PlanResolveResponse } from '../../src/http/rpc.js';
import { ResponseCache } from '../../src/http/response-cache.js';
import { createLogger } from '../../src/lib/logger.js';
import { buildSeasonPlan, type PersonalDays } from '../../src/services/season-plan.js';

/** The planner over the committed 2026 booklet: the two examples the plan was designed against. */
describe('season plans', () => {
  let dir: string;
  let stores: Stores;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-plans-'));
    const config = loadConfig({ DATABASE_URL: `sqlite:${join(dir, 'hunts.db')}`, LLM_PROVIDER: 'none' });
    stores = await openStores(config, georgiaProfile, createLogger('error'));
    app = createApp({ config, logger: createLogger('error'), profile: georgiaProfile, llm: null, stores });
  }, 180_000);
  afterAll(async () => {
    await stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const today = (iso: string): void => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${iso}T16:00:00Z`) });
  };
  beforeEach(() => {
    today('2026-07-15');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const post = async (path: string, json: object): Promise<Response> =>
    app.request(`/api/plans/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(json),
    });
  const build = async (json: object): Promise<PlanBuildResponse> => {
    const res = await post('build', json);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as PlanBuildResponse;
  };
  const refused = async (path: string, json: object): Promise<string> => {
    const res = await post(path, json);
    expect(res.status).toBe(400);
    return ((await res.json()) as ErrorBody).error.message;
  };
  const place = (name: string): string => name.replace(/ (WMA|\(USACE\)).*$/, '');

  it('finds a Bonus hunt in peak rut on seven weekends in a row', async () => {
    const plan = await build({ season: 2026, animals: ['deer'] });
    expect(plan.days.basis).toBe('weekends');
    const expected: Record<string, string[]> = {
      '2026-10-24': ['Ohoopee Dunes'],
      '2026-10-31': ['Beaverdam', 'Yuchi'],
      '2026-11-07': ['Paulding Forest', 'River Bend'],
      '2026-11-14': ['Big Lazer Creek', 'Cedar Creek', 'John’s Mountain', "John's Mountain"],
      '2026-11-21': ['Dawson Forest'],
      '2026-11-28': ['Rich Mountain', 'Coopers Creek', 'Lake Russell'],
      '2026-12-05': [],
    };
    for (const [saturday, places] of Object.entries(expected)) {
      const hunt = plan.trips.find((t) => t.from <= saturday && saturday <= t.to)?.hunts[0];
      expect(hunt?.tags, saturday).toContain('Bonus');
      expect(hunt?.tags).not.toContain('Quota');
      expect(hunt?.peak_rut_days, saturday).toBeGreaterThan(0);
      expect(hunt?.reason).toMatch(/^Estimated peak rut on \d of \d days? \(.+\)\. Bonus hunt\./);
      if (places.length > 0)
        expect(
          places.some((p) => hunt?.location_name.startsWith(p)),
          hunt?.location_name,
        ).toBe(true);
    }
    expect(plan.rut_source?.url).toMatch(/^https:/);
  });

  it('fills the days between booked ones, rut first', async () => {
    const lands = await stores.hunts.searchHunts({
      seasonStartYears: [2026],
      animals: ['Deer'],
      weaponTypes: ['Firearms'],
      dateFrom: '2026-12-26',
      dateTo: '2026-12-28',
    });
    const seminole = lands.hunts.find((h) => h.location_name.startsWith('Lake Seminole'));
    if (!seminole) throw new Error('Lake Seminole has no firearms deer hunt in the seed');
    const personal: PersonalDays = {
      free: [{ from: '2026-12-24', to: '2027-01-03' }],
      booked: [{ huntId: seminole.id, days: [{ from: '2026-12-26', to: '2026-12-28' }] }],
    };
    const memory = new ResponseCache({ version: () => Promise.resolve('1'), searchBytes: 0 });
    const plan = await buildSeasonPlan(
      { stores, memory, quotaDeadlines: georgiaProfile.quotaDeadlines, today: '2026-12-24' },
      PlanBuildSchema.parse({ weapons: ['Firearms'] }),
      personal,
    );
    expect(plan.days).toMatchObject({
      basis: 'free',
      used: [
        { from: '2026-12-24', to: '2026-12-25' },
        { from: '2026-12-29', to: '2027-01-03' },
      ],
      booked: [{ huntId: seminole.id, days: [{ from: '2026-12-26', to: '2026-12-28' }] }],
    });
    expect(plan.trips.map((t) => [place(t.hunts[0]?.hunt.locationName ?? ''), t.from, t.to])).toEqual([
      ['Mayhaw', '2026-12-24', '2026-12-25'],
      ['Lake Seminole', '2026-12-29', '2027-01-03'],
    ]);
    expect(plan.trips.flatMap((t) => t.hunts).reduce((sum, h) => sum + h.peakDays, 0)).toBe(8);
    expect(plan.openDays).toEqual([]);

    // Free days that have all passed are no free days.
    const passed = await buildSeasonPlan(
      { stores, memory, quotaDeadlines: georgiaProfile.quotaDeadlines, today: '2026-12-24' },
      PlanBuildSchema.parse({}),
      { free: [{ from: '2026-10-03', to: '2026-10-04' }], booked: [] },
    );
    expect(passed.days.basis).toBe('weekends');
    expect(passed.trips.length).toBeGreaterThan(0);
  });

  it('avoids days without an end', async () => {
    const plan = await build({
      days: [{ from: '2026-11-07', to: '2026-12-06', weekdays: ['Sat', 'Sun'] }],
      avoid: [{ from: '2026-11-09', to: '9999-12-31' }],
    });
    expect(plan.days.used).toEqual([{ from: '2026-11-07', to: '2026-11-08' }]);
    expect(plan.trips).toHaveLength(1);
  });

  it('takes weekdays inside dates, days to avoid, a distance and a limit', async () => {
    const plan = await build({
      days: [{ from: '2026-11-01', to: '2026-11-30', weekdays: ['Sun'] }],
      avoid: [{ from: '2026-11-15', to: '2026-11-15' }],
      near: { lat: 33.75, lon: -84.39 },
      max_miles: 60,
      max_trips: 2,
    });
    expect(plan.days).toMatchObject({
      basis: 'named',
      used: ['2026-11-01', '2026-11-08', '2026-11-22', '2026-11-29'].map((d) => ({ from: d, to: d })),
      avoided: [{ from: '2026-11-15', to: '2026-11-15' }],
    });
    expect(plan.trips).toHaveLength(2);
    for (const hunt of plan.trips.flatMap((t) => t.hunts)) expect(hunt.distance_miles).toBeLessThanOrEqual(60);
    expect(plan.open_days.some((d) => d.text === 'The plan keeps the best 2 trips.')).toBe(true);
  });

  it('says why a day has no hunt', async () => {
    const plan = await build({
      days: [{ from: '2027-05-01', to: '2027-05-02' }],
      near: { lat: 33.75, lon: -84.39 },
      max_miles: 60,
    });
    expect(plan.trips).toEqual([]);
    expect(plan.open_days).toEqual([
      {
        from: '2027-05-01',
        to: '2027-05-02',
        reason: 'no_hunt',
        text: 'No deer hunt open to everyone without a quota is on within 60 miles.',
      },
    ]);
  });

  it('keeps restricted hunts out unless asked, and quota hunts out of the trips always', async () => {
    const tagsOf = (plan: PlanBuildResponse): Set<string> =>
      new Set(plan.trips.flatMap((t) => t.hunts.flatMap((h) => [h, ...h.alternatives])).flatMap((h) => h.tags));
    const everyDay = { days: [{ from: '2026-09-12', to: '2027-01-15' }], max_trip_days: 2 };
    const open = tagsOf(await build(everyDay));
    const all = tagsOf(await build({ ...everyDay, include_specialty: true }));
    expect(open.has('Youth')).toBe(false);
    expect(all.has('Youth')).toBe(true);
    expect(open.has('Quota') || all.has('Quota')).toBe(false);
  });

  it('lists quota hunts only while they can be applied for', async () => {
    const days = [{ from: '2026-11-01', to: '2026-11-30' }];
    const before = await build({ days });
    expect(before.quota.applications).toContainEqual(
      expect.objectContaining({ animal: 'Deer', tag: null, status: 'open', text: 'Apply by September 1' }),
    );
    expect(before.quota.hunts.length).toBeGreaterThan(0);
    for (const hunt of before.quota.hunts) {
      expect(hunt.tags).toContain('Quota');
      expect(hunt.apply_by).toBe('2026-09-01');
    }

    today('2026-10-20');
    const after = await build({ days });
    expect(after.quota).toMatchObject({ total: 0, hunts: [] });
    expect(after.quota.applications[0]?.text).toBe('Applications closed September 1');
  });

  it('leaves out days that have passed', async () => {
    today('2026-11-08');
    const plan = await build({ days: [{ from: '2026-11-07', to: '2026-11-08' }] });
    expect(plan.days).toMatchObject({
      past: [{ from: '2026-11-07', to: '2026-11-07' }],
      used: [{ from: '2026-11-08', to: '2026-11-08' }],
    });
  });

  it('refuses what it can’t plan, and more than its limits', async () => {
    expect(await refused('build', { animals: ['Deers'] })).toMatch(/unknown "Deers"; expected one of: .*Deer/);
    expect(await refused('build', { weapons: ['rifle'] })).toMatch(/unknown "rifle".*Firearms/);
    expect(await refused('build', { season: 2090 })).toMatch(/no hunts for this year/);
    expect(await refused('build', { days: [{ from: '2027-08-01', to: '2027-08-02' }], season: 2026 })).toMatch(
      /not inside the 2026–27 hunt year/,
    );
    expect(await refused('build', { days: [{}] })).toMatch(/Give dates, weekdays, or both/);
    expect(await refused('build', { max_miles: 50 })).toMatch(/needs near/);
    const day = { from: '2026-11-01', to: '2026-11-01' };
    await refused('build', { days: Array.from({ length: MAX_PLAN_DAY_SETS + 1 }, () => day) });
    await refused('build', { avoid: Array.from({ length: MAX_PLAN_DAY_SETS + 1 }, () => day) });
    const item = (id: number) => ({ hunt_id: id, first_date: '2026-11-01', days: [day] });
    const items = Array.from({ length: MAX_PLAN_ITEMS + 1 }, (_, i) => item(i + 1));
    await refused('resolve', { season: 2026, items });
    expect(await refused('resolve', { season: 2026, items: [item(1), item(1)] })).toMatch(/listed twice/);
  });

  it('gives a plan’s hunts as they are now, never another one', async () => {
    const plan = await build({ days: [{ from: '2026-11-14', to: '2026-11-15' }] });
    const hunt = plan.trips[0]?.hunts[0];
    if (!hunt) throw new Error('No hunt planned');
    const item = { hunt_id: hunt.hunt_id, first_date: hunt.start_date, days: hunt.days };
    const resolve = async (change: object, season = 2026) => {
      const res = await post('resolve', { season, items: [{ ...item, ...change }] });
      expect(res.status).toBe(200);
      return ((await res.json()) as PlanResolveResponse).items[0];
    };
    expect(await resolve({})).toMatchObject({
      hunt_id: hunt.hunt_id,
      status: 'current',
      hunt: { id: hunt.hunt_id, location_name: hunt.location_name, distance_miles: null },
    });
    const changed = { status: 'changed', hunt: null };
    expect(await resolve({ first_date: '2026-11-01' })).toMatchObject(changed);
    expect(await resolve({ days: [{ from: '2027-06-01', to: '2027-06-01' }] })).toMatchObject(changed);
    expect(await resolve({ hunt_id: 9_999_999 })).toMatchObject(changed);
    expect(await resolve({}, 2025)).toMatchObject(changed);
  });

  it('answers without keeping anything about the request', async () => {
    const res = await post('build', { near: { lat: 33.75, lon: -84.39 } });
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBeNull();
    expect((await app.request('/api/plans/build?lat=33.75')).status).toBe(404);
  });
});

import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { openStores } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Stores } from '../../src/domain/stores.js';
import type { PlanResolveResponse, SeasonPlanResult } from '../../src/http/rpc.js';
import { SeasonPlanInputSchema } from '../../src/domain/season-plan.js';
import { createLogger } from '../../src/lib/logger.js';
import { buildSeasonPlan } from '../../src/services/season-plan.js';

describe('POST /api/plans/build and /api/plans/resolve (committed 2026 seed)', () => {
  let stores: Stores;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    const config = loadConfig({
      DATABASE_URL: 'sqlite::memory:',
      LLM_PROVIDER: 'none',
      SEED_DIR: resolve(import.meta.dirname, '../../seed'),
      LOCATIONS_CSV: resolve(import.meta.dirname, '../../data/ga-locations-2026.csv'),
    });
    const logger = createLogger('error');
    stores = await openStores(config, georgiaProfile, logger);
    app = createApp({ config, logger, profile: georgiaProfile, llm: null, stores });
  }, 120_000);

  afterAll(async () => {
    await stores.close();
  });

  it("answers the owner's Example 1: seven consecutive no-quota Bonus peak-rut weekends Oct 24–Dec 5", async () => {
    const res = await app.request('/api/plans/build', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        season: 2026,
        animals: ['Deer'],
        days: {
          weekdays: ['Sat', 'Sun'],
          ranges: [{ from: '2026-10-24', to: '2026-12-06' }],
        },
        priorities: ['peak_rut', 'bonus', 'success', 'distance'],
        today: '2026-07-15',
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const plan = (await res.json()) as SeasonPlanResult;
    expect(plan.state).toBe('georgia');
    expect(plan.rut_source?.key).toBe('ga-dnr-dvc-2015');
    expect(plan.trips.map((t) => t.location_name)).toEqual([
      expect.stringContaining('Ohoopee Dunes North'),
      expect.stringContaining('Beaverdam'),
      expect.stringContaining('Paulding Forest'),
      expect.stringContaining('Cedar Creek'),
      expect.stringContaining('Dawson Forest'),
      expect.stringContaining('Rich Mountain'),
      expect.stringContaining('Blue Ridge'),
    ]);
    expect(plan.totals.bonus_hunts).toBe(7);
    expect(plan.quota.closed).toBe(false);
    expect(plan.quota.hunts.length).toBeGreaterThan(0);
    expect(plan.disclaimer).toContain('official regulations');
  });

  it("answers the owner's Example 2: Dec 24–Jan 3 Firearms Deer with Lake Seminole booked Dec 26–28", async () => {
    const semRes = await stores.hunts.searchHunts(
      {
        scope: 'public',
        seasonStartYears: [2026],
        animals: ['Deer'],
        weaponTypes: ['Firearms'],
        text: 'Lake Seminole',
      },
      { limit: 20, offset: 0 },
    );
    const seminole = semRes.hunts.find(
      (h) => h.start_date !== null && h.end_date !== null && h.start_date <= '2026-12-26' && h.end_date >= '2026-12-28',
    );
    if (!seminole) throw new Error('expected Lake Seminole Firearms Deer hunt covering Dec 26-28 in 2026 seed');

    const input = SeasonPlanInputSchema.parse({
      season: 2026,
      animals: ['Deer'],
      weapons: ['Firearms'],
      days: { ranges: [{ from: '2026-12-24', to: '2027-01-03' }] },
      priorities: ['peak_rut', 'bonus', 'success', 'distance'],
      today: '2026-12-22',
    });
    const plan = await buildSeasonPlan(stores, georgiaProfile, input, {
      daysSource: 'free_dates',
      booked: [
        {
          hunt_id: seminole.id,
          location_name: seminole.location_name,
          animal: seminole.animal,
          weapon_type: seminole.weapon_type,
          days: [{ from: '2026-12-26', to: '2026-12-28' }],
        },
      ],
    });
    expect(plan.days_source).toBe('free_dates');
    expect(plan.trips.length).toBeGreaterThanOrEqual(2);
    expect(plan.trips[0]?.location_name).toContain('Mayhaw');
    expect(plan.trips[0]?.days).toEqual([{ from: '2026-12-24', to: '2026-12-25' }]);
    expect(plan.trips[1]?.location_name).toContain('Lake Seminole');
    expect(plan.trips[1]?.days).toEqual([{ from: '2026-12-29', to: '2027-01-03' }]);
    expect(plan.trips.every((t) => t.peak_rut_days > 0)).toBe(true);
    expect(plan.totals.peak_rut_days).toBe(8);
    expect(plan.quota.closed).toBe(true);
    expect(plan.quota.closed_message).toBe('Applications closed September 1');
  });

  it('resolves valid hunts with alternatives and flags missing or shifted hunts', async () => {
    const buildRes = await app.request('/api/plans/build', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        season: 2026,
        animals: ['Deer'],
        days: { ranges: [{ from: '2026-11-07', to: '2026-11-08' }] },
        today: '2026-07-15',
      }),
    });
    const plan = (await buildRes.json()) as SeasonPlanResult;
    const trip = plan.trips[0];
    if (!trip) throw new Error('expected at least one trip');

    const res = await app.request('/api/plans/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [
          { hunt_id: trip.hunt_id, start_date: trip.start_date, days: trip.days, mark: 'going' },
          { hunt_id: trip.hunt_id, start_date: '2025-01-01', days: trip.days, mark: 'going' },
          { hunt_id: 9999999, start_date: null, days: null, mark: 'interested' },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as PlanResolveResponse;
    expect(body.items).toHaveLength(3);
    expect(body.items[0]?.changed).toBe(false);
    expect(body.items[0]?.hunt?.id).toBe(trip.hunt_id);
    expect(body.items[0]?.alternatives.length).toBeGreaterThan(0);
    expect(body.items[1]).toMatchObject({
      changed: true,
      message: 'This hunt has changed since the plan was made',
      hunt: null,
    });
    expect(body.items[2]).toMatchObject({
      changed: true,
      message: 'This hunt has changed since the plan was made',
      hunt: null,
    });
  });
});

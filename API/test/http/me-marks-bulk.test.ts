import { beforeAll, describe, expect, it } from 'vitest';
import type { BulkMarksResponse, MyMarksResponse } from '../../src/http/rpc.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';

describe('PUT /api/me/marks (atomic bulk save)', () => {
  let ctx: AuthApp;
  let ann: string;
  let bob: string;
  let huntA: number;
  let huntB: number;

  beforeAll(async () => {
    ctx = authApp();
    const labels = await seedHunts(ctx.stores);
    huntA = labels.get('nearDeerFirearms') ?? 0;
    huntB = labels.get('farDeerFirearms') ?? 0;
    if (!huntA || !huntB) throw new Error('expected fixture hunts');
    ann = (await signedInUser(ctx, { email: 'bulk-ann@example.org', role: 'user' })).cookie;
    bob = (await signedInUser(ctx, { email: 'bulk-bob@example.org', role: 'user' })).cookie;
  });

  const listMarks = async (cookie: string): Promise<MyMarksResponse['marks']> => {
    const res = await ctx.request('/api/me/marks', { cookie });
    expect(res.status).toBe(200);
    return ((await res.json()) as MyMarksResponse).marks;
  };

  it('requires sign-in', async () => {
    const res = await ctx.request('/api/me/marks', {
      method: 'PUT',
      json: { marks: [{ hunt_id: huntA, status: 'going' }] },
    });
    expect(res.status).toBe(401);
  });

  it('rolls back everything when one mark is invalid', async () => {
    const res = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: ann,
      json: {
        marks: [
          { hunt_id: huntA, status: 'going' },
          { hunt_id: 9999999, status: 'going' },
        ],
      },
    });
    expect(res.status).toBe(404);
    expect(await listMarks(ann)).toEqual([]);
  });

  it('respects skip and replace modes, leaves another user untouched, and supports add_days + Undo', async () => {
    // Seed Bob with a mark on huntA to ensure isolation.
    const bobRes = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: bob,
      json: { marks: [{ hunt_id: huntA, status: 'interested' }] },
    });
    expect(bobRes.status).toBe(200);

    // Get huntA's own date range so our days are valid.
    const hA = await ctx.stores.hunts.getHunt(huntA);
    if (!hA?.start_date || !hA.end_date) throw new Error('expected dated huntA');
    const d1 = hA.start_date;
    const d2 = hA.end_date;

    // Initial Going mark for Ann on day 1 only.
    const initRes = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: ann,
      json: { marks: [{ hunt_id: huntA, status: 'going', days: [{ from: d1, to: d1 }] }] },
    });
    expect(initRes.status).toBe(200);
    expect(initRes.headers.get('cache-control')).toBe('no-store');

    // skip leaves huntA untouched while adding huntB.
    const skipRes = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: ann,
      json: {
        marks: [
          { hunt_id: huntA, status: 'interested', mode: 'skip' },
          { hunt_id: huntB, status: 'interested', mode: 'skip' },
        ],
      },
    });
    expect(skipRes.status).toBe(200);
    const skipBody = (await skipRes.json()) as BulkMarksResponse;
    expect(skipBody.skipped).toEqual([huntA]);
    expect(skipBody.marks.map((m) => m.hunt_id)).toEqual([huntB]);

    // add_days adds day 2 to existing Going mark on huntA.
    const addRes = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: ann,
      json: { marks: [{ hunt_id: huntA, status: 'going', days: [{ from: d2, to: d2 }], mode: 'add_days' }] },
    });
    expect(addRes.status).toBe(200);
    const addBody = (await addRes.json()) as BulkMarksResponse;
    expect(addBody.previous).toEqual([{ hunt_id: huntA, status: 'going', days: [{ from: d1, to: d1 }] }]);

    const afterAdd = await listMarks(ann);
    const markA = afterAdd.find((m) => m.hunt_id === huntA);
    expect(markA?.status).toBe('going');
    if (d1 !== d2) {
      expect(markA?.days).toContainEqual({ from: d2, to: d2 });
    }

    // Undo restores exact previous state.
    const undoRes = await ctx.request('/api/me/marks', {
      method: 'PUT',
      cookie: ann,
      json: {
        marks: [
          ...addBody.previous.map((p) => ({
            hunt_id: p.hunt_id,
            status: p.status,
            days: p.days,
            mode: 'replace' as const,
          })),
          { hunt_id: huntB, status: null, mode: 'replace' as const },
        ],
      },
    });
    expect(undoRes.status).toBe(200);
    const afterUndo = await listMarks(ann);
    expect(afterUndo.map((m) => m.hunt_id)).toEqual([huntA]);
    expect(afterUndo[0]?.days).toEqual([{ from: d1, to: d1 }]);

    // Bob's mark is completely untouched.
    const bobMarks = await listMarks(bob);
    expect(bobMarks.map((m) => [m.hunt_id, m.status])).toEqual([[huntA, 'interested']]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  decodePlanLink,
  encodePlanLink,
  fitPlanLink,
  MAX_PLAN_ITEMS,
  MAX_PLAN_LINK_LENGTH,
  type PlanLinkData,
} from '../../src/domain/plan-link.js';

describe('plan-link codec', () => {
  const sample: PlanLinkData = {
    state: 'ga',
    season: 2026,
    items: [
      { huntId: 101, startDate: '2026-10-24', days: [{ from: '2026-10-24', to: '2026-10-24' }], mark: 'going' },
      { huntId: 202, startDate: '2026-11-07', days: [{ from: '2026-11-07', to: '2026-11-08' }], mark: 'going' },
      { huntId: 303, startDate: '2026-11-05', days: null, mark: 'interested' },
    ],
  };

  it('round-trips a valid plan link and starts with v1.', () => {
    const code = encodePlanLink(sample);
    expect(code.startsWith('v1.')).toBe(true);
    expect(code.length).toBeLessThan(MAX_PLAN_LINK_LENGTH);
    expect(decodePlanLink(code)).toEqual({ ok: true, data: sample });
  });

  it('rejects empty, wrong-version, unknown-state, and truncated codes', () => {
    expect(decodePlanLink('')).toEqual({ ok: false, reason: 'empty' });
    expect(decodePlanLink('v2.abc')).toEqual({ ok: false, reason: 'bad_version' });

    const code = encodePlanLink(sample);
    expect(decodePlanLink(code.slice(0, Math.floor(code.length / 2)))).toEqual({ ok: false, reason: 'corrupt' });

    const unknownState = `v1.${btoa(JSON.stringify({ v: 1, s: 'fl', y: 2026, h: [[1, '2026-10-24', 'g', null]] }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')}`;
    expect(decodePlanLink(unknownState)).toEqual({ ok: false, reason: 'unknown_state' });
  });

  it('rejects more than MAX_PLAN_ITEMS hunts and oversized codes', () => {
    const tooMany: PlanLinkData = {
      state: 'ga',
      season: 2026,
      items: Array.from({ length: MAX_PLAN_ITEMS + 1 }, (_, i) => ({
        huntId: i + 1,
        startDate: '2026-10-24',
        days: null,
        mark: 'going' as const,
      })),
    };
    expect(() => encodePlanLink(tooMany)).toThrow();

    const wireTooMany = `v1.${btoa(
      JSON.stringify({
        v: 1,
        s: 'ga',
        y: 2026,
        h: Array.from({ length: MAX_PLAN_ITEMS + 1 }, (_, i) => [i + 1, '2026-10-24', 'g', null]),
      }),
    )
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')}`;
    expect(decodePlanLink(wireTooMany)).toEqual({ ok: false, reason: 'too_many' });
    expect(decodePlanLink(`v1.${'A'.repeat(MAX_PLAN_LINK_LENGTH)}`)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('rejects duplicate hunt ids in encodePlanLink and decodePlanLink', () => {
    const dup: PlanLinkData = {
      state: 'ga',
      season: 2026,
      items: [
        { huntId: 101, startDate: '2026-10-24', days: [{ from: '2026-10-24', to: '2026-10-24' }], mark: 'going' },
        { huntId: 101, startDate: '2026-10-24', days: [{ from: '2026-10-25', to: '2026-10-25' }], mark: 'going' },
      ],
    };
    expect(() => encodePlanLink(dup)).toThrow(/Duplicate hunt id/);

    const wireDup = `v1.${btoa(
      JSON.stringify({
        v: 1,
        s: 'ga',
        y: 2026,
        h: [
          [101, '2026-10-24', 'g', null],
          [101, '2026-10-24', 'g', null],
        ],
      }),
    )
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')}`;
    expect(decodePlanLink(wireDup)).toEqual({ ok: false, reason: 'corrupt' });
  });

  it('trims oversized plans in fitPlanLink, dropping interested quota items first', () => {
    const manyRanges = Array.from({ length: 8 }, (_, r) => ({
      from: `2026-10-${String(r * 2 + 10).padStart(2, '0')}`,
      to: `2026-10-${String(r * 2 + 10).padStart(2, '0')}`,
    }));
    const oversized: PlanLinkData = {
      state: 'ga',
      season: 2026,
      items: Array.from({ length: MAX_PLAN_ITEMS }, (_, i) => ({
        huntId: i + 1,
        startDate: '2026-10-10',
        days: manyRanges,
        mark: i >= 45 ? ('interested' as const) : ('going' as const),
      })),
    };
    expect(() => encodePlanLink(oversized)).toThrow();
    const fitted = fitPlanLink(oversized);
    if (!fitted) throw new Error('expected fitted plan link');
    expect(fitted.truncated).toBe(true);
    expect(fitted.includedCount).toBeLessThan(MAX_PLAN_ITEMS);
    expect(fitted.code.length).toBeLessThanOrEqual(MAX_PLAN_LINK_LENGTH);
    const decoded = decodePlanLink(fitted.code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.items).toHaveLength(fitted.includedCount);
      expect(decoded.data.items.every((item) => item.mark === 'going')).toBe(true);
    }
  });
});

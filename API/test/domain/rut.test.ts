import { describe, expect, it } from 'vitest';
import { RUT_STAGES, rutPeak, rutStageOn, rutStages, rutZone, RutSeedSchema } from '../../src/domain/rut.js';

const dates = (peakStart: string, season: number) =>
  rutStages(peakStart, season).map((s) => [s.key, s.from, s.to] as const);

describe('rut stages', () => {
  it('anchors every stage to the county’s own peak week (Jones County, Nov 3)', () => {
    expect(dates('11-03', 2026)).toEqual([
      ['pre', '2026-10-06', '2026-10-19'],
      ['chasing', '2026-10-20', '2026-11-02'],
      ['peak', '2026-11-03', '2026-11-16'],
      ['post', '2026-11-17', '2026-11-30'],
      ['second', '2026-12-01', '2026-12-14'],
    ]);
  });

  it('runs into January in the same hunt year (Seminole County, Dec 22)', () => {
    expect(dates('12-22', 2026)).toEqual([
      ['pre', '2026-11-24', '2026-12-07'],
      ['chasing', '2026-12-08', '2026-12-21'],
      ['peak', '2026-12-22', '2027-01-04'],
      ['post', '2027-01-05', '2027-01-18'],
      ['second', '2027-01-19', '2027-02-01'],
    ]);
  });

  it('takes the season’s start year, not a calendar year', () => {
    expect(rutPeak('10-13', 2025)).toBe('2025-10-13');
    expect(rutPeak('01-05', 2025)).toBe('2026-01-05'); // a peak after July would be next calendar year
    expect(dates('10-13', 2026)[0]).toEqual(['pre', '2026-09-15', '2026-09-28']);
  });

  it('gives each day near the rut exactly one stage, and none outside it', () => {
    const stages = rutStages('11-10', 2026);
    for (let i = 1; i < stages.length; i++) {
      const previousEnd = new Date(`${stages[i - 1]?.to ?? ''}T00:00:00Z`).getTime();
      expect(new Date(`${stages[i]?.from ?? ''}T00:00:00Z`).getTime() - previousEnd).toBe(86_400_000);
    }
    expect(RUT_STAGES).toHaveLength(5);
    expect(rutStageOn('11-03', 2026, '2026-11-10')).toBe('peak'); // Jones on Nov 10
    expect(rutStageOn('10-13', 2026, '2026-11-10')).toBe('second'); // Glynn
    expect(rutStageOn('11-17', 2026, '2026-11-10')).toBe('chasing'); // Fannin
    expect(rutStageOn('12-22', 2026, '2026-11-10')).toBeNull(); // Seminole hasn't started
    expect(rutStageOn('11-03', 2026, '2026-10-05')).toBeNull();
  });

  it('groups peak weeks into six display zones', () => {
    expect(['10-13', '10-20', '10-27', '11-03', '11-10', '11-17', '11-24', '12-01', '12-22'].map((p) => rutZone(p).key)).toEqual(
      ['R1', 'R1', 'R2', 'R3', 'R4', 'R5', 'R5', 'R6', 'R6'],
    );
  });

  it('refuses a map listing a county twice or a bad week', () => {
    const map = (counties: unknown[]) => ({
      format: 'ga-hunts/rut/v1',
      source: { key: 'k', name: 'n', url: 'https://example.org' },
      counties,
    });
    const jones = { county: 'Jones', peak_start: '11-03', low_sample: false };
    expect(RutSeedSchema.safeParse(map([jones])).success).toBe(true);
    expect(RutSeedSchema.safeParse(map([jones, { ...jones, county: 'jones' }])).success).toBe(false);
    expect(RutSeedSchema.safeParse(map([{ ...jones, peak_start: '11-3' }])).success).toBe(false);
    expect(RutSeedSchema.safeParse(map([{ ...jones, peak_start: '13-01' }])).success).toBe(false);
  });
});

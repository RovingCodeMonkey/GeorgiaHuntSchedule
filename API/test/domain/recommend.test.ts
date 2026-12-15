import { describe, expect, it } from 'vitest';
import type { AreaBearHarvest, AreaTurkeyHarvest } from '../../src/domain/county-harvest.js';
import {
  bearQuality,
  closeness,
  CLOSENESS_SCALE,
  deerQuality,
  isSmallHunt,
  markBoost,
  recommendScore,
  SMALL_HUNT_SCALE,
  turkeyQuality,
} from '../../src/domain/recommend.js';

type BearArea = Pick<AreaBearHarvest, 'levelRange' | 'land'>;
type TurkeyArea = Pick<AreaTurkeyHarvest, 'levelRange' | 'land'>;

const bearLand = (perYear: number): BearArea['land'] => ({ seasons: [], perYear, sourceNames: [] });
const turkeyLand = (perSqMi: number | null): TurkeyArea['land'] => ({
  kind: 'count',
  seasons: [],
  perYear: 12,
  perSqMi,
  sourceNames: [],
});

describe('closeness', () => {
  it('is 1 on the doorstep and without a search point', () => {
    expect(closeness(0)).toBe(1);
    expect(closeness(null)).toBe(1);
    expect(closeness(null, true)).toBe(1);
  });

  it('costs 40% at 40 miles, 60% for a small hunt', () => {
    expect(CLOSENESS_SCALE).toBeCloseTo(60);
    expect(SMALL_HUNT_SCALE).toBeCloseTo(80 / 3);
    expect(closeness(40)).toBeCloseTo(0.6);
    expect(closeness(40, true)).toBeCloseTo(0.4);
  });

  it('uses the steeper curve only for deer hunts under 35 hunters', () => {
    expect(isSmallHunt('Deer', 34)).toBe(true);
    expect(isSmallHunt('Deer', 35)).toBe(false);
    expect(isSmallHunt('Deer', null)).toBe(false);
    expect(isSmallHunt('Bear', 5)).toBe(false);
  });
});

describe('deerQuality', () => {
  it('is the average over the typical rate, clamped to 1/3–3', () => {
    expect(deerQuality(0.3, 0.15)).toBeCloseTo(2);
    expect(deerQuality(0.9, 0.15)).toBe(3);
    expect(deerQuality(0.01, 0.15)).toBeCloseTo(1 / 3);
  });

  it('is 1 without history', () => {
    expect(deerQuality(null, null)).toBe(1);
    expect(deerQuality(0.2, null)).toBe(1);
    expect(deerQuality(0.2, 0)).toBe(1);
  });
});

describe('bear and turkey quality', () => {
  it('is 1 without figures', () => {
    expect(bearQuality(null)).toBe(1);
    expect(turkeyQuality({ levelRange: null, land: null })).toBe(1);
  });

  it('takes the highest county level', () => {
    expect(bearQuality({ levelRange: ['low', 'high'], land: null })).toBeCloseTo(1.6);
    expect(bearQuality({ levelRange: ['rare', 'rare'], land: null })).toBeCloseTo(0.7);
    expect(turkeyQuality({ levelRange: ['moderate', 'moderate'], land: null })).toBeCloseTo(1.3);
  });

  it('adds up to half again for the land’s own figures', () => {
    expect(bearQuality({ levelRange: ['moderate', 'moderate'], land: bearLand(5) })).toBeCloseTo(1.3 * 1.25);
    expect(bearQuality({ levelRange: ['moderate', 'moderate'], land: bearLand(40) })).toBeCloseTo(1.3 * 1.5);
    expect(turkeyQuality({ levelRange: ['high', 'high'], land: turkeyLand(0.3) })).toBeCloseTo(1.6 * 1.5);
    // A WMA without a rate shown (few birds or little land) adds nothing.
    expect(turkeyQuality({ levelRange: ['high', 'high'], land: turkeyLand(null) })).toBeCloseTo(1.6);
  });
});

describe('markBoost', () => {
  it('takes the largest that applies', () => {
    expect(markBoost('going', true)).toBe(2);
    expect(markBoost('interested', true)).toBe(1.5);
    expect(markBoost(null, true)).toBe(1.25);
    expect(markBoost(null, false)).toBe(1);
  });

  it('gives an Ignored hunt no boost, even at a marked land', () => {
    expect(markBoost('ignored', true)).toBe(1);
  });
});

describe('recommendScore', () => {
  // The plan's worked example read F, B, E, C, D, A with its constants. The owner's steeper curves
  // (Dec 14) cost C, a small hunt 90 miles away, more: it falls below D.
  it('orders the plan’s worked example F, B, E, D, C, A', () => {
    const typical = 0.15;
    const hunts = [
      { id: 'A', miles: 12, hunters: 300, avg: 0.1, boost: 1 },
      { id: 'B', miles: 45, hunters: 400, avg: 0.3, boost: 1 },
      { id: 'C', miles: 90, hunters: 25, avg: 0.45, boost: 1 },
      { id: 'D', miles: 20, hunters: null, avg: null, boost: 1 },
      { id: 'E', miles: 30, hunters: 150, avg: 0.12, boost: markBoost('interested', false) },
      { id: 'F', miles: 25, hunters: 250, avg: 0.15, boost: markBoost('going', false) },
    ];
    const scored = hunts.map((h) => ({
      id: h.id,
      score: recommendScore({
        quality: deerQuality(h.avg, h.avg === null ? null : typical),
        miles: h.miles,
        small: isSmallHunt('Deer', h.hunters),
        boost: h.boost,
      }),
    }));
    expect(scored.sort((a, b) => b.score - a.score).map((s) => s.id)).toEqual(['F', 'B', 'E', 'D', 'C', 'A']);
    // Quality 3 (0.45 over 0.15) × 1 / (1 + 90 / 26.7).
    expect(scored.find((s) => s.id === 'C')?.score).toBeCloseTo(0.686, 2);
  });
});

import { describe, expect, it } from 'vitest';
import {
  acresOf,
  detectLandChanges,
  freshness,
  isExpansion,
  landChangeFor,
  landChangeLabel,
  type HuntYearLands,
  type LandChangeFacts,
  type LandInYear,
} from '../../src/domain/land-changes.js';
import { recommendScore } from '../../src/domain/recommend.js';

const land = (landId: number, key: string, acres: number | null, types: string[] = ['WMA']): LandInYear => ({
  landId,
  key,
  locationTypes: types,
  acres,
});
const year = (season: number, lands: LandInYear[], aliased: number[] = []): HuntYearLands => ({
  season,
  lands,
  aliased,
});
const flag = (kind: 'new' | 'expanded', season: number, dismissedAt: string | null = null): LandChangeFacts => ({
  kind,
  season,
  acresBefore: null,
  acresAfter: null,
  note: null,
  sourceUrl: null,
  dismissedAt,
});

describe('acres and expansion', () => {
  it('reads the acres off a booklet info line', () => {
    expect(acresOf('6,870 acres • 229.426.5267')).toBe(6870);
    expect(acresOf('41 acres • 912.262.3173.')).toBe(41);
    expect(acresOf('229.426.5267')).toBeNull();
    expect(acresOf('0 acres')).toBeNull();
  });

  it('needs both 10% and 100 acres more', () => {
    expect(isExpansion(1000, 1100)).toBe(true);
    expect(isExpansion(1000, 1099)).toBe(false); // 9.9%
    expect(isExpansion(500, 599)).toBe(false); // 20%, but 99 acres
    expect(isExpansion(20_000, 21_000)).toBe(false); // 1,000 acres, but 5%
    expect(isExpansion(6818, 7589)).toBe(true); // Allatoona WMA, 2026
  });
});

describe('landChangeFor', () => {
  it('keeps a flag two hunt years: the year it applies to, then "last season"', () => {
    const changes = [flag('new', 2026)];
    expect(landChangeFor(changes, 2025)).toBeNull();
    expect(landChangeFor(changes, 2026)).toMatchObject({ kind: 'new', age: 0 });
    expect(landChangeFor(changes, 2027)).toMatchObject({ kind: 'new', age: 1 });
    expect(landChangeFor(changes, 2028)).toBeNull();
  });

  it('prefers the more recent flag, then New, and never a removed one', () => {
    expect(landChangeFor([flag('new', 2025), flag('expanded', 2026)], 2026)).toMatchObject({
      kind: 'expanded',
      age: 0,
    });
    expect(landChangeFor([flag('expanded', 2026), flag('new', 2026)], 2026)).toMatchObject({ kind: 'new', age: 0 });
    expect(landChangeFor([flag('new', 2026, '2026-12-15T00:00:00Z')], 2026)).toBeNull();
  });

  it('words the badge and sizes the Recommended bump by kind and age', () => {
    expect(landChangeLabel({ kind: 'new', age: 0 })).toBe('New');
    expect(landChangeLabel({ kind: 'expanded', age: 1 })).toBe('Expanded last season');
    expect(freshness({ kind: 'new', age: 0 })).toBeCloseTo(1.3);
    expect(freshness({ kind: 'new', age: 1 })).toBeCloseTo(1.15);
    expect(freshness({ kind: 'expanded', age: 0 })).toBeCloseTo(1.2);
    expect(freshness({ kind: 'expanded', age: 1 })).toBeCloseTo(1.1);
    expect(freshness(null)).toBe(1);
  });

  it('works the plan’s example: a new land 50 miles from Macon with no history', () => {
    const score = (age: 0 | 1 | null): number =>
      recommendScore({ quality: 1, miles: 50, freshness: freshness(age === null ? null : { kind: 'new', age }) });
    expect(score(0)).toBeCloseTo(0.709, 3);
    expect(score(1)).toBeCloseTo(0.627, 3);
    expect(score(null)).toBeCloseTo(0.545, 3);
  });
});

describe('detectLandChanges', () => {
  it('flags nothing in the first year held, then lands with no earlier hunts as New', () => {
    const { changes } = detectLandChanges([
      year(2023, [land(1, 'ALPHA WMA', 1000)]),
      year(2024, [land(1, 'ALPHA WMA', 1000), land(2, 'BETA WMA', 500)]),
    ]);
    expect(changes).toEqual([{ landId: 2, season: 2024, kind: 'new', acresBefore: null, acresAfter: 500 }]);
  });

  it('flags an expansion of 10% and 100 acres over the previous year, not a smaller one', () => {
    const { changes } = detectLandChanges([
      year(2024, [land(1, 'ALPHA WMA', 1000), land(2, 'BETA WMA', 5000), land(3, 'GAMMA WMA', null)]),
      year(2025, [land(1, 'ALPHA WMA', 1120), land(2, 'BETA WMA', 5300), land(3, 'GAMMA WMA', 900)]),
    ]);
    expect(changes).toEqual([{ landId: 1, season: 2025, kind: 'expanded', acresBefore: 1000, acresAfter: 1120 }]);
  });

  it('never flags a VPA that became a WMA, under its old land or a new one', () => {
    const { changes, skipped } = detectLandChanges([
      year(2024, [land(1, 'TREAT MOUNTAIN VPA', 5087, ['VPA']), land(2, 'COCHRANS CREEK VPA', 2507, ['VPA'])]),
      year(2025, [
        // The same land, now listed as a WMA, with 43% more acres.
        land(1, 'TREAT MOUNTAIN VPA', 7260, ['WMA']),
        // A new land whose name is the old VPA's with the suffix changed.
        land(3, 'COCHRANS CREEK WMA', 2057, ['WMA']),
      ]),
    ]);
    expect(changes).toEqual([]);
    expect(skipped).toEqual([
      { landId: 1, season: 2025, reason: 'vpa-to-wma' },
      { landId: 3, season: 2025, reason: 'vpa-to-wma' },
    ]);
  });

  it('still flags a VPA whose acres grew while it stayed a VPA', () => {
    const { changes } = detectLandChanges([
      year(2023, [land(1, 'TALLAPOOSA RIVER VPA', 3053, ['VPA'])]),
      year(2024, [land(1, 'TALLAPOOSA RIVER VPA', 5215, ['VPA'])]),
    ]);
    expect(changes).toMatchObject([{ landId: 1, kind: 'expanded' }]);
  });

  it('counts a land staff aliased to an earlier listing as held (a rename is not new)', () => {
    const { changes } = detectLandChanges([
      year(2023, [land(1, 'CEDAR CREEK WMA', 41_505)], [2]),
      year(2024, [land(1, 'CEDAR CREEK WMA', 40_000), land(2, 'LITTLE RIVER WMA', 1505)]),
    ]);
    expect(changes).toEqual([]);
  });

  it('reads years in order whatever order they come in', () => {
    const { changes } = detectLandChanges([
      year(2025, [land(1, 'ALPHA WMA', 1000), land(2, 'BETA WMA', 10)]),
      year(2024, [land(1, 'ALPHA WMA', 1000)]),
    ]);
    expect(changes).toMatchObject([{ landId: 2, season: 2025, kind: 'new' }]);
  });
});

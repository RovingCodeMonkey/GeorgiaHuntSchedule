import { describe, expect, it } from 'vitest';
import {
  daysOrWhole,
  daysWithin,
  DayRangesSchema,
  fitDays,
  huntDays,
  intersectDays,
  MAX_DAY_RANGES,
  nextDay,
  normalizeDays,
  previousDay,
  sameDays,
  subtractDays,
} from '../../src/domain/mark-days.js';

const r = (from: string, to: string) => ({ from, to });

describe('mark days', () => {
  it('steps a day across months and years', () => {
    expect(nextDay('2026-09-30')).toBe('2026-10-01');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });

  it('sorts and merges ranges that overlap or touch', () => {
    expect(
      normalizeDays([
        r('2026-09-26', '2026-09-27'),
        r('2026-09-12', '2026-09-16'),
        r('2026-09-17', '2026-09-17'),
        r('2026-09-19', '2026-09-20'),
        r('2026-09-19', '2026-09-19'),
      ]),
    ).toEqual([r('2026-09-12', '2026-09-17'), r('2026-09-19', '2026-09-20'), r('2026-09-26', '2026-09-27')]);
    expect(normalizeDays([r('2026-12-30', '2026-12-31'), r('2027-01-01', '2027-01-02')])).toEqual([
      r('2026-12-30', '2027-01-02'),
    ]);
    expect(normalizeDays([])).toEqual([]);
  });

  it('checks each range lies inside one of the outer ranges', () => {
    const hunt = huntDays('2026-09-12', '2026-10-16');
    expect(daysWithin([r('2026-09-12', '2026-09-13'), r('2026-10-16', '2026-10-16')], hunt)).toBe(true);
    expect(daysWithin([r('2026-09-11', '2026-09-13')], hunt)).toBe(false);
    expect(daysWithin([r('2026-09-12', '2026-09-13')], null)).toBe(false);
    const own = [r('2026-09-12', '2026-09-16'), r('2026-09-19', '2026-09-20')];
    expect(daysWithin([r('2026-09-13', '2026-09-14'), r('2026-09-20', '2026-09-20')], own)).toBe(true);
    // Across the gap between two batches.
    expect(daysWithin([r('2026-09-15', '2026-09-19')], own)).toBe(false);
    // Touching batches count as one.
    expect(daysWithin([r('2026-09-15', '2026-09-18')], [...own, r('2026-09-17', '2026-09-18')])).toBe(true);
  });

  it('clamps stored ranges to the hunt at read time; none left is the whole hunt', () => {
    const stored = [r('2026-09-12', '2026-09-13'), r('2026-10-10', '2026-10-16')];
    expect(fitDays(stored, '2026-09-12', '2026-10-16')).toEqual(stored);
    expect(fitDays(stored, '2026-09-12', '2026-10-12')).toEqual([r('2026-09-12', '2026-09-13')]);
    expect(fitDays(stored, '2026-11-01', '2026-11-30')).toBeNull();
    expect(fitDays([], '2026-09-12', '2026-10-16')).toBeNull();
    expect(fitDays(stored, null, null)).toBeNull();
  });

  it('intersects two lists of ranges', () => {
    const invite = [r('2026-09-12', '2026-09-16'), r('2026-09-19', '2026-09-20'), r('2026-09-26', '2026-09-27')];
    const own = [r('2026-09-14', '2026-09-20')];
    expect(intersectDays(invite, own)).toEqual([r('2026-09-14', '2026-09-16'), r('2026-09-19', '2026-09-20')]);
    expect(intersectDays(invite, [r('2026-10-01', '2026-10-02')])).toEqual([]);
  });

  it('compares lists and stores every day of the hunt as the whole hunt', () => {
    expect(
      sameDays([r('2026-09-12', '2026-09-13'), r('2026-09-14', '2026-09-14')], [r('2026-09-12', '2026-09-14')]),
    ).toBe(true);
    expect(sameDays(null, null)).toBe(true);
    expect(sameDays(null, [r('2026-09-12', '2026-09-14')])).toBe(false);
    expect(
      daysOrWhole([r('2026-09-12', '2026-09-30'), r('2026-10-01', '2026-10-16')], '2026-09-12', '2026-10-16'),
    ).toBeNull();
    expect(daysOrWhole([r('2026-09-12', '2026-09-30')], '2026-09-12', '2026-10-16')).toEqual([
      r('2026-09-12', '2026-09-30'),
    ]);
  });

  it('takes 1 to MAX_DAY_RANGES ordered ranges in a body', () => {
    expect(DayRangesSchema.safeParse([r('2026-09-12', '2026-09-13')]).success).toBe(true);
    expect(DayRangesSchema.safeParse([]).success).toBe(false);
    expect(DayRangesSchema.safeParse([r('2026-09-13', '2026-09-12')]).success).toBe(false);
    expect(DayRangesSchema.safeParse([{ from: '2026-09-13' }]).success).toBe(false);
    const many = Array.from({ length: MAX_DAY_RANGES + 1 }, () => r('2026-09-12', '2026-09-12'));
    expect(DayRangesSchema.safeParse(many).success).toBe(false);
  });

  it('steps a day back across months and years', () => {
    expect(previousDay('2026-10-01')).toBe('2026-09-30');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
    expect(previousDay('2028-03-01')).toBe('2028-02-29');
  });

  it('takes days off: apart, touching, inside, over the whole and across the new year', () => {
    const free = [r('2026-12-24', '2027-01-03')];
    expect(subtractDays(free, [r('2026-11-01', '2026-11-05')])).toEqual(free);
    expect(subtractDays(free, [r('2026-12-20', '2026-12-24')])).toEqual([r('2026-12-25', '2027-01-03')]);
    expect(subtractDays(free, [r('2027-01-03', '2027-01-09')])).toEqual([r('2026-12-24', '2027-01-02')]);
    expect(subtractDays(free, [r('2026-12-26', '2026-12-28')])).toEqual([
      r('2026-12-24', '2026-12-25'),
      r('2026-12-29', '2027-01-03'),
    ]);
    expect(subtractDays(free, [r('2026-12-31', '2027-01-01')])).toEqual([
      r('2026-12-24', '2026-12-30'),
      r('2027-01-02', '2027-01-03'),
    ]);
    expect(subtractDays(free, [r('2026-12-01', '2027-01-31')])).toEqual([]);
    expect(subtractDays(free, [])).toEqual(free);
  });

  it('takes several runs off several, unsorted and overlapping, and merges what is left', () => {
    expect(
      subtractDays(
        [r('2026-12-10', '2026-12-12'), r('2026-12-01', '2026-12-05'), r('2026-12-06', '2026-12-07')],
        [r('2026-12-11', '2026-12-11'), r('2026-12-03', '2026-12-04'), r('2026-12-04', '2026-12-04')],
      ),
    ).toEqual([
      r('2026-12-01', '2026-12-02'),
      r('2026-12-05', '2026-12-07'),
      r('2026-12-10', '2026-12-10'),
      r('2026-12-12', '2026-12-12'),
    ]);
  });
});

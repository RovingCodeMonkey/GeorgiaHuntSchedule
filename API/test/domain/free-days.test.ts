import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/domain/errors.js';
import {
  changeFreeDays,
  FreeDaysPatchSchema,
  fromToday,
  lastFreeDay,
  MAX_FREE_RANGES,
} from '../../src/domain/free-days.js';
import { nextDay } from '../../src/domain/mark-days.js';

const r = (from: string, to: string) => ({ from, to });
const TODAY = '2026-12-22';

describe('free days', () => {
  it('adds runs, merging those that touch', () => {
    expect(changeFreeDays([r('2026-12-24', '2026-12-26')], { add: [r('2026-12-27', '2027-01-03')] }, TODAY)).toEqual([
      r('2026-12-24', '2027-01-03'),
    ]);
  });

  it('takes a day off, splitting the run', () => {
    expect(changeFreeDays([r('2026-12-24', '2027-01-03')], { remove: [r('2026-12-31', '2026-12-31')] }, TODAY)).toEqual(
      [r('2026-12-24', '2026-12-30'), r('2027-01-01', '2027-01-03')],
    );
  });

  it('leaves a day added and removed in one change off', () => {
    expect(
      changeFreeDays([], { add: [r('2026-12-24', '2026-12-26')], remove: [r('2026-12-26', '2026-12-26')] }, TODAY),
    ).toEqual([r('2026-12-24', '2026-12-25')]);
  });

  it('drops days before today, from old runs and new ones', () => {
    expect(
      changeFreeDays(
        [r('2026-12-01', '2026-12-05'), r('2026-12-20', '2026-12-23')],
        { add: [r('2026-12-10', '2026-12-11')] },
        TODAY,
      ),
    ).toEqual([r('2026-12-22', '2026-12-23')]);
    expect(fromToday([r('2026-12-01', '2026-12-22')], TODAY)).toEqual([r('2026-12-22', '2026-12-22')]);
  });

  it('refuses a day more than two years ahead, but takes one off', () => {
    expect(lastFreeDay(TODAY)).toBe('2028-12-22');
    expect(lastFreeDay('2028-02-29')).toBe('2030-03-01');
    expect(changeFreeDays([], { add: [r('2028-12-22', '2028-12-22')] }, TODAY)).toEqual([
      r('2028-12-22', '2028-12-22'),
    ]);
    expect(() => changeFreeDays([], { add: [r('2028-12-20', '2028-12-23')] }, TODAY)).toThrow(ValidationError);
    expect(changeFreeDays([r('2026-12-24', '2026-12-24')], { remove: [r('2026-12-01', '2029-12-31')] }, TODAY)).toEqual(
      [],
    );
  });

  it(`refuses more than ${String(MAX_FREE_RANGES)} runs after merging`, () => {
    // Every other day, so no two runs touch.
    const days: { from: string; to: string }[] = [];
    let day = '2027-01-01';
    for (let i = 0; i < MAX_FREE_RANGES; i++) {
      days.push(r(day, day));
      day = nextDay(nextDay(day));
    }
    const full = changeFreeDays([], { add: days }, TODAY);
    expect(full).toHaveLength(MAX_FREE_RANGES);
    expect(() => changeFreeDays(full, { add: [r(day, day)] }, TODAY)).toThrow(ValidationError);
    // Joining two runs makes room again.
    expect(changeFreeDays(full, { add: [r('2027-01-02', '2027-01-02')] }, TODAY)).toHaveLength(MAX_FREE_RANGES - 1);
  });

  it('takes a change with days to add or to remove, never neither or anything else', () => {
    expect(FreeDaysPatchSchema.safeParse({ add: [r('2026-12-24', '2026-12-24')] }).success).toBe(true);
    expect(FreeDaysPatchSchema.safeParse({ remove: [r('2026-12-24', '2026-12-24')] }).success).toBe(true);
    expect(FreeDaysPatchSchema.safeParse({}).success).toBe(false);
    expect(FreeDaysPatchSchema.safeParse({ add: [] }).success).toBe(false);
    expect(FreeDaysPatchSchema.safeParse({ add: [r('2026-12-25', '2026-12-24')] }).success).toBe(false);
    expect(FreeDaysPatchSchema.safeParse({ days: [r('2026-12-24', '2026-12-24')] }).success).toBe(false);
  });
});

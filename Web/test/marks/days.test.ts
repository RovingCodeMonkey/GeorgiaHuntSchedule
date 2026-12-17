import { describe, expect, it } from 'vitest';
import {
  dayCount,
  daysOf,
  daysSummary,
  firstDays,
  nextWeekend,
  openingWeekend,
  rangesOf,
  weekendDays,
  wholeHunt,
} from '../../src/marks/days';
import { markDays, markDaysSummary, markLabel } from '../../src/marks/marks';

const r = (from: string, to: string) => ({ from, to });

describe('mark days', () => {
  it('picks the hunt’s first days, never past its end', () => {
    expect(firstDays('2026-09-12', '2026-10-16', 5)).toEqual([
      '2026-09-12',
      '2026-09-13',
      '2026-09-14',
      '2026-09-15',
      '2026-09-16',
    ]);
    expect(firstDays('2026-09-12', '2026-09-13', 5)).toEqual(['2026-09-12', '2026-09-13']);
  });

  it('picks every Saturday and Sunday of the hunt', () => {
    expect(weekendDays('2026-09-12', '2026-09-27')).toEqual([
      '2026-09-12',
      '2026-09-13',
      '2026-09-19',
      '2026-09-20',
      '2026-09-26',
      '2026-09-27',
    ]);
    // Across the year end (Dec 26, 2026 is a Saturday).
    expect(weekendDays('2026-12-28', '2027-01-04')).toEqual(['2027-01-02', '2027-01-03']);
  });

  it('turns picked days into merged ranges and back', () => {
    const picked = ['2026-09-20', '2026-09-12', '2026-09-13', '2026-09-14', '2026-09-19', '2026-09-13'];
    const ranges = rangesOf(picked);
    expect(ranges).toEqual([r('2026-09-12', '2026-09-14'), r('2026-09-19', '2026-09-20')]);
    expect(daysOf(ranges)).toEqual(['2026-09-12', '2026-09-13', '2026-09-14', '2026-09-19', '2026-09-20']);
    expect(dayCount(ranges)).toBe(5);
    expect(rangesOf([])).toEqual([]);
  });

  it('words the ranges, leaving out a month that goes on', () => {
    expect(
      daysSummary([r('2026-09-12', '2026-09-16'), r('2026-09-19', '2026-09-20'), r('2026-09-26', '2026-09-26')]),
    ).toBe('Sep 12–16, 19–20, 26');
    expect(
      daysSummary([r('2026-09-30', '2026-10-02'), r('2026-10-10', '2026-10-11'), r('2026-11-01', '2026-11-01')]),
    ).toBe('Sep 30 – Oct 2, 10–11, Nov 1');
    expect(
      daysSummary([r('2026-09-12', '2026-09-13'), r('2026-09-19', '2026-09-20'), r('2026-09-26', '2026-09-27')], 2),
    ).toBe('Sep 12–13, 19–20 +1 more');
    expect(daysSummary([])).toBe('');
  });

  it('labels a mark by its one range or its day count', () => {
    expect(markLabel({ status: 'going', days: null })).toBe('Going');
    expect(markLabel({ status: 'interested', days: [r('2026-10-03', '2026-10-06')] })).toBe('Interested · Oct 3–6');
    const batches = [r('2026-09-12', '2026-09-16'), r('2026-09-19', '2026-09-20'), r('2026-09-26', '2026-09-27')];
    expect(markLabel({ status: 'going', days: batches })).toBe('Going · 9 days');
    expect(markDaysSummary({ days: batches })).toBe('Sep 12–16, 19–20, 26–27');
    expect(markDaysSummary({ days: null })).toBeNull();
    // A season of weekends: six runs, then the rest counted.
    const weekends = ['05', '12', '19', '26'].flatMap((d) => [
      r(`2026-09-${d}`, `2026-09-${d}`),
      r(`2026-10-${d}`, `2026-10-${d}`),
    ]);
    expect(markDaysSummary({ days: weekends })).toBe('Sep 5, 12, 19, 26, Oct 5, 12 +2 more');
    expect(markDays({ days: [] })).toBeNull();
  });

  it('picks the opening and next weekends inside the hunt', () => {
    // Sep 12, 2026 is a Saturday.
    expect(openingWeekend('2026-09-12', '2026-10-16')).toEqual(['2026-09-12', '2026-09-13']);
    // Opening on a Sunday: that Sunday alone.
    expect(openingWeekend('2026-09-13', '2026-10-16')).toEqual(['2026-09-13']);
    // Ending on the Saturday: no Sunday after the end.
    expect(openingWeekend('2026-09-08', '2026-09-12')).toEqual(['2026-09-12']);
    // A weekday-only hunt has none.
    expect(openingWeekend('2026-09-14', '2026-09-18')).toEqual([]);

    expect(nextWeekend('2026-09-12', '2026-10-16', '2026-08-01')).toEqual(['2026-09-12', '2026-09-13']);
    expect(nextWeekend('2026-09-12', '2026-10-16', '2026-09-16')).toEqual(['2026-09-19', '2026-09-20']);
    expect(nextWeekend('2026-09-12', '2026-10-16', '2026-10-17')).toEqual([]);
    expect(wholeHunt('2026-09-12', '2026-09-14')).toEqual(['2026-09-12', '2026-09-13', '2026-09-14']);
  });
});

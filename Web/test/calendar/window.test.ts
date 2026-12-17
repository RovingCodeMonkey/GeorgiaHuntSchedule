import { describe, expect, it } from 'vitest';
import {
  dayHeading,
  holdsDay,
  holdsMonth,
  monthOf,
  monthRange,
  monthTitle,
  rangeTitle,
  seasonMonths,
  step,
  stepMonth,
  weekOf,
} from '../../src/calendar/window';

describe('calendar window', () => {
  it('takes the Monday-to-Sunday week holding a day', () => {
    expect(weekOf('2026-09-10')).toMatchObject({ from: '2026-09-07', to: '2026-09-13' });
    expect(weekOf('2026-09-07').from).toBe('2026-09-07');
    // A Sunday ends its week, never starts one.
    expect(weekOf('2026-09-13')).toMatchObject({ from: '2026-09-07', to: '2026-09-13' });
    // Across a year end.
    expect(weekOf('2026-12-31')).toMatchObject({ from: '2026-12-28', to: '2027-01-03' });
    expect(weekOf('2026-09-10').days).toHaveLength(7);
  });

  it('steps by weeks', () => {
    expect(step('2026-09-10', 1)).toBe('2026-09-17');
    expect(step('2026-12-31', 1)).toBe('2027-01-07');
    expect(step('2026-09-10', -1)).toBe('2026-09-03');
  });

  it("knows whether today's week is shown", () => {
    expect(holdsDay('2026-09-13', '2026-09-07')).toBe(true);
    expect(holdsDay('2026-09-14', '2026-09-13')).toBe(false);
  });

  it('titles the week and its days', () => {
    expect(rangeTitle('2026-09-10')).toBe('Sep 7 – 13, 2026');
    expect(rangeTitle('2026-09-30')).toBe('Sep 28 – Oct 4, 2026');
    expect(rangeTitle('2026-12-30')).toBe('Dec 28, 2026 – Jan 3, 2027');
    expect(dayHeading('2026-09-13')).toEqual({ weekday: 'Sun', date: '13' });
  });

  it('stacks a month as Monday-first weeks, from the week of the 1st to the week of its last day', () => {
    const froms = (on: string): string[] => monthOf(on).weeks.map((w) => w.from);
    // September 2026 starts on a Tuesday and ends on a Wednesday: five weeks.
    expect(monthOf('2026-09-20').month).toBe('2026-09-01');
    expect(froms('2026-09-20')).toEqual(['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28']);
    expect(monthOf('2026-09-20').weeks.at(-1)?.to).toBe('2026-10-04');
    // February 2027 runs Monday to Sunday: four weeks.
    expect(froms('2027-02-10')).toEqual(['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22']);
    // August 2026 starts on a Saturday and ends on a Monday: six weeks.
    expect(froms('2026-08-01')).toHaveLength(6);
    expect(froms('2026-08-01')[0]).toBe('2026-07-27');
    expect(froms('2026-08-01').at(-1)).toBe('2026-08-31');
    // Across the year end.
    expect(froms('2027-01-01')).toEqual(['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  });

  it('steps by months, titles them and tells which days are in them', () => {
    expect(stepMonth('2026-12-15', 1)).toBe('2027-01-01');
    expect(stepMonth('2027-01-31', -1)).toBe('2026-12-01');
    expect(stepMonth('2026-10-31', 1)).toBe('2026-11-01');
    expect(monthTitle('2026-09-20')).toBe('September 2026');
    expect(holdsMonth('2026-09-20', '2026-09-01')).toBe(true);
    expect(holdsMonth('2026-09-20', '2026-08-31')).toBe(false);
    expect(holdsMonth('2026-12-20', '2027-12-20')).toBe(false);
  });

  it("spans a month's grid from the Monday of its first week to the Sunday of its last", () => {
    const sept = monthRange('2026-09-20');
    expect(sept).toMatchObject({ from: '2026-08-31', to: '2026-10-04' });
    expect(sept.days).toHaveLength(35);
    // A month over six weeks stays within the month grid's 42 days.
    expect(monthRange('2026-08-15').days).toHaveLength(42);
  });

  it("lists a hunt year's months on the rail, August to May", () => {
    const months = seasonMonths(2026);
    expect(months).toHaveLength(10);
    expect(months[0]).toBe('2026-08-01');
    expect(months.at(-1)).toBe('2027-05-01');
  });
});

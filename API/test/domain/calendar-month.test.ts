import { describe, expect, it } from 'vitest';
import { calendarDays, calendarMonths, rangeCounts, seasonMonths } from '../../src/domain/calendar-month.js';

describe('calendar month grid', () => {
  it('lists every day, counting hunts open, opening and closing on it', () => {
    const days = calendarDays(
      [
        { startDate: '2026-09-01', endDate: '2026-09-03', hunts: 2 },
        // No end date: a one-day hunt.
        { startDate: '2026-09-02', endDate: null, hunts: 1 },
      ],
      '2026-08-31',
      '2026-09-04',
    );
    expect(days).toEqual([
      { date: '2026-08-31', open: 0, opens: 0, closes: 0 },
      { date: '2026-09-01', open: 2, opens: 2, closes: 0 },
      { date: '2026-09-02', open: 3, opens: 1, closes: 1 },
      { date: '2026-09-03', open: 2, opens: 0, closes: 2 },
      { date: '2026-09-04', open: 0, opens: 0, closes: 0 },
    ]);
  });

  it('crosses month and year ends', () => {
    const days = calendarDays(
      [{ startDate: '2026-12-31', endDate: '2027-01-01', hunts: 1 }],
      '2026-12-30',
      '2027-01-02',
    );
    expect(days.map((d) => `${d.date}:${String(d.open)}`)).toEqual([
      '2026-12-30:0',
      '2026-12-31:1',
      '2027-01-01:1',
      '2027-01-02:0',
    ]);
  });
});

describe('calendar month rail', () => {
  it('names August to May of the hunt year', () => {
    expect(seasonMonths(2026)).toEqual([
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
    ]);
  });

  it('counts hunts open on some day of each month, and those opening in it', () => {
    const months = calendarMonths(
      [
        { startDate: '2026-09-12', endDate: '2026-10-16', hunts: 2 },
        { startDate: '2027-02-28', endDate: null, hunts: 1 },
        { startDate: '2027-01-15', endDate: '2027-03-01', hunts: 1 },
      ],
      ['2026-09', '2026-10', '2026-11', '2027-02', '2027-03'],
    );
    expect(months).toEqual([
      { month: '2026-09', open: 2, opens: 2 },
      { month: '2026-10', open: 2, opens: 0 },
      { month: '2026-11', open: 0, opens: 0 },
      // February's last day is the 28th in 2027.
      { month: '2027-02', open: 2, opens: 1 },
      { month: '2027-03', open: 1, opens: 0 },
    ]);
  });
});

describe('calendar range counts', () => {
  const groups = [
    { startDate: '2026-12-19', endDate: '2026-12-24', hunts: 2 },
    { startDate: '2026-12-26', endDate: null, hunts: 1 },
    { startDate: '2027-01-01', endDate: '2027-01-15', hunts: 5 },
  ];

  it('counts a hunt open on any day of each run, in the order asked', () => {
    expect(
      rangeCounts(groups, [
        { from: '2027-01-15', to: '2027-01-20' },
        { from: '2026-12-24', to: '2027-01-03' },
        { from: '2026-12-25', to: '2026-12-25' },
        { from: '2026-12-26', to: '2026-12-26' },
      ]),
    ).toEqual([
      { from: '2027-01-15', to: '2027-01-20', hunts: 5 },
      { from: '2026-12-24', to: '2027-01-03', hunts: 8 },
      { from: '2026-12-25', to: '2026-12-25', hunts: 0 },
      { from: '2026-12-26', to: '2026-12-26', hunts: 1 },
    ]);
  });

  it('gives 0 for every run without hunts', () => {
    expect(rangeCounts([], [{ from: '2026-12-24', to: '2026-12-24' }])).toEqual([
      { from: '2026-12-24', to: '2026-12-24', hunts: 0 },
    ]);
  });
});

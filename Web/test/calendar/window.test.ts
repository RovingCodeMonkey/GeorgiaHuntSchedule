import { describe, expect, it } from 'vitest';
import { holdsDay, inMonth, monthGridOf, rangeTitle, step, weekOf } from '../../src/calendar/window';

describe('calendar window', () => {
  it('takes the Sunday-to-Saturday week holding a day', () => {
    expect(weekOf('2026-09-10')).toMatchObject({ from: '2026-09-06', to: '2026-09-12' });
    expect(weekOf('2026-09-06').from).toBe('2026-09-06');
    expect(weekOf('2026-09-12').to).toBe('2026-09-12');
    // Across a year end.
    expect(weekOf('2026-12-31')).toMatchObject({ from: '2026-12-27', to: '2027-01-02' });
    expect(weekOf('2026-09-10').days).toHaveLength(7);
  });

  it('lays a month out as six whole weeks from the week of the 1st', () => {
    const grid = monthGridOf('2026-09-20');
    expect(grid.days).toHaveLength(42);
    expect(grid).toMatchObject({ from: '2026-08-30', to: '2026-10-10' });
    // A month starting on a Sunday starts on its 1st.
    expect(monthGridOf('2026-11-15').from).toBe('2026-11-01');
    expect(inMonth('2026-08-31', '2026-09-20')).toBe(false);
    expect(inMonth('2026-09-30', '2026-09-20')).toBe(true);
  });

  it('steps by weeks, and by months to their 1st', () => {
    expect(step('2026-09-10', 1, 'week')).toBe('2026-09-17');
    expect(step('2026-12-31', 1, 'week')).toBe('2027-01-07');
    expect(step('2026-01-31', 1, 'month')).toBe('2026-02-01');
    expect(step('2027-01-15', -1, 'month')).toBe('2026-12-01');
  });

  it("knows whether today's week or month is shown", () => {
    expect(holdsDay('2026-09-12', '2026-09-06', 'week')).toBe(true);
    expect(holdsDay('2026-09-13', '2026-09-12', 'week')).toBe(false);
    expect(holdsDay('2026-09-01', '2026-09-30', 'month')).toBe(true);
  });

  it('titles the range', () => {
    expect(rangeTitle('2026-09-10', 'month')).toBe('September 2026');
    expect(rangeTitle('2026-09-10', 'week')).toBe('Sep 6 – 12, 2026');
    expect(rangeTitle('2026-09-30', 'week')).toBe('Sep 27 – Oct 3, 2026');
    expect(rangeTitle('2026-12-30', 'week')).toBe('Dec 27, 2026 – Jan 2, 2027');
  });
});

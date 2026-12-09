import { describe, expect, it } from 'vitest';
import { dayHeading, holdsDay, rangeTitle, step, weekOf } from '../../src/calendar/window';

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
});

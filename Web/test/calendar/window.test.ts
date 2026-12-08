import { describe, expect, it } from 'vitest';
import { dayHeading, holdsDay, rangeTitle, step, weekOf } from '../../src/calendar/window';

describe('calendar window', () => {
  it('takes the Sunday-to-Saturday week holding a day', () => {
    expect(weekOf('2026-09-10')).toMatchObject({ from: '2026-09-06', to: '2026-09-12' });
    expect(weekOf('2026-09-06').from).toBe('2026-09-06');
    expect(weekOf('2026-09-12').to).toBe('2026-09-12');
    // Across a year end.
    expect(weekOf('2026-12-31')).toMatchObject({ from: '2026-12-27', to: '2027-01-02' });
    expect(weekOf('2026-09-10').days).toHaveLength(7);
  });

  it('steps by weeks', () => {
    expect(step('2026-09-10', 1)).toBe('2026-09-17');
    expect(step('2026-12-31', 1)).toBe('2027-01-07');
    expect(step('2026-09-10', -1)).toBe('2026-09-03');
  });

  it("knows whether today's week is shown", () => {
    expect(holdsDay('2026-09-12', '2026-09-06')).toBe(true);
    expect(holdsDay('2026-09-13', '2026-09-12')).toBe(false);
  });

  it('titles the week and its days', () => {
    expect(rangeTitle('2026-09-10')).toBe('Sep 6 – 12, 2026');
    expect(rangeTitle('2026-09-30')).toBe('Sep 27 – Oct 3, 2026');
    expect(rangeTitle('2026-12-30')).toBe('Dec 27, 2026 – Jan 2, 2027');
    expect(dayHeading('2026-09-12')).toEqual({ weekday: 'Sat', date: '12' });
  });
});

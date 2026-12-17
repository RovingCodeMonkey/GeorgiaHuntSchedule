import { describe, expect, it } from 'vitest';
import { goingDays, markSpan, overlaps, overlapText } from '../../src/calendar/conflicts';
import { huntMark } from '../msw/auth';

const r = (from: string, to: string) => ({ from, to });

describe('schedule conflicts', () => {
  it('covers a mark’s own days, else the whole hunt, and nothing without dates', () => {
    expect(markSpan(huntMark({ days: [r('2026-09-19', '2026-09-20')] }))).toEqual([r('2026-09-19', '2026-09-20')]);
    expect(markSpan(huntMark())).toEqual([r('2026-09-12', '2026-10-16')]);
    expect(markSpan(huntMark({ start_date: null, end_date: null }))).toBeNull();
  });

  it('books days only for Going marks other than the hunts being planned', () => {
    const marks = [
      huntMark({ hunt_id: 1, days: [r('2026-09-19', '2026-09-20'), r('2026-10-03', '2026-10-03')] }),
      huntMark({ hunt_id: 2, status: 'interested' }),
      huntMark({ hunt_id: 3, status: 'ignored' }),
      huntMark({ hunt_id: 4, days: [r('2026-09-20', '2026-09-21')] }),
    ];
    const booked = goingDays(marks, new Set([4]));
    expect([...booked.keys()].sort()).toEqual(['2026-09-19', '2026-09-20', '2026-10-03']);
    expect(
      goingDays(marks, new Set())
        .get('2026-09-20')
        ?.map((m) => m.hunt_id),
    ).toEqual([1, 4]);
  });

  it('names each Going hunt sharing planned days, soonest first, across several runs', () => {
    const marks = [
      huntMark({
        hunt_id: 1,
        location_name: 'Allatoona WMA',
        weapon_type: 'Firearms',
        days: [r('2026-11-07', '2026-11-07'), r('2026-11-14', '2026-11-15')],
      }),
      huntMark({
        hunt_id: 2,
        location_name: 'Cohutta WMA',
        animal: 'Bear',
        start_date: '2026-11-01',
        end_date: '2026-11-03',
      }),
      huntMark({ hunt_id: 3, status: 'interested', start_date: '2026-11-07', end_date: '2026-11-07' }),
    ];
    const planned = ['2026-11-02', '2026-11-07', '2026-11-14', '2026-11-15', '2026-11-20'];
    const found = overlaps(marks, new Set([9]), planned);
    expect(found.map((o) => [o.mark.hunt_id, o.days])).toEqual([
      [2, [r('2026-11-02', '2026-11-02')]],
      [1, [r('2026-11-07', '2026-11-07'), r('2026-11-14', '2026-11-15')]],
    ]);
    expect(overlapText(found)).toBe(
      'Overlaps Nov 2 with Cohutta WMA · Bear · Archery; Nov 7, 14–15 with Allatoona WMA · Deer · Firearms',
    );
    expect(overlapText([])).toBeNull();
    // The hunt being planned never conflicts with itself.
    expect(overlaps(marks, new Set([1, 2]), planned)).toEqual([]);
  });
});

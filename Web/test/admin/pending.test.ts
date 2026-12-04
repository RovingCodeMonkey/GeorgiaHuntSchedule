import { describe, expect, it } from 'vitest';
import { compareWithPending } from '../../src/admin/pending';
import { adminHunt, pendingValues } from '../msw/admin';

const landName = (id: number | null): string => (id === null ? 'None' : `Land ${String(id)}`);

describe('compareWithPending', () => {
  it('lists changed fields first, in the form’s order, then the rest', () => {
    const rows = compareWithPending(
      adminHunt({ bag_limit_notes: 'Staff note' }),
      pendingValues({ end_date: '2026-10-20', public_land_id: null }),
      landName,
    );
    expect(rows.slice(0, 3)).toEqual([
      { label: 'Public land', current: 'Land 3', incoming: 'None', changed: true },
      {
        label: 'Dates',
        current: expect.stringContaining('Oct 16') as string,
        incoming: expect.stringContaining('Oct 20') as string,
        changed: true,
      },
      { label: 'Bag limit notes', current: 'Staff note', incoming: '—', changed: true },
    ]);
    expect(rows.slice(3).every((r) => !r.changed)).toBe(true);
    expect(rows.map((r) => r.label)).toContain('Booklet text');
  });

  it('compares the full specification text', () => {
    const rows = compareWithPending(adminHunt(), pendingValues({ specifications: ['Quota', 'Quota: 25'] }), landName);
    expect(rows[0]).toMatchObject({
      label: 'Specifications',
      current: 'Quota; Quota: 30',
      incoming: 'Quota; Quota: 25',
    });
  });

  it('has nothing changed when the values agree', () => {
    expect(compareWithPending(adminHunt(), pendingValues(), landName).some((r) => r.changed)).toBe(false);
  });
});

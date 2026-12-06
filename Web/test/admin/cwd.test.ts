import { describe, expect, it } from 'vitest';
import { blankCwd, countyChoices, cwdChanges, withCounty, withoutCounty, withSince } from '../../src/admin/cwd';

describe('CWD county list form', () => {
  const start = withCounty(withCounty(blankCwd('2026-11-13'), 'Lowndes', null), 'Coffee', '2026-11-13');

  it('keeps counties in name order, once each', () => {
    expect(start.counties.map((c) => c.county)).toEqual(['Coffee', 'Lowndes']);
    expect(withCounty(start, ' lowndes county ', null)).toBe(start);
    expect(withCounty(start, '  ', null)).toBe(start);
    expect(withoutCounty(start, 'Coffee').counties.map((c) => c.county)).toEqual(['Lowndes']);
  });

  it('sets or clears the day DNR added a county', () => {
    expect(withSince(start, 'Lowndes', '2026-12-01').counties[1]).toEqual({ county: 'Lowndes', since: '2026-12-01' });
    expect(withSince(start, 'Coffee', '').counties[0]).toEqual({ county: 'Coffee', since: null });
  });

  it('offers the counties not yet listed, and says what changes', () => {
    expect(countyChoices(['Lowndes', 'Brooks', 'Atkinson', 'Brooks'], start)).toEqual(['Atkinson', 'Brooks']);
    const next = withoutCounty(withCounty(start, 'Brooks', null), 'Coffee');
    expect(cwdChanges(start, next)).toBe('+ Brooks · − Coffee');
    expect(cwdChanges(start, start)).toBe('No counties added or removed');
    expect(cwdChanges(null, start)).toBe('+ Coffee · + Lowndes');
  });
});

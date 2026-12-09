import { describe, expect, it } from 'vitest';
import { areaHuntsBody } from '../../src/area/seasons';
import {
  DEFAULT_SHOW_MARKS,
  harvestRowFilter,
  isDefaultShow,
  markedOnlySentence,
  marksById,
  markTarget,
  markVisible,
  showMarksLabel,
  toggleShowMark,
  visibilityChanged,
} from '../../src/marks/marks';
import { toApiBody } from '../../src/search/request';
import { huntMark } from '../msw/auth';

describe('marks helpers', () => {
  it('labels the "My marks" choice', () => {
    expect(isDefaultShow(['going', 'none', 'interested'])).toBe(true);
    expect(showMarksLabel(DEFAULT_SHOW_MARKS)).toBeNull();
    expect(showMarksLabel(['going'])).toBe('Only going');
    expect(showMarksLabel(['interested', 'going'])).toBe('Only interested & going');
    expect(showMarksLabel(['ignored'])).toBe('Only ignored');
    expect(showMarksLabel(['none', 'interested', 'going', 'ignored'])).toBe('Including ignored');
    expect(showMarksLabel(['none', 'going'])).toBe('Hiding interested');
    expect(showMarksLabel(['none', 'ignored'])).toBe('Hiding interested & going, including ignored');
  });

  it('says why a page may show fewer hunts', () => {
    expect(markedOnlySentence(['going'])).toBe('Only your going hunts are shown.');
    expect(markedOnlySentence(['interested', 'going'])).toBe('Only your interested & going hunts are shown.');
    expect(markedOnlySentence(['none', 'going'])).toBe('Hunts you marked interested are hidden.');
    expect(markedOnlySentence(DEFAULT_SHOW_MARKS)).toBeNull();
    expect(markedOnlySentence(['none', 'interested', 'going', 'ignored'])).toBeNull();
  });

  it('decides which marks show, and when a write moves a hunt in or out of view', () => {
    expect(markVisible(DEFAULT_SHOW_MARKS, null)).toBe(true);
    expect(markVisible(DEFAULT_SHOW_MARKS, 'ignored')).toBe(false);
    expect(markVisible(['going'], 'interested')).toBe(false);
    expect(visibilityChanged(DEFAULT_SHOW_MARKS, 'interested', 'going')).toBe(false);
    expect(visibilityChanged(DEFAULT_SHOW_MARKS, 'interested', 'ignored')).toBe(true);
    expect(visibilityChanged(['going'], null, 'going')).toBe(true);
    const byId = marksById([huntMark({ hunt_id: 4, status: 'interested' }), huntMark({ hunt_id: 9 })]);
    expect(byId.get(4)?.status).toBe('interested');
    expect(byId.get(9)?.status).toBe('going');
  });

  it('ticks and unticks a view, never leaving none', () => {
    expect(toggleShowMark(DEFAULT_SHOW_MARKS, 'ignored', true)).toEqual(['none', 'interested', 'going', 'ignored']);
    expect(toggleShowMark(['going', 'none'], 'none', false)).toEqual(['going']);
    expect(toggleShowMark(['going'], 'going', false)).toEqual(['going']);
  });

  it('names what a mark button is about', () => {
    expect(
      markTarget({
        location_name: 'Allatoona WMA',
        animal: 'Deer',
        weapon_type: 'Archery',
        start_date: '2026-09-12',
        end_date: '2026-10-16',
      }),
    ).toMatch(/^Allatoona WMA, Deer · Archery, Sep 12/);
    expect(
      markTarget({ location_name: 'X', animal: 'Bear', weapon_type: 'Archery', start_date: null, end_date: null }),
    ).toBe('X, Bear · Archery, dates not published');
  });

  it('keeps harvest rows at the places and animals of marked hunts the choice shows', () => {
    const marks = [
      huntMark({ public_land_id: 7, animal: 'Deer', status: 'going' }),
      huntMark({
        hunt_id: 2,
        public_land_id: null,
        location_name: 'Smith Tract',
        animal: 'Bear',
        status: 'interested',
      }),
    ];
    expect(harvestRowFilter(marks, DEFAULT_SHOW_MARKS)).toBeNull();
    expect(harvestRowFilter(marks, ['none', 'going'])).toBeNull();
    const going = harvestRowFilter(marks, ['going']);
    const both = harvestRowFilter(marks, ['interested', 'going']);
    const land = { publicLandId: 7, locationName: null, animal: 'Deer' as const };
    const landBear = { ...land, animal: 'Bear' as const };
    const tract = { publicLandId: null, locationName: 'smith tract', animal: 'Bear' as const };
    expect(going?.(land)).toBe(true);
    expect(going?.(landBear)).toBe(false);
    expect(going?.(tract)).toBe(false);
    expect(both?.(tract)).toBe(true);
  });
});

describe('marks in requests', () => {
  const ctx = { season: 2026, location: null, today: '2026-12-01', isLatestSeason: false };

  it('sends the choice in search bodies only when given (signed in)', () => {
    expect(toApiBody({}, ctx).marks).toBeUndefined();
    expect(toApiBody({}, { ...ctx, marks: ['going'] })).toMatchObject({ marks: ['going'], season: ['2026'] });
  });

  it('filters the area page’s seasons too', () => {
    expect(areaHuntsBody(3, 2026).marks).toBeUndefined();
    expect(areaHuntsBody(3, 2026, ['interested', 'going'])).toMatchObject({
      public_land: ['3'],
      marks: ['interested', 'going'],
    });
  });
});

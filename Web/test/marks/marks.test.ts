import { describe, expect, it } from 'vitest';
import { areaHuntsBody } from '../../src/area/seasons';
import {
  harvestRowFilter,
  huntFilterLabel,
  markedOnlySentence,
  markedParam,
  markPasses,
  marksById,
  markTarget,
} from '../../src/marks/marks';
import { toApiBody } from '../../src/search/request';
import { huntMark } from '../msw/auth';

describe('marks helpers', () => {
  it('labels the "Show hunts" choice and maps it to the search parameter', () => {
    expect(huntFilterLabel('all')).toBeNull();
    expect(huntFilterLabel('going')).toBe('Going hunts');
    expect(huntFilterLabel('interested')).toBe('Interested hunts');
    expect(huntFilterLabel('both')).toBe('Marked hunts');
    expect(markedOnlySentence('going')).toBe('Only your going hunts are shown.');
    expect(markedOnlySentence('all')).toBeNull();
    expect(markedParam('all')).toBeUndefined();
    expect(markedParam('both')).toBe('both');
  });

  it('decides which marks pass a choice', () => {
    expect(markPasses('interested', 'going')).toBe(false);
    expect(markPasses('interested', 'interested')).toBe(true);
    expect(markPasses('going', 'both')).toBe(true);
    expect(markPasses('going', 'all')).toBe(true);
    const byId = marksById([huntMark({ hunt_id: 4, status: 'interested' }), huntMark({ hunt_id: 9 })]);
    expect(byId.get(4)?.status).toBe('interested');
    expect(byId.get(9)?.status).toBe('going');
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

  it('keeps harvest rows at the places and animals of marked hunts passing the choice', () => {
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
    expect(harvestRowFilter(marks, 'all')).toBeNull();
    const going = harvestRowFilter(marks, 'going');
    const both = harvestRowFilter(marks, 'both');
    const land = { publicLandId: 7, locationName: null, animal: 'Deer' as const };
    const landBear = { ...land, animal: 'Bear' as const };
    const tract = { publicLandId: null, locationName: 'smith tract', animal: 'Bear' as const };
    expect(going?.(land)).toBe(true);
    expect(going?.(landBear)).toBe(false);
    expect(going?.(tract)).toBe(false);
    expect(both?.(tract)).toBe(true);
  });
});

describe('marked in requests', () => {
  const ctx = { season: 2026, location: null, today: '2026-12-01', isLatestSeason: false };

  it('sends the choice in search bodies only when set', () => {
    expect(toApiBody({}, ctx).marked).toBeUndefined();
    expect(toApiBody({}, { ...ctx, marked: 'going' })).toMatchObject({ marked: 'going', season: ['2026'] });
  });

  it('filters the area page’s seasons too', () => {
    expect(areaHuntsBody(3, 2026).marked).toBeUndefined();
    expect(areaHuntsBody(3, 2026, 'both')).toMatchObject({ public_land: ['3'], marked: 'both' });
  });
});

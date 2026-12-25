import { describe, expect, it } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { reconcileWithOptions, REMOVED_LAND_LABEL } from '../../src/search/season';
import { dateRangeLabel, seasonLabel } from '../../src/search/format';
import { animalGroupsOf } from '../msw/hunts';
import { IN_SEASON } from '../msw/season';

const options2024: FilterOptions = {
  seasons: [2023, 2024, 2025, 2026],
  locationTypes: ['WMA', 'VPA'],
  locationNames: ['Allatoona WMA', 'Camp Thunder VPA'],
  animals: ['Deer', 'Bear'],
  weaponTypes: ['Archery'],
  specifications: ['Quota'],
  dateRange: { min: '2024-08-15', max: '2025-06-30' },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: [],
  publicLands: [{ id: 7, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Deer', 'Bear']),
};

describe('reconcileWithOptions (switching hunt years)', () => {
  it('drops a map area (public land) the year has no hunts at', () => {
    const { search, removed } = reconcileWithOptions({ public_land: [7, 99] }, options2024);
    expect(search).toMatchObject({ public_land: [7] });
    expect(removed).toEqual([REMOVED_LAND_LABEL]);
    expect(reconcileWithOptions({ public_land: [7] }, options2024).search).toBeNull();
  });

  it('removes selected values the year does not have, case-insensitively', () => {
    const { search, removed } = reconcileWithOptions(
      { animal: ['deer', 'Dove'], location_name: ['Paulding Forest WMA'], weapon: ['Archery'], season: 2024 },
      options2024,
    );
    expect(removed).toEqual(['Paulding Forest WMA', 'Dove']);
    expect(search).toMatchObject({ animal: ['deer'], location_name: undefined, weapon: ['Archery'], season: 2024 });
  });

  it('drops groups without animals that year (named by label) and tags its hunts lack', () => {
    const { search, removed } = reconcileWithOptions(
      { animal_group: ['big-game', 'small-game'], specialty: ['Quota', 'Youth'], specification: ['Bonus'] },
      options2024,
    );
    expect(removed).toEqual(['Small game', 'Youth', 'Bonus']);
    expect(search).toMatchObject({ animal_group: ['big-game'], specialty: ['Quota'], specification: undefined });
  });

  it('drops "Only these" with the last kind the year lacks', () => {
    const { search } = reconcileWithOptions({ specialty: ['Youth'], specialty_only: true }, options2024);
    expect(search?.specialty).toBeUndefined();
    expect(search?.specialty_only).toBeUndefined();
    const kept = reconcileWithOptions({ specialty: ['Quota', 'Youth'], specialty_only: true }, options2024).search;
    expect(kept).toMatchObject({ specialty: ['Quota'], specialty_only: true });
  });

  it('reports no change when everything is available', () => {
    expect(reconcileWithOptions({ animal: ['Bear'] }, options2024)).toEqual({ search: null, removed: [] });
  });
});

describe('labels', () => {
  it('formats hunt years and date ranges', () => {
    expect(seasonLabel(2026)).toBe('2026–2027');
    expect(dateRangeLabel('2026-09-12', '2026-10-16')).toBe('Sep 12 – Oct 16, 2026');
    expect(dateRangeLabel('2026-12-19', '2027-01-31')).toBe('Dec 19, 2026 – Jan 31, 2027');
    expect(dateRangeLabel('2026-09-05', '2026-09-05')).toBe('Sep 5, 2026');
    expect(dateRangeLabel(null, null)).toBeNull();
  });
});

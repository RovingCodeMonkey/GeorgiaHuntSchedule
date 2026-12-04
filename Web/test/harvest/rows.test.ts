import { describe, expect, it } from 'vitest';
import {
  areaValues,
  change,
  compareTotals,
  filterRows,
  fromAreaValues,
  harvestOptions,
  placeName,
  sortRows,
  successOf,
  summarise,
} from '../../src/harvest/rows';
import { formatHarvestSort, harvestSchema, parseHarvestSort } from '../../src/harvest/schema';
import { harvestStat } from '../msw/harvest';

const park = (o: Parameters<typeof harvestStat>[0] = {}) =>
  harvestStat({ publicLandId: null, publicLandName: null, locationType: null, locationName: 'Big Tract', ...o });

describe('harvest schema', () => {
  it('drops invalid values instead of failing', () => {
    expect(
      harvestSchema.parse({
        season: 'x',
        animal: 'Turkey',
        sort: 'nope',
        page_size: 7,
        public_land: [-1],
        weapon: ['Archery'],
      }),
    ).toEqual({
      season: undefined,
      animal: undefined,
      sort: undefined,
      page_size: undefined,
      public_land: undefined,
      weapon: ['Archery'],
      compare: undefined,
      hunt_type: undefined,
      location_name: undefined,
      page: undefined,
    });
  });

  it('reads and writes sorts, leaving the default out of the URL', () => {
    expect(parseHarvestSort(undefined)).toEqual({ key: 'success', descending: true });
    expect(parseHarvestSort('hunters')).toEqual({ key: 'hunters', descending: false });
    expect(parseHarvestSort('-bogus')).toEqual({ key: 'success', descending: true }); // unknown: the default
    expect(formatHarvestSort({ key: 'success', descending: true })).toBeUndefined();
    expect(formatHarvestSort({ key: 'area', descending: false })).toBe('area');
    expect(formatHarvestSort({ key: 'total', descending: true })).toBe('-total');
  });
});

describe('harvest rows', () => {
  it('names the place by its public land, else its location name', () => {
    expect(placeName(harvestStat())).toBe('Allatoona WMA');
    expect(placeName(park())).toBe('Big Tract');
  });

  it('gives no success rate when nobody checked in', () => {
    expect(successOf(harvestStat())).toBe(0.2);
    expect(successOf(harvestStat({ hunterNumber: 0, harvestedTotal: 0 }))).toBeNull();
  });

  it('filters by animal (Deer by default), weapon, area and every hunt type', () => {
    const rows = [
      harvestStat({ id: 1 }),
      harvestStat({ id: 2, animal: 'Bear', harvestedMale: null, harvestedFemale: null }),
      harvestStat({ id: 3, weaponType: 'Firearms', tags: ['Youth', 'Bonus'] }),
      harvestStat({ id: 4, publicLandId: 2, publicLandName: 'Other WMA', tags: ['Youth'] }),
      park({ id: 5 }),
    ];
    const ids = (state: Parameters<typeof filterRows>[1]) => filterRows(rows, state).map((r) => r.id);
    expect(ids({})).toEqual([1, 3, 4, 5]);
    expect(ids({ animal: 'Bear' })).toEqual([2]);
    expect(ids({ weapon: ['Firearms'] })).toEqual([3]);
    expect(ids({ public_land: [2], location_name: ['Big Tract'] })).toEqual([4, 5]);
    expect(ids({ hunt_type: ['Youth'] })).toEqual([3, 4]);
    expect(ids({ hunt_type: ['Youth', 'Bonus'] })).toEqual([3]);
  });

  it('sorts with nobody-hunted rows last on success and undated rows last on dates, either way', () => {
    const rows = [
      harvestStat({ id: 1, hunterNumber: 10, harvestedTotal: 1, startDate: '2025-10-01' }),
      harvestStat({ id: 2, hunterNumber: 0, harvestedTotal: 0, startDate: '2025-09-01' }),
      harvestStat({ id: 3, hunterNumber: 10, harvestedTotal: 5, startDate: null, endDate: null }),
      park({ id: 4, hunterNumber: 100, harvestedTotal: 20, startDate: '2025-11-01' }),
    ];
    const ids = (token: string) => sortRows(rows, parseHarvestSort(token)).map((r) => r.id);
    expect(ids('-success')).toEqual([3, 4, 1, 2]);
    expect(ids('success')).toEqual([1, 4, 3, 2]);
    expect(ids('-hunters')).toEqual([4, 1, 3, 2]);
    expect(ids('dates')).toEqual([2, 1, 4, 3]);
    expect(ids('-dates')).toEqual([4, 1, 2, 3]);
    expect(ids('area')).toEqual([2, 1, 3, 4]);
  });

  it('pools success over the rows, with bucks and does only for deer', () => {
    expect(
      summarise([
        harvestStat(),
        harvestStat({ hunterNumber: 30, harvestedMale: 1, harvestedFemale: 1, harvestedTotal: 2 }),
      ]),
    ).toEqual({
      rows: 2,
      hunters: 80,
      harvest: 12,
      bucks: 5,
      does: 7,
      success: 0.15,
    });
    const bears = summarise([
      harvestStat({ animal: 'Bear', harvestedMale: null, harvestedFemale: null, harvestedTotal: 3 }),
    ]);
    expect(bears).toMatchObject({ bucks: null, does: null, harvest: 3 });
    expect(summarise([]).success).toBeNull();
  });

  it('compares only the areas both seasons report', () => {
    const now = [
      harvestStat({ hunterNumber: 100, harvestedTotal: 30 }),
      park({ hunterNumber: 50, harvestedTotal: 50 }),
    ];
    const before = [
      harvestStat({ seasonStartYear: 2024, hunterNumber: 100, harvestedTotal: 20 }),
      harvestStat({ seasonStartYear: 2024, publicLandId: 9, publicLandName: 'Gone WMA', hunterNumber: 500 }),
    ];
    const result = compareTotals(now, before);
    expect(result.areas).toBe(1);
    expect(result.current.hunters).toBe(100);
    expect(result.previous.harvest).toBe(20);
    expect(change(result.current.harvest, result.previous.harvest)).toBe(0.5);
    expect(change(5, 0)).toBeNull();
    expect(change(null, 3)).toBeNull();
  });

  it('builds filter choices for the chosen animal', () => {
    const rows = [
      harvestStat({ weaponType: 'Firearms', tags: ['Youth'] }),
      harvestStat(),
      park(),
      harvestStat({ animal: 'Bear', weaponType: 'Primitive Weapons', tags: ['Bonus'] }),
    ];
    expect(harvestOptions(rows, {})).toEqual({
      weapons: ['Archery', 'Firearms'],
      huntTypes: ['Youth'],
      areas: [
        { value: 'land:1', label: 'Allatoona WMA' },
        { value: 'name:Big Tract', label: 'Big Tract' },
      ],
    });
    expect(harvestOptions(rows, { animal: 'Bear' }).weapons).toEqual(['Primitive Weapons']);
  });

  it('maps the Area filter to and from the URL', () => {
    expect(areaValues({ public_land: [3], location_name: ['Big Tract'] })).toEqual(['land:3', 'name:Big Tract']);
    expect(fromAreaValues(['land:3', 'name:A, B'])).toEqual({ public_land: [3], location_name: ['A, B'] });
    expect(fromAreaValues([])).toEqual({ public_land: undefined, location_name: undefined });
  });
});

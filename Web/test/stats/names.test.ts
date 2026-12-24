import { describe, expect, it } from 'vitest';
import { huntYearName, quickFilterNames, sortName, whenName } from '../../src/stats/names';
import { pickedNames } from '../../src/stats/picked';
import { animalGroupsOf } from '../msw/hunts';

const lists = {
  animals: ['Deer', 'Bear', 'Squirrel', 'Rabbit'],
  animalGroups: animalGroupsOf(['Deer', 'Bear', 'Squirrel', 'Rabbit']),
  weaponTypes: ['Archery', 'Firearms'],
};

describe('pickedNames', () => {
  it('names each kind of pick, and only what is new', () => {
    expect(pickedNames({ animal: ['Bear'] }, { animal: ['Bear', 'Deer'] }, lists)).toEqual(['Animal: Deer']);
    expect(pickedNames({}, { animal_group: ['small-game'] }, lists)).toEqual(['Animal: Small game']);
    expect(pickedNames({}, { weapon: ['Archery'] }, lists)).toEqual(['Weapon: Archery']);
    expect(pickedNames({}, { rut: ['peak'] }, lists)).toEqual([expect.stringMatching(/^Rut: /)]);
    expect(pickedNames({}, { specification: ['Bonus'], land_change: ['new'] }, lists)).toEqual([
      'Hunt specifics: Bonus',
      'Hunt specifics: New area',
    ]);
    expect(pickedNames({}, { specialty: ['Specialty'] }, lists)).toEqual(['Specialty: Other specialty']);
    expect(pickedNames({ specialty: ['Quota'] }, { specialty_only: true }, lists)).toEqual(['Specialty: Only these']);
  });

  it('counts nothing for a pick taken away', () => {
    const before = { animal: ['Deer'], weapon: ['Archery'], radius_miles: 50 };
    expect(pickedNames(before, { animal: undefined, weapon: [], radius_miles: undefined }, lists)).toEqual([]);
    // One animal out of a whole group: the others stay, picked one by one.
    expect(
      pickedNames({ animal_group: ['small-game'] }, { animal: ['Rabbit'], animal_group: undefined }, lists),
    ).toEqual([]);
  });

  it('says that a place, county or distance was used, never which', () => {
    expect(
      pickedNames(
        {},
        { location_name: ['Allatoona WMA'], public_land: [7], county: ['Bartow'], radius_miles: 25 },
        lists,
      ),
    ).toEqual(['Location: Place', 'Location: County', 'Location: Distance']);
  });

  it('has no name for a value outside the lists', () => {
    expect(pickedNames({}, { animal: ['Sam Smith'], animal_group: ['x'], weapon: ['x'] }, lists)).toEqual([]);
    expect(pickedNames({}, { animal: ['Deer'] }, undefined)).toEqual([]);
  });
});

it('names dates, sorts, years and quick filters', () => {
  expect(whenName('dates')).toBe('Dates: Pick dates');
  expect(sortName([{ key: 'distance', descending: false }])).toBe('Sort: Distance, ascending');
  expect(sortName([{ key: 'recommended', descending: true }])).toBe('Sort: Recommended');
  expect(sortName([])).toBeNull();
  expect(huntYearName(false)).toBe('Hunt year: Older');
  expect(quickFilterNames({ label: 'Feral hog', animal: 'Feral Hog' })).toEqual([
    'Quick filter: Feral hog',
    'Animal: Feral Hog',
  ]);
});

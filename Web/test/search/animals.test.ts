import { describe, expect, it } from 'vitest';
import type { AnimalGroup } from '../../src/api/client';
import {
  animalPicked,
  coversAnimal,
  crowdingGroup,
  groupLabel,
  groupPartly,
  pickAnimal,
  pickerSections,
  pickGroup,
  selectedAnimals,
  unpickAnimal,
  unpickGroup,
} from '../../src/search/animals';

const BIG: AnimalGroup = { key: 'big-game', label: 'Big game', animals: ['Deer', 'Bear', 'Turkey'] };
const SMALL: AnimalGroup = { key: 'small-game', label: 'Small game', animals: ['Squirrel', 'Rabbit', 'Fox'] };
const TRAP: AnimalGroup = { key: 'trapping', label: 'Trapping', animals: ['Beaver', 'Fox'] };
const EMPTY: AnimalGroup = { key: 'migratory-birds', label: 'Migratory birds', animals: [] };
const GROUPS = [BIG, SMALL, TRAP, EMPTY];

describe('crowdingGroup', () => {
  it('names the group whose seasons fill half the page or more when no animal is picked', () => {
    expect(crowdingGroup({}, GROUPS, ['Squirrel', 'Rabbit', 'Fox', 'Deer', 'Bear', 'Beaver'])).toBe('Small game');
    expect(crowdingGroup({}, GROUPS, ['Squirrel', 'Rabbit', 'Deer', 'Bear', 'Turkey', 'Deer'])).toBeNull();
  });

  it('says nothing once an animal or group is picked, on a short page, or before the groups load', () => {
    const crowded = ['Squirrel', 'Rabbit', 'Fox', 'Squirrel', 'Rabbit', 'Deer'];
    expect(crowdingGroup({ animal: ['Squirrel'] }, GROUPS, crowded)).toBeNull();
    expect(crowdingGroup({ animal_group: ['small-game'] }, GROUPS, crowded)).toBeNull();
    expect(crowdingGroup({}, GROUPS, crowded.slice(0, 5))).toBeNull();
    expect(crowdingGroup({}, undefined, crowded)).toBeNull();
  });
});

describe('selectedAnimals', () => {
  it('adds the picked groups’ animals to the single ones, once each', () => {
    expect(selectedAnimals({ animal: ['Hog', 'fox'], animal_group: ['small-game', 'trapping'] }, GROUPS)).toEqual([
      'Hog',
      'fox',
      'Squirrel',
      'Rabbit',
      'Beaver',
    ]);
    expect(selectedAnimals({}, GROUPS)).toEqual([]);
  });

  it('is null while a picked group isn’t known', () => {
    expect(selectedAnimals({ animal_group: ['big-game'] }, undefined)).toBeNull();
    expect(selectedAnimals({ animal: ['Deer'] }, undefined)).toEqual(['Deer']);
    expect(coversAnimal({ animal_group: ['big-game'] }, undefined, 'Deer')).toBeNull();
    expect(coversAnimal({ animal_group: ['big-game'] }, GROUPS, 'deer')).toBe(true);
    expect(coversAnimal({ animal_group: ['small-game'] }, GROUPS, 'Deer')).toBe(false);
  });
});

describe('picker selection', () => {
  it('picks a whole group, taking its animals out of the single ones', () => {
    expect(pickGroup({ animal: ['Squirrel', 'Hog'] }, SMALL)).toEqual({
      animal: ['Hog'],
      animal_group: ['small-game'],
    });
    const picked = { animal_group: ['small-game'] };
    expect(pickGroup(picked, SMALL)).toBe(picked);
  });

  it('unpicks a group with its animals', () => {
    expect(unpickGroup({ animal: ['Rabbit', 'Hog'], animal_group: ['small-game', 'big-game'] }, SMALL)).toEqual({
      animal: ['Hog'],
      animal_group: ['big-game'],
    });
    expect(unpickGroup({ animal_group: ['small-game'] }, SMALL)).toEqual({
      animal: undefined,
      animal_group: undefined,
    });
  });

  it('picks one animal without making it a group', () => {
    expect(pickAnimal({ animal: ['Squirrel', 'Rabbit'] }, 'Fox')).toEqual({
      animal: ['Squirrel', 'Rabbit', 'Fox'],
      animal_group: undefined,
    });
  });

  it('unpicking an animal of a picked group spreads the group’s other animals', () => {
    expect(unpickAnimal({ animal_group: ['small-game'] }, GROUPS, 'Rabbit')).toEqual({
      animal: ['Squirrel', 'Fox'],
      animal_group: undefined,
    });
    // Fox is in two picked groups: both break up.
    expect(unpickAnimal({ animal_group: ['small-game', 'trapping', 'big-game'] }, GROUPS, 'Fox')).toEqual({
      animal: ['Squirrel', 'Rabbit', 'Beaver'],
      animal_group: ['big-game'],
    });
    expect(unpickAnimal({ animal: ['Hog', 'Deer'] }, GROUPS, 'Hog')).toEqual({
      animal: ['Deer'],
      animal_group: undefined,
    });
  });

  it('shows a group checked, partly picked or not', () => {
    expect(animalPicked({ animal_group: ['trapping'] }, GROUPS, 'Fox')).toBe(true);
    expect(groupPartly({ animal_group: ['trapping'] }, GROUPS, SMALL)).toBe(true);
    expect(groupPartly({ animal_group: ['trapping'] }, GROUPS, TRAP)).toBe(false);
    expect(groupPartly({ animal: ['Deer'] }, GROUPS, BIG)).toBe(true);
    expect(groupPartly({}, GROUPS, BIG)).toBe(false);
  });
});

describe('pickerSections', () => {
  it('lists groups with animals, then the animals in none', () => {
    const sections = pickerSections(['Deer', 'Hog', 'Squirrel', 'Alligator'], GROUPS);
    expect(sections.map((s) => [s.group?.key ?? null, s.animals])).toEqual([
      ['big-game', ['Deer', 'Bear', 'Turkey']],
      ['small-game', ['Squirrel', 'Rabbit', 'Fox']],
      ['trapping', ['Beaver', 'Fox']],
      [null, ['Hog', 'Alligator']],
    ]);
  });

  it('filters by animal, a group’s name keeping all its rows', () => {
    expect(pickerSections(['Hog'], GROUPS, 'fo').map((s) => [s.group?.key ?? null, s.animals])).toEqual([
      ['small-game', ['Fox']],
      ['trapping', ['Fox']],
    ]);
    expect(pickerSections(['Hog'], GROUPS, 'small').map((s) => s.animals)).toEqual([['Squirrel', 'Rabbit', 'Fox']]);
  });

  it('labels a group key', () => {
    expect(groupLabel('SMALL-GAME', GROUPS)).toBe('Small game');
    expect(groupLabel('small-game', undefined)).toBe('small-game');
  });
});

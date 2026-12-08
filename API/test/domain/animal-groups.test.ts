import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { animalGroupOptions, groupOfAnimal, resolveGroups, withAnimalGroups } from '../../src/domain/animal-groups.js';
import { ValidationError } from '../../src/domain/errors.js';

const GROUPS = georgiaProfile.animalGroups;

describe('animal groups', () => {
  it('has unique keys and never lists "Not Specified"', () => {
    expect(new Set(GROUPS.map((g) => g.key)).size).toBe(GROUPS.length);
    expect(GROUPS.flatMap((g) => g.animals)).not.toContain('Not Specified');
    expect(GROUPS.find((g) => g.key === 'small-game')?.animals).toEqual(georgiaProfile.listings.smallGameAnimals);
  });

  it('resolves keys case-insensitively in profile order, and refuses unknown ones', () => {
    expect(resolveGroups(['Trapping', 'big-game'], GROUPS).map((g) => g.key)).toEqual(['big-game', 'trapping']);
    expect(() => resolveGroups(['fish'], GROUPS)).toThrow(ValidationError);
  });

  it('puts an animal in the first picked group that has it', () => {
    const picked = resolveGroups(['trapping', 'small-game'], GROUPS);
    expect(groupOfAnimal('fox', picked)?.key).toBe('small-game');
    expect(groupOfAnimal('Mink', picked)?.key).toBe('trapping');
    expect(groupOfAnimal('Deer', picked)).toBeNull();
  });

  it('cuts each group to the animals present, in its own order and their spelling', () => {
    const options = animalGroupOptions(['bear', 'Deer', 'Dove'], GROUPS);
    expect(options.map((g) => [g.key, g.animals])).toEqual([
      ['big-game', ['Deer', 'bear']],
      ['small-game', []],
      ['trapping', []],
      ['migratory-birds', ['Dove']],
    ]);
  });

  it('expands groups into the Animal filter and keeps deer-only specifics only with Deer', () => {
    const filter = withAnimalGroups(
      { animals: ['Dove'], specifications: ['Bonus', 'Dog Hunting'] },
      ['big-game'],
      GROUPS,
    );
    expect(filter.animals).toEqual(['Dove', 'Deer', 'Bear', 'Turkey']);
    expect(filter.specifications).toEqual(['Bonus', 'Dog Hunting']);
    expect(filter.clusterGroups?.map((g) => g.key)).toEqual(['big-game']);

    const noDeer = withAnimalGroups({ animals: ['Bear'], specifications: ['Buck Only', 'Dog Hunting'] }, [], GROUPS);
    expect(noDeer.specifications).toEqual(['Dog Hunting']);
    expect(noDeer.clusterGroups).toBeUndefined();
    expect(withAnimalGroups({ specifications: ['Bonus'] }, [], GROUPS).specifications).toEqual([]);
  });
});

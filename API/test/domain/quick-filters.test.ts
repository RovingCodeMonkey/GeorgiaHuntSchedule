import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { animalIcon } from '../../src/domain/calendar.js';
import {
  quickFilterAnimals,
  quickFilterIconName,
  quickFilterSelection,
  type QuickFilter,
} from '../../src/domain/quick-filters.js';

const groups = [
  { key: 'small-game', label: 'Small game', animals: ['Squirrel', 'Rabbit'] },
  { key: 'migratory-birds', label: 'Migratory birds', animals: ['Dove'] },
];
const deer: QuickFilter = { key: 'deer', label: 'Deer', animal: 'Deer' };
const small: QuickFilter = { key: 'small-game', label: 'Small game', group: 'small-game' };

describe('quick filters', () => {
  it('searches one animal, or every animal of its group', () => {
    expect(quickFilterAnimals(deer, groups)).toEqual(['Deer']);
    expect(quickFilterAnimals(small, groups)).toEqual(['Squirrel', 'Rabbit']);
    expect(quickFilterAnimals({ key: 'x', label: 'X', group: 'nope' }, groups)).toBeNull();
  });

  it('sets animal or animal_group, never both', () => {
    expect(quickFilterSelection(deer)).toEqual({ animals: ['Deer'], animalGroups: [] });
    expect(quickFilterSelection(small)).toEqual({ animals: [], animalGroups: ['small-game'] });
  });

  it("Georgia's entries: unique keys, every group defined, every one with its own icon", () => {
    const entries = georgiaProfile.quickFilters;
    expect(entries.map((e) => e.key)).toEqual(['deer', 'bear', 'feral-hog', 'turkey', 'migratory-birds', 'small-game']);
    for (const entry of entries) {
      expect(quickFilterAnimals(entry, georgiaProfile.animalGroups)).not.toBeNull();
      const name = quickFilterIconName(entry, georgiaProfile.animalGroups);
      expect(georgiaProfile.animalIcons[name], name).toBeDefined();
    }
    expect(
      entries.map((e) => animalIcon(quickFilterIconName(e, georgiaProfile.animalGroups), georgiaProfile.animalIcons)),
    ).toEqual(['deer', 'bear', 'hog', 'turkey', 'duck', 'squirrel']);
  });
});

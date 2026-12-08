/**
 * Quick filters: one-tap searches in the Web's header ("Deer", "Migratory birds"…), each for one
 * animal or one animal group of the profile, open soon, on public land. The profile lists them
 * (`BookletProfile.quickFilters`); the API counts what each would find so the Web shows only the
 * ones that find something. Pure.
 */
import type { AnimalGroup } from './animal-groups.js';

/** One button: an animal (the booklet's name) or an animal group (a key of `animalGroups`). */
export type QuickFilter =
  | { readonly key: string; readonly label: string; readonly animal: string }
  | { readonly key: string; readonly label: string; readonly group: string };

/** The animals a quick filter searches; null for a group the profile doesn't define. */
export function quickFilterAnimals(entry: QuickFilter, groups: readonly AnimalGroup[]): readonly string[] | null {
  if ('animal' in entry) return [entry.animal];
  return groups.find((g) => g.key === entry.group)?.animals ?? null;
}

/** What the search's animal filters are for a quick filter: `animal` or `animal_group`, never both. */
export function quickFilterSelection(entry: QuickFilter): {
  readonly animals: readonly string[];
  readonly animalGroups: readonly string[];
} {
  return 'animal' in entry
    ? { animals: [entry.animal], animalGroups: [] }
    : { animals: [], animalGroups: [entry.group] };
}

/** The label the entry's icon is looked up by (`profile.animalIcons`): its animal, or its group's label. */
export function quickFilterIconName(entry: QuickFilter, groups: readonly AnimalGroup[]): string {
  if ('animal' in entry) return entry.animal;
  return groups.find((g) => g.key === entry.group)?.label ?? entry.label;
}

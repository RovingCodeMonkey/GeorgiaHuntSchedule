/**
 * Animal groups (Big Game, Small Game, Trapping, Migratory Birds): the public search's Animal filter
 * picks a whole group with `animal_group`, which matches every animal in it and clusters the results
 * per place, group, dates and weapon. The groups are the profile's (`BookletProfile.animalGroups`);
 * these helpers are pure.
 */
import { ValidationError } from './errors.js';
import { DEER_ONLY_SPECIFIC_TAGS } from './vocabulary.js';

export interface AnimalGroup {
  /** URL key, e.g. "small-game". */
  readonly key: string;
  readonly label: string;
  /** Animal names as the booklet spells them. An animal may be in more than one group. */
  readonly animals: readonly string[];
}

/** The groups named by these keys (case-insensitive), in profile order; unknown keys are a 400. */
export function resolveGroups(keys: readonly string[], groups: readonly AnimalGroup[]): AnimalGroup[] {
  const wanted = new Set(keys.map((k) => k.trim().toLowerCase()));
  const unknown = [...wanted].filter((k) => !groups.some((g) => g.key === k));
  if (unknown.length > 0) {
    throw new ValidationError(
      `Unknown animal_group "${unknown.join('", "')}"; expected one of: ${groups.map((g) => g.key).join(', ')}`,
    );
  }
  return groups.filter((g) => wanted.has(g.key));
}

/** The first of these groups that holds the animal (case-insensitive), or null. */
export function groupOfAnimal(animal: string, groups: readonly AnimalGroup[]): AnimalGroup | null {
  const lower = animal.toLowerCase();
  return groups.find((g) => g.animals.some((a) => a.toLowerCase() === lower)) ?? null;
}

/**
 * Each group with only the animals present (case-insensitive, the present spelling), in the
 * group's order; a group may end up empty.
 */
export function animalGroupOptions(present: readonly string[], groups: readonly AnimalGroup[]): AnimalGroup[] {
  const byLower = new Map(present.map((a) => [a.toLowerCase(), a]));
  return groups.map((g) => ({
    key: g.key,
    label: g.label,
    animals: g.animals.flatMap((a) => {
      const found = byLower.get(a.toLowerCase());
      return found === undefined ? [] : [found];
    }),
  }));
}

/** The animal filter of a search before and after its groups are expanded. */
interface AnimalFilters {
  readonly animals?: readonly string[];
  readonly specifications?: readonly string[];
}

/**
 * A public search's filter with its groups applied: the groups' animals join `animals` (any of),
 * `clusterGroups` holds the groups for clustering, and deer-only hunt specifics are dropped unless
 * Deer is among the animals searched (an empty Animal filter counts as without Deer, as in the Web,
 * which shows those choices only with Deer).
 */
export function withAnimalGroups<F extends AnimalFilters>(
  filter: F,
  keys: readonly string[],
  groups: readonly AnimalGroup[],
): F & { readonly clusterGroups?: readonly AnimalGroup[] } {
  const picked = resolveGroups(keys, groups);
  const animals = [...new Set([...(filter.animals ?? []), ...picked.flatMap((g) => g.animals)])];
  const deerOnly = new Set<string>(DEER_ONLY_SPECIFIC_TAGS.map((t) => t.toLowerCase()));
  const withDeer = animals.some((a) => a.toLowerCase() === 'deer');
  const specifications = withDeer
    ? filter.specifications
    : filter.specifications?.filter((s) => !deerOnly.has(s.toLowerCase()));
  return {
    ...filter,
    animals,
    ...(specifications === undefined ? {} : { specifications }),
    ...(picked.length > 0 ? { clusterGroups: picked } : {}),
  };
}

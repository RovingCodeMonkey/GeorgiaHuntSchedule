/**
 * The Animal filter with groups (Big game, Small game, Trapping, Migratory birds). A whole group is
 * `animal_group` in the URL (the API matches its animals and clusters the results); single animals
 * are `animal`. The groups come from the API's filter options, never from here. Pure.
 */
import type { AnimalGroup } from '../api/client';
import type { SearchState } from './schema';

export type AnimalSelection = Pick<SearchState, 'animal' | 'animal_group'>;

const lower = (s: string): string => s.toLowerCase();
const has = (list: readonly string[] | undefined, value: string): boolean =>
  (list ?? []).some((v) => lower(v) === lower(value));
const without = (list: readonly string[], values: readonly string[]): string[] => list.filter((v) => !has(values, v));
const orUndefined = (list: readonly string[]): string[] | undefined => (list.length > 0 ? [...list] : undefined);

/**
 * The animals a search covers: its single animals plus its groups' animals. Null when it picks a
 * group but the groups aren't known yet (filter options still loading).
 */
export function selectedAnimals(search: AnimalSelection, groups: readonly AnimalGroup[] | undefined): string[] | null {
  const picked = search.animal_group ?? [];
  if (picked.length > 0 && groups === undefined) return null;
  const fromGroups = (groups ?? []).filter((g) => has(picked, g.key)).flatMap((g) => g.animals);
  const all = [...(search.animal ?? []), ...fromGroups];
  return all.filter((a, i) => all.findIndex((b) => lower(b) === lower(a)) === i);
}

/**
 * Whether the search covers this animal: true or false, or null when a picked group isn't known yet
 * (callers then keep what depends on it rather than drop it).
 */
export function coversAnimal(
  search: AnimalSelection,
  groups: readonly AnimalGroup[] | undefined,
  animal: string,
): boolean | null {
  const animals = selectedAnimals(search, groups);
  return animals === null ? null : has(animals, animal);
}

/** Whether a group is picked whole. */
export function groupPicked(search: AnimalSelection, group: AnimalGroup): boolean {
  return has(search.animal_group, group.key);
}

/** Whether an animal is picked, alone or through a picked group. */
export function animalPicked(search: AnimalSelection, groups: readonly AnimalGroup[], animal: string): boolean {
  return has(search.animal, animal) || groups.some((g) => groupPicked(search, g) && has(g.animals, animal));
}

/** Some but not all of a group's animals are picked (its row shows a dash). */
export function groupPartly(search: AnimalSelection, groups: readonly AnimalGroup[], group: AnimalGroup): boolean {
  if (groupPicked(search, group)) return false;
  return group.animals.some((a) => animalPicked(search, groups, a));
}

/** Pick a whole group: it joins `animal_group`, and its animals leave `animal` (the group covers them). */
export function pickGroup(search: AnimalSelection, group: AnimalGroup): AnimalSelection {
  if (groupPicked(search, group)) return search;
  return {
    animal: orUndefined(without(search.animal ?? [], group.animals)),
    animal_group: [...(search.animal_group ?? []), group.key],
  };
}

/** Unpick a group: it and its animals go (also those picked one by one). */
export function unpickGroup(search: AnimalSelection, group: AnimalGroup): AnimalSelection {
  return {
    animal: orUndefined(without(search.animal ?? [], group.animals)),
    animal_group: orUndefined((search.animal_group ?? []).filter((k) => lower(k) !== lower(group.key))),
  };
}

/**
 * Pick one animal: it joins `animal`. Picking every animal of a group one by one does not make it
 * the group: clustering stays an explicit choice.
 */
export function pickAnimal(search: AnimalSelection, animal: string): AnimalSelection {
  if (has(search.animal, animal)) return search;
  return { animal: [...(search.animal ?? []), animal], animal_group: search.animal_group };
}

/**
 * Unpick one animal. A picked group holding it is replaced by its other animals one by one (it is
 * no longer the whole group, so no longer clustered).
 */
export function unpickAnimal(search: AnimalSelection, groups: readonly AnimalGroup[], animal: string): AnimalSelection {
  const breaking = groups.filter((g) => groupPicked(search, g) && has(g.animals, animal));
  const kept = without(search.animal ?? [], [animal]);
  const spread = breaking.flatMap((g) => g.animals).filter((a) => lower(a) !== lower(animal));
  const animals = [...kept, ...spread].filter((a, i, all) => all.findIndex((b) => lower(b) === lower(a)) === i);
  return {
    animal: orUndefined(animals),
    animal_group: orUndefined((search.animal_group ?? []).filter((k) => !breaking.some((g) => g.key === k))),
  };
}

/** The picker's rows: each group with its animals, then the animals in no group. */
export interface PickerSection {
  /** Null for the animals in no group. */
  readonly group: AnimalGroup | null;
  readonly animals: readonly string[];
}

/**
 * Groups in the API's order (empty ones left out), then every other animal, filtered by a typed
 * query (case-insensitive, on the animal's or the group's name; a group's name keeps all its rows).
 */
export function pickerSections(
  animals: readonly string[],
  groups: readonly AnimalGroup[],
  query = '',
): PickerSection[] {
  const q = query.trim().toLowerCase();
  const matches = (name: string): boolean => q === '' || name.toLowerCase().includes(q);
  const sections: PickerSection[] = [];
  for (const group of groups) {
    if (group.animals.length === 0) continue;
    const shown = matches(group.label) ? group.animals : group.animals.filter(matches);
    if (shown.length > 0) sections.push({ group, animals: shown });
  }
  const loose = animals.filter((a) => !groups.some((g) => has(g.animals, a)) && matches(a));
  if (loose.length > 0) sections.push({ group: null, animals: loose });
  return sections;
}

/** A results page needs this many hunts before `crowdingGroup` speaks. */
const CROWDED_PAGE = 6;

/**
 * With no animal picked, the group (other than the first, big game) whose long seasons fill at least
 * half of the page's hunts ("Small game"), so the page can point to the animal filters and the
 * Calendar; null otherwise. The sort is never changed for it.
 */
export function crowdingGroup(
  search: AnimalSelection,
  groups: readonly AnimalGroup[] | undefined,
  animals: readonly string[],
): string | null {
  const [primary, ...others] = groups ?? [];
  if (!primary || animals.length < CROWDED_PAGE) return null;
  if ((search.animal?.length ?? 0) > 0 || (search.animal_group?.length ?? 0) > 0) return null;
  let best: { label: string; count: number } | null = null;
  for (const group of others) {
    const count = animals.filter((a) => has(group.animals, a) && !has(primary.animals, a)).length;
    if (!best || count > best.count) best = { label: group.label, count };
  }
  return best && best.count * 2 >= animals.length ? best.label : null;
}

/** A picked group's label, for chips ("Small game"); the key itself when the group is unknown. */
export function groupLabel(key: string, groups: readonly AnimalGroup[] | undefined): string {
  return groups?.find((g) => lower(g.key) === lower(key))?.label ?? key;
}

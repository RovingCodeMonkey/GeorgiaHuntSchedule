import type { FilterOptions } from '../api/client';

const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * Location names for the Location picker: one alphabetical list, without location-type headings.
 * Case is ignored and numbers sort by value ("Area 2" before "Area 10"). Each name appears once:
 * the picker rejects duplicate values, and a location name filter matches the name whatever its type.
 */
export function locationPickerNames(names: readonly string[]): string[] {
  return [...new Set(names)].sort(byName.compare);
}

/** Public land id → name, for labelling the map's "Show these hunts" filter. */
export function landNameMap(options: Pick<FilterOptions, 'publicLands'> | undefined): ReadonlyMap<number, string> {
  return new Map((options?.publicLands ?? []).map((l) => [l.id, l.name]));
}

import type { FilterOptions } from '../api/client';

export interface PickerGroup {
  readonly group: string;
  readonly items: string[];
}

/**
 * Location names grouped by location type, for the Location picker. A name listed under two
 * types appears once (under the first): the picker rejects duplicate values, and a location
 * name filter matches the name whatever its type.
 */
export function locationPickerGroups(groups: FilterOptions['locationGroups']): PickerGroup[] {
  const seen = new Set<string>();
  const out: PickerGroup[] = [];
  for (const { locationType, names } of groups) {
    const items = names.filter((name) => !seen.has(name));
    for (const name of items) seen.add(name);
    if (items.length > 0) out.push({ group: locationType, items });
  }
  return out;
}

/** Public land id → name, for labelling the map's "Show these hunts" filter. */
export function landNameMap(options: Pick<FilterOptions, 'publicLands'> | undefined): ReadonlyMap<number, string> {
  return new Map((options?.publicLands ?? []).map((l) => [l.id, l.name]));
}

import type { FilterOptions } from '../api/client';
import { groupLabel } from './animals';
import { LIST_FILTERS, type ListFilter, type SearchState } from './schema';
import { withoutStaleSpecialtyOnly } from './specifics';

/**
 * The values each list filter can take in a hunt year and side: groups with animals there, and the
 * Specialty and Hunt specifics tags its hunts carry, and the land flags in reach.
 */
export function availableValues(options: FilterOptions): Readonly<Record<ListFilter, readonly string[]>> {
  return {
    location_type: options.locationTypes,
    location_name: options.locationNames,
    animal_group: options.animalGroups.filter((g) => g.animals.length > 0).map((g) => g.key),
    animal: options.animals,
    weapon: options.weaponTypes,
    specialty: options.specifications,
    specification: options.specifications,
    land_change: options.landChanges,
  };
}

export interface Reconciled {
  /** The search with values that don't exist in the year removed (null when nothing changed). */
  readonly search: SearchState | null;
  /** Removed values, for telling the user. */
  readonly removed: readonly string[];
}

/** How a dropped map-area filter is described (its name isn't known in a year without it). */
export const REMOVED_LAND_LABEL = 'the map area you picked';

/**
 * After switching hunt years, drop selected values the new year doesn't have
 * (e.g. an area with no hunts that year), comparing case-insensitively.
 */
export function reconcileWithOptions(search: SearchState, options: FilterOptions): Reconciled {
  const available = availableValues(options);
  const removed: string[] = [];
  const next: SearchState = { ...search };
  let changed = false;
  for (const key of LIST_FILTERS) {
    const selected = search[key];
    if (!selected?.length) continue;
    const allowed = new Set(available[key].map((v) => v.toLowerCase()));
    const kept = selected.filter((v) => allowed.has(v.toLowerCase()));
    if (kept.length !== selected.length) {
      changed = true;
      const gone = selected.filter((v) => !allowed.has(v.toLowerCase()));
      removed.push(...(key === 'animal_group' ? gone.map((k) => groupLabel(k, options.animalGroups)) : gone));
      next[key] = kept.length > 0 ? kept : undefined;
    }
  }
  if (search.public_land?.length) {
    const lands = new Set(options.publicLands.map((l) => l.id));
    const kept = search.public_land.filter((id) => lands.has(id));
    if (kept.length !== search.public_land.length) {
      changed = true;
      removed.push(REMOVED_LAND_LABEL);
      next.public_land = kept.length > 0 ? kept : undefined;
    }
  }
  // A year without the last picked kind drops "Only these" with it.
  return { search: changed ? withoutStaleSpecialtyOnly(next) : null, removed };
}

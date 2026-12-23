/**
 * Moving between the hunt search and harvest results keeps what the two have in common: animal
 * (deer or bear), weapons and public lands. Pure.
 */
import type { HarvestStatDto, SearchScope } from '../api/client';
import type { AreaSearch } from '../area/schema';
import type { SearchState } from '../search/schema';
import { placeName } from './rows';
import { HARVEST_ANIMALS, type HarvestAnimal, type HarvestState } from './schema';

/**
 * Harvest results for a search. A hunt year's results come after it, so the season shown is the
 * one before the hunt year (2026 hunts → 2025 results); absent while the hunt year isn't known.
 */
export function harvestFromSearch(search: SearchState, huntYear: number | null): HarvestState {
  const animals = (search.animal ?? []).filter((a): a is HarvestAnimal =>
    (HARVEST_ANIMALS as readonly string[]).includes(a),
  );
  return {
    season: huntYear === null ? undefined : huntYear - 1,
    // Deer is the default; only a search for bears alone opens on bears.
    animal: animals.length === 1 && animals[0] === 'Bear' ? 'Bear' : undefined,
    weapon: search.weapon,
    public_land: search.public_land,
  };
}

/**
 * The search for harvest results' filters, on the side chosen (the hunt year stays the latest).
 * Harvest areas are public land, so the Statewide side keeps only animal and weapon.
 */
export function searchFromHarvest(state: HarvestState, scope: SearchScope = 'public'): SearchState {
  const animal = state.animal === undefined ? undefined : [state.animal];
  if (scope === 'statewide') return { scope, animal, weapon: state.weapon };
  return { animal, weapon: state.weapon, public_land: state.public_land, location_name: state.location_name };
}

/**
 * Where a statistic's place leads: the area page's harvest (for a public land), else this hunt
 * year's hunts there in the search (places without a public land have no area page).
 */
export type PlaceLink =
  | {
      readonly kind: 'area';
      readonly publicLandId: number;
      readonly name: string;
      readonly search: Pick<AreaSearch, 'tab' | 'animal'>;
    }
  | { readonly kind: 'search'; readonly search: SearchState };

export function placeLink(
  row: Pick<HarvestStatDto, 'publicLandId' | 'publicLandName' | 'locationName' | 'animal'>,
): PlaceLink {
  if (row.publicLandId === null) return { kind: 'search', search: huntsHere(row) };
  return {
    kind: 'area',
    publicLandId: row.publicLandId,
    name: placeName(row),
    search: row.animal === 'Bear' ? { tab: 'harvest', animal: 'Bear' } : { tab: 'harvest' },
  };
}

/** This hunt year's hunts at a statistic's place, for its animal, at any date. */
export function huntsHere(row: Pick<HarvestStatDto, 'publicLandId' | 'locationName' | 'animal'>): SearchState {
  return {
    ...(row.publicLandId === null
      ? { location_name: row.locationName === null ? undefined : [row.locationName] }
      : { public_land: [row.publicLandId] }),
    animal: [row.animal],
    when: 'any',
  };
}

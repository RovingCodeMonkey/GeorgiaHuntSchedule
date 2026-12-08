import type { AnimalGroup, FilterOptions } from '../api/client';
import { useFilterOptions, useSeasons } from '../api/queries';
import { scopeOf, type SearchState } from './schema';

/**
 * The filter options of the search's hunt year and side (the same query the page runs, so no extra
 * request); undefined while they load.
 */
export function useSearchOptions(search: Pick<SearchState, 'season' | 'scope'>): FilterOptions | undefined {
  const seasons = useSeasons().data ?? [];
  const latest = seasons.at(-1) ?? null;
  const season = search.season !== undefined && seasons.includes(search.season) ? search.season : latest;
  return useFilterOptions(season, scopeOf(search)).data;
}

/** The animal groups of the search's hunt year and side; undefined while they load. */
export function useAnimalGroups(search: Pick<SearchState, 'season' | 'scope'>): readonly AnimalGroup[] | undefined {
  return useSearchOptions(search)?.animalGroups;
}

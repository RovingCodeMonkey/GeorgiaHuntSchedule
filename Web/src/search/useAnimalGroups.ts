import type { AnimalGroup } from '../api/client';
import { useFilterOptions, useSeasons } from '../api/queries';
import { scopeOf, type SearchState } from './schema';

/**
 * The animal groups of the search's hunt year and side (the same filter options query the page
 * runs, so no extra request); undefined while they load.
 */
export function useAnimalGroups(search: Pick<SearchState, 'season' | 'scope'>): readonly AnimalGroup[] | undefined {
  const seasons = useSeasons().data ?? [];
  const latest = seasons.at(-1) ?? null;
  const season = search.season !== undefined && seasons.includes(search.season) ? search.season : latest;
  return useFilterOptions(season, scopeOf(search)).data?.animalGroups;
}

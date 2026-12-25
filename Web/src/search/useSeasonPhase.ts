import { seasonPhase, type SeasonPhase } from '@ga-hunts/api/season-phase';
import { useAllFilterOptions } from '../api/queries';
import { useToday } from '../hooks/useToday';

/**
 * Whether anything is open on public land today: before, in or after the latest hunt year's season. Null while its dates
 * load. When they can't be had, the page stays as in season.
 */
export function useSeasonPhase(): SeasonPhase | null {
  const { data, isError } = useAllFilterOptions();
  const today = useToday();
  if (!data) return isError ? 'in' : null;
  return seasonPhase(data.latestDates, today);
}

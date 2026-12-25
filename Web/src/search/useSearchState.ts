import { isOffSeason, type OffSeason } from '@ga-hunts/api/season-phase';
import { LATEST_SEASON } from '@ga-hunts/api/vocabulary';
import { getRouteApi } from '@tanstack/react-router';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AnimalGroup, FilterOptions, SearchScope } from '../api/client';
import { cachedAllFilterOptions, useAllFilterOptions, useSeasons } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { useToday } from '../hooks/useToday';
import { useMarksParam } from '../marks/useMarks';
import { clearCalendarReturn } from '../state/calendarReturn';
import { useUiStore, type LocationSource } from '../state/ui';
import { countUse } from '../stats/count';
import { toApiBody, type ApiSearchBody, type RequestContext } from './request';
import type { RecommendOptions } from './sort';
import { compactSearch, withPatch } from './url';
import { rutFilterAvailable, withoutStaleRut } from '../rut/rut';
import { LIST_FILTERS, parseNear, scopeOf, type LatLon, type SearchState, type When } from './schema';
import { withoutStaleSpecialtyOnly, withoutStaleSpecifics } from './specifics';
import { noteUserSearchChange } from './useSavedSearch';
import { useSeasonPhase } from './useSeasonPhase';
import { dateWindow, resolveWhen, type DateWindow } from './when';

const route = getRouteApi('/hunt/$state/');

export interface SearchController {
  readonly search: SearchState;
  /** Merge changes into the URL. Any filter change returns to page 1 unless `page` is given. */
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  /** Clear all filters, dates included ("any time"); keeps the side, hunt year, view and calendar day. */
  readonly reset: () => void;
}

export function useSearchController(): SearchController {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const queryClient = useQueryClient();
  const seasons = useSeasons().data;
  // For the visit counts below, without making `update` a new function after every search.
  const shown = useRef<SearchState>(search);
  useEffect(() => {
    shown.current = search;
  }, [search]);

  const update = useCallback(
    (patch: Partial<SearchState>, options: { replace?: boolean } = {}) => {
      // `replace` is the page's own correction (year reconcile, stale rut), not the user's choice.
      if (!options.replace) {
        noteUserSearchChange();
        const before = shown.current;
        const lists = cachedAllFilterOptions(queryClient);
        countUse((names) => names.pickedNames(before, patch, lists));
      }
      void navigate({
        // Removing Deer or switching side drops a rut filter and deer-only hunt specifics that no
        // longer apply, and removing the last specialty kind drops "Only these". The groups come
        // from the cached filter options of the year and side.
        search: (prev) => {
          const next = withPatch<SearchState>(prev, patch);
          const groups = cachedAnimalGroups(queryClient, next.season ?? seasons?.at(-1), scopeOf(next));
          return withoutStaleSpecialtyOnly(withoutStaleSpecifics(withoutStaleRut(next, groups), groups));
        },
        replace: options.replace ?? false,
      });
    },
    [navigate, queryClient, seasons],
  );
  const reset = useCallback(() => {
    // A fresh search: the List no longer came from the calendar.
    clearCalendarReturn();
    noteUserSearchChange();
    void navigate({
      search: (prev) => {
        const current: SearchState = prev;
        return compactSearch<SearchState>({
          scope: current.scope,
          season: current.season,
          view: current.view,
          on: current.on,
          events: current.events,
          cal: current.cal,
          period: current.period,
          mine: current.mine,
          when: 'any',
        });
      },
    });
  }, [navigate]);

  return { search, update, reset };
}

/**
 * The animal groups of a hunt year and side, from filter options already fetched (`useFilterOptions`
 * shares the key); undefined when they aren't cached yet.
 */
function cachedAnimalGroups(
  queryClient: QueryClient,
  season: number | undefined,
  scope: SearchScope,
): readonly AnimalGroup[] | undefined {
  if (season === undefined) return undefined;
  return queryClient.getQueryData<FilterOptions>(['filters', season, scope])?.animalGroups;
}

/**
 * Number of active filters (for the badge on the filters button). `dates` is the window in
 * effect; a radius only counts with a search point (without one it isn't applied).
 */
export function activeFilterCount(
  search: SearchState,
  dates: DateWindow,
  hasLocation: boolean,
  groups: readonly AnimalGroup[] | undefined,
): number {
  let n = LIST_FILTERS.reduce((sum, key) => sum + (search[key]?.length ?? 0), 0);
  n += search.public_land?.length ?? 0;
  n += search.county?.length ?? 0;
  if (rutFilterAvailable(search, groups)) n += search.rut?.length ?? 0;
  if (dates.start || dates.end) n++;
  if (hasLocation && search.radius_miles !== undefined) n++;
  return n;
}

export interface ResolvedSearch {
  /** The hunt year in effect: the URL's, else the latest available (null while loading). */
  readonly season: number | null;
  readonly seasons: readonly number[];
  readonly seasonsError: Error | null;
  readonly seasonsPaused: boolean;
  readonly refetchSeasons: () => void;
  /** Search point: a shared link's `near`, else the user's own location. */
  readonly location: LatLon | null;
  readonly locationSource: LocationSource | null;
  /** The date mode in effect (the URL's, or the default for this hunt year). */
  readonly when: When;
  /** The dates searched (from `when`; either end may be open). */
  readonly dates: DateWindow;
  /** The user's local date (YYYY-MM-DD). */
  readonly today: string;
  /** Why nothing is open, on the public side of the latest hunt year while no season is; null otherwise. */
  readonly offSeason: OffSeason | null;
  /** "Open now" is only a guess yet: whether a season is open isn't known. Its empty answer may not be the last word. */
  readonly phasePending: boolean;
  /** What the Recommended sort needs (undefined while the all-years options load). */
  readonly recommend: RecommendOptions | undefined;
  /**
   * Request bodies: one page, and every match. Without a hunt year in the URL they ask for `LATEST_SEASON`, before and
   * after the years are known, so the first search starts at once and is never asked twice. Null while something they
   * need is still loading: the year in the URL is checked against the years there are, and picked animals decide the sort.
   */
  readonly pageBody: ApiSearchBody | null;
  readonly allBody: ApiSearchBody | null;
  /** `allBody` with the hunt year itself, as the calendar needs it (null until the year is known). */
  readonly calendarBody: ApiSearchBody | null;
}

/**
 * The Recommended sort's options from the all-years filter options, the same query that gives the
 * hunt years. A search whose sort depends on them waits (`sortWaits`), so the default sort never flips once they arrive.
 */
export function useRecommendOptions(): RecommendOptions | undefined {
  const options = useAllFilterOptions().data;
  return useMemo(
    () =>
      options
        ? { animals: options.recommendAnimals, groups: options.animalGroups, trophyAnimals: options.trophyAnimals }
        : undefined,
    [options],
  );
}

/** Whether the sort can't be known yet: animals are picked, and the options that say if they are rated are loading. */
function sortWaits(search: SearchState, recommend: RecommendOptions | undefined): boolean {
  if (recommend !== undefined || scopeOf(search) !== 'public') return false;
  return (search.animal?.length ?? 0) + (search.animal_group?.length ?? 0) > 0;
}

/** Combines the URL, available hunt years and the user's location into API requests. */
export function useResolvedSearch(search: SearchState): ResolvedSearch {
  const seasonsQuery = useSeasons();
  const userLocation = useUiStore((s) => s.userLocation);
  const seasons = useMemo(() => seasonsQuery.data ?? [], [seasonsQuery.data]);
  const latest = seasons.length > 0 ? (seasons[seasons.length - 1] ?? null) : null;
  const season = search.season !== undefined && seasons.includes(search.season) ? search.season : latest;

  const shared = parseNear(search.near);
  const lat = shared?.lat ?? userLocation?.lat;
  const lon = shared?.lon ?? userLocation?.lon;
  // Stable identity while the coordinates are unchanged, so requests aren't rebuilt needlessly.
  // Statewide hunts have no distance, so the statewide side searches without a point.
  const statewide = scopeOf(search) === 'statewide';
  const location = useMemo<LatLon | null>(
    () => (statewide || lat === undefined || lon === undefined ? null : { lat, lon }),
    [statewide, lat, lon],
  );
  const locationSource = statewide ? null : shared ? 'shared' : (userLocation?.source ?? null);

  const today = useToday();
  const isLatestSeason = search.season === undefined || (season !== null && season === latest);
  const marks = useMarksParam();
  const phase = useSeasonPhase();
  const when = resolveWhen(search, isLatestSeason, phase);
  const seasonSide = isLatestSeason && !statewide;
  const dates = useMemo(() => dateWindow(when, today, search), [when, today, search]);

  const recommend = useRecommendOptions();

  const waiting = sortWaits(search, recommend);
  const asked: RequestContext['season'] | null = search.season !== undefined ? season : waiting ? null : LATEST_SEASON;
  const request = useMemo<RequestContext | null>(
    () => (asked === null ? null : { season: asked, location, today, isLatestSeason, phase, marks, recommend }),
    [asked, location, today, isLatestSeason, phase, marks, recommend],
  );
  const pageBody = useMemo(() => request && toApiBody(search, request), [search, request]);
  const allBody = useMemo(() => request && toApiBody(search, request, false), [search, request]);
  const calendarBody = useMemo(
    () => (allBody === null || season === null ? null : { ...allBody, season: [String(season)] }),
    [allBody, season],
  );
  return {
    season,
    seasons,
    seasonsError: seasonsQuery.error,
    seasonsPaused: isPausedWithoutData(seasonsQuery),
    refetchSeasons: () => {
      void seasonsQuery.refetch();
    },
    location,
    locationSource,
    when,
    dates,
    today,
    offSeason: seasonSide && isOffSeason(phase) ? phase : null,
    phasePending: seasonSide && phase === null && search.when === undefined && when === 'now',
    recommend,
    pageBody,
    allBody,
    calendarBody,
  };
}

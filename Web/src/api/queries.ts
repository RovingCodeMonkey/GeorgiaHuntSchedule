import { keepPreviousData, useQueries, useQuery, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ApiSearchBody } from '../search/request';
import {
  api,
  unwrap,
  unwrapBlob,
  type AreaSearchResponse,
  type CalendarMonthResponse,
  type CalendarMonthSearchBody,
  type CalendarMonthsResponse,
  type CalendarMonthsSearchBody,
  type CalendarRangesResponse,
  type CalendarRangesSearchBody,
  type CalendarResponse,
  type CalendarSearchBody,
  type FilterOptions,
  type HarvestStatsResponse,
  type HuntBookletDto,
  type HuntLocations,
  type LandBookletDto,
  type HuntSearchResponse,
  type LandOutlinesResponse,
  type PublicLandDto,
  type QuickFiltersResponse,
  type CountyHarvestAnimal,
  type CountyHarvestResponse,
  type CountyNoticesResponse,
  type RutResponse,
  type SearchScope,
  type SeasonAreasResponse,
  type SeasonOverviewResponse,
  type SeasonPageResponse,
  type ZoneMapResponse,
} from './client';
import { saveBlob } from './download';
import { isPersonalBody, useViewerScope, type ViewerScope } from '../marks/useMarks';
import { useUiStore } from '../state/ui';

/**
 * The unscoped options of every hunt year: the years, the animal groups over every year's animals and
 * the animals the Recommended sort rates. One query; `useSeasons` reads the years from it.
 */
const allFilterOptions = {
  queryKey: ['filters', 'all'],
  queryFn: () => unwrap(api.hunts.filters.$get({ query: {} })),
};

export function useAllFilterOptions(): UseQueryResult<FilterOptions> {
  return useQuery(allFilterOptions);
}

/** The same options when already fetched, without asking for them. */
export function cachedAllFilterOptions(queryClient: QueryClient): FilterOptions | undefined {
  return queryClient.getQueryData<FilterOptions>(allFilterOptions.queryKey);
}

const seasonsOf = (options: FilterOptions): readonly number[] => options.seasons;

/** Every hunt year in the database (unscoped options), newest last. */
export function useSeasons(): UseQueryResult<readonly number[]> {
  return useQuery({ ...allFilterOptions, select: seasonsOf });
}

/**
 * Values present in one hunt year, for the filter pickers: on one side of the search, or (no
 * scope, for staff) across every hunt.
 */
export function useFilterOptions(season: number | null, scope?: SearchScope): UseQueryResult<FilterOptions> {
  return useQuery({
    queryKey: ['filters', season, scope ?? 'every'],
    queryFn: () =>
      unwrap(api.hunts.filters.$get({ query: { season: String(season), ...(scope === undefined ? {} : { scope }) } })),
    enabled: season !== null,
  });
}

/** The latest hunt year at a glance (`components/season/`). The same on every day, so no day is in its key. */
export function useSeasonOverview(): UseQueryResult<SeasonOverviewResponse> {
  return useQuery({
    queryKey: ['season-overview'],
    queryFn: () => unwrap(api.hunts['season-overview'].$get()),
  });
}

/** An animal's season page; without a hunt year, or with one we don't hold, the latest. */
export function useSeasonPage(animal: string, season: number | undefined): UseQueryResult<SeasonPageResponse> {
  return useQuery({
    queryKey: ['season-page', animal, season ?? 'latest'],
    queryFn: () =>
      unwrap(
        api.seasons[':animal'].$get({
          param: { animal },
          query: season === undefined ? {} : { season: String(season) },
        }),
      ),
  });
}

/** Every area with a hunt this year, for the list of seasons. */
export function useSeasonAreas(): UseQueryResult<SeasonAreasResponse> {
  return useQuery({ queryKey: ['season-areas'], queryFn: () => unwrap(api.seasons.$get()) });
}

/**
 * Whose cache a search belongs to, and whether it may start. A search that is the same for everyone doesn't wait for
 * `/api/me`: it is asked, and kept, as signed out. Where someone was signed in last time it does wait: their own search
 * (with `marks`) would replace it, so hunts they ignore would show for a moment and the map would move twice.
 */
function useSearchViewer(body: ApiSearchBody | null): { readonly scope: ViewerScope; readonly ready: boolean } {
  const viewer = useViewerScope();
  const wasSignedIn = useUiStore((s) => s.wasSignedIn);
  return { scope: viewer.scope, ready: viewer.ready || (!wasSignedIn && body !== null && !isPersonalBody(body)) };
}

/**
 * One page of results. POST with a JSON body: long selections (many location names, which
 * contain commas) never hit URL length limits. Keeps showing the previous page while loading.
 */
export function useHuntSearch(body: ApiSearchBody | null): UseQueryResult<HuntSearchResponse> {
  const viewer = useSearchViewer(body);
  return useQuery({
    queryKey: ['hunts', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.search.$post({ json: body ?? { season: [] } })),
    enabled: body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/** One page of areas, each with a line per animal instead of its hunts. As `useHuntSearch` otherwise. */
export function useAreaSearch(body: ApiSearchBody | null): UseQueryResult<AreaSearchResponse> {
  const viewer = useSearchViewer(body);
  return useQuery({
    queryKey: ['hunts', 'areas', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.areas.search.$post({ json: body ?? { season: [] } })),
    enabled: body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/** Every matching public land as GeoJSON points (not paged), for the map. */
export function useHuntLocations(body: ApiSearchBody | null, enabled = true): UseQueryResult<HuntLocations> {
  const viewer = useSearchViewer(body);
  return useQuery({
    queryKey: ['locations', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.locations.search.$post({ json: body ?? { season: [] } })),
    enabled: enabled && body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/** Matching hunts per location name (every match), for the zone map. */
export function useHuntNames(
  body: ApiSearchBody | null,
  enabled = true,
): UseQueryResult<{ names: { location_name: string; hunt_count: number }[] }> {
  const viewer = useSearchViewer(body);
  return useQuery({
    queryKey: ['names', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.names.search.$post({ json: body ?? { season: [] } })),
    enabled: enabled && body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/**
 * How many hunts each header quick filter would find (`quickFilterBody`). Keyed under 'hunts', so staff
 * edits refresh it, and a body with `marks` is dropped with the user's other personal queries. The
 * body holds today's dates, so the key changes at local midnight (`useToday`).
 */
export function useQuickFilters(body: ApiSearchBody | null): UseQueryResult<QuickFiltersResponse> {
  const viewer = useViewerScope();
  return useQuery({
    queryKey: ['hunts', 'quick-filters', viewer.scope, body],
    queryFn: () => unwrap(api.hunts['quick-filters'].search.$post({ json: body ?? { season: [] } })),
    enabled: body !== null && viewer.ready,
  });
}

/**
 * The hunts open in the week shown, as bars by animal, weapon and days (the season calendar).
 * Keyed under 'hunts', so staff edits refresh it too. Keeps the previous week while ‹ › loads.
 */
export function useCalendarSpans(body: CalendarSearchBody | null): UseQueryResult<CalendarResponse> {
  const viewer = useViewerScope();
  return useQuery({
    queryKey: ['hunts', 'calendar', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.calendar.search.$post({ json: body ?? { from: '', to: '' } })),
    enabled: body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/**
 * The month grid: matching hunts counted per day of up to six weeks (open, opening, closing). Keyed
 * under 'hunts' like the week's bars, so staff edits refresh it, a body with `marks` drops with the
 * user's other personal queries, and only anonymous ones persist offline. Keeps the previous month
 * while ‹ › loads.
 */
export function useCalendarMonth(body: CalendarMonthSearchBody | null): UseQueryResult<CalendarMonthResponse> {
  const viewer = useViewerScope();
  return useQuery({
    queryKey: ['hunts', 'calendar-month', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.calendar.month.search.$post({ json: body ?? { from: '', to: '' } })),
    enabled: body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/**
 * The month rail: matching hunts counted per month, August to May of one hunt year (`season`, one
 * value). Same keying and offline rules as `useCalendarMonth`.
 */
export function useCalendarMonths(body: CalendarMonthsSearchBody | null): UseQueryResult<CalendarMonthsResponse> {
  const viewer = useViewerScope();
  return useQuery({
    queryKey: ['hunts', 'calendar-months', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.calendar.months.search.$post({ json: body ?? { season: [] } })),
    enabled: body !== null && viewer.ready,
    placeholderData: keepPreviousData,
  });
}

/**
 * The Availability tab: how many hunts the List shows for each set of free days. Personal (the body
 * holds the user's free days), so it is only asked signed in, keyed with the signed-in scope (never
 * persisted offline) and dropped with the user's other personal queries. Keeps the previous counts
 * while a change loads, so the numbers don't blink.
 */
export function useCalendarRanges(body: CalendarRangesSearchBody | null): UseQueryResult<CalendarRangesResponse> {
  const viewer = useViewerScope();
  return useQuery({
    queryKey: ['hunts', 'calendar-ranges', viewer.scope, body],
    queryFn: () => unwrap(api.hunts.calendar.ranges.search.$post({ json: body ?? { ranges: [] } })),
    enabled: body !== null && viewer.ready && viewer.scope === 'signed-in',
    placeholderData: keepPreviousData,
  });
}

/**
 * County outlines and one hunt year's map layers (deer zones, bear zones, county lists). Zones
 * change only with a deploy and county lists with staff edits (`refreshAfterWrite`), so the data
 * never goes stale on its own.
 */
export function useZoneMap(season: number | null, enabled = true): UseQueryResult<ZoneMapResponse> {
  return useQuery({
    queryKey: ['zone-map', season],
    queryFn: () => unwrap(api.statewide.zones.$get({ query: { season: String(season) } })),
    enabled: enabled && season !== null,
    staleTime: Infinity,
  });
}

/**
 * Georgia DNR's county rut map (source, stage offsets, every county's peak week; about 6 KB), for
 * "About the rut map" and the Statewide map. It changes only when staff load a newer map, and the
 * API revalidates by ETag, so it is kept for the session.
 */
export function useRut(enabled = true): UseQueryResult<RutResponse> {
  return useQuery({
    queryKey: ['rut'],
    queryFn: () => unwrap(api.rut.$get()),
    enabled,
    staleTime: Infinity,
  });
}

/**
 * County-wide rules (CWD Management Area) for the Statewide county map. They change only with a
 * release or a staff edit, and the API revalidates by ETag, so the data is kept for the session.
 */
export function useCountyNotices(enabled = true): UseQueryResult<CountyNoticesResponse> {
  return useQuery({
    queryKey: ['county-notices'],
    queryFn: () => unwrap(api['county-notices'].$get()),
    enabled,
    staleTime: Infinity,
  });
}

/**
 * Every county's DNR harvest figure for Bear or Turkey (the county map's harvest layers), fetched
 * only while such a layer shows (`animal` null: off). A few KB, revalidated by ETag; kept for the session.
 */
export function useCountyHarvest(animal: CountyHarvestAnimal | null): UseQueryResult<CountyHarvestResponse> {
  return useQuery({
    queryKey: ['county-harvest', animal],
    queryFn: () => unwrap(api['county-harvest'].$get({ query: { animal: animal ?? 'Bear' } })),
    enabled: animal !== null,
    staleTime: Infinity,
  });
}

/**
 * DNR check-in statistics of one season (absent = the latest with any), plus the list of seasons
 * that have them. Statistics change only when a season is imported, and the API revalidates by
 * ETag, so the data is kept for the session.
 */
export function useHarvestStats(season: number | undefined, enabled = true): UseQueryResult<HarvestStatsResponse> {
  return useQuery({
    queryKey: ['harvest-stats', season ?? 'latest'],
    queryFn: () => unwrap(api['harvest-stats'].$get({ query: season === undefined ? {} : { season: String(season) } })),
    enabled,
    staleTime: Infinity,
  });
}

/**
 * One public land's statistics over several seasons (the area page's trend), in one request.
 * Waits until the seasons are known.
 */
export function useAreaHarvest(
  publicLandId: number,
  seasons: readonly number[] | undefined,
): UseQueryResult<HarvestStatsResponse> {
  return useQuery({
    queryKey: ['harvest-stats', 'land', publicLandId, seasons],
    queryFn: () =>
      unwrap(
        api['harvest-stats'].$get({
          query: { public_land: String(publicLandId), season: (seasons ?? []).map(String) },
        }),
      ),
    enabled: seasons !== undefined && seasons.length > 0,
    staleTime: Infinity,
  });
}

export const areaLandQuery = (id: number) =>
  ({
    queryKey: ['public-land', id],
    queryFn: () => unwrap(api['public-lands'][':id'].$get({ param: { id: String(id) } })),
    staleTime: Infinity,
  }) as const;

/** One public land for its area page (name, type, counties, map point, outline). */
export function useAreaLand(id: number): UseQueryResult<PublicLandDto> {
  return useQuery(areaLandQuery(id));
}

// Kept outside the hook: a steady `combine` lets TanStack hand back the same array until a land arrives.
const loadedLands = (results: readonly UseQueryResult<PublicLandDto>[]): readonly PublicLandDto[] =>
  results.flatMap((r) => (r.data ? [r.data] : []));

/** Several public lands (a trip's areas), sharing each area page's cache; the ones loaded so far, in order. */
export function useAreaLands(ids: readonly number[]): readonly PublicLandDto[] {
  return useQueries({ queries: ids.map(areaLandQuery), combine: loadedLands });
}

/**
 * The booklet's own entry for one hunt (its listing or table row, and the hunt's lines there), fetched
 * when the hunt's Details open (`enabled`). It changes only with a booklet or a staff edit, and the API
 * revalidates by ETag, so it is kept for the session; `refreshAfterWrite` re-reads it.
 */
export function useHuntBooklet(id: number, enabled = true): UseQueryResult<HuntBookletDto> {
  return useQuery({
    queryKey: ['hunt-booklet', id],
    queryFn: () => unwrap(api.hunts[':id'].booklet.$get({ param: { id: String(id) } })),
    enabled,
    staleTime: Infinity,
  });
}

/**
 * Every booklet listing one land's hunts of a hunt year come from, in booklet order (the area page's
 * Notes tab). Under the `public-land` key, so `refreshAfterWrite` re-reads it.
 */
export function useLandBooklet(id: number, season: number | undefined, enabled = true): UseQueryResult<LandBookletDto> {
  return useQuery({
    queryKey: ['public-land', id, 'booklet', season],
    queryFn: () =>
      unwrap(
        api['public-lands'][':id'].booklet.$get({ param: { id: String(id) }, query: { season: String(season ?? 0) } }),
      ),
    enabled: enabled && season !== undefined,
    staleTime: Infinity,
  });
}

/**
 * Every land's drawn outline (published or staff's; tracts with only their WMA's shape are left out),
 * for the search map. The same for every search: the map keeps the results' lands. Under the
 * `public-land` key, so `refreshAfterWrite` re-reads it after staff shape changes.
 */
export function useLandOutlines(enabled = true): UseQueryResult<LandOutlinesResponse> {
  return useQuery({
    queryKey: ['public-land', 'outlines'],
    queryFn: () => unwrap(api['public-lands'].outlines.$get()),
    staleTime: Infinity,
    enabled,
  });
}

/**
 * Downloads every match (not just the page) as CSV or XLSX. POSTed like the search, so the user's
 * location never appears in a URL (browser history, server and proxy logs).
 */
export async function downloadExport(body: ApiSearchBody, format: 'csv' | 'xlsx'): Promise<void> {
  const { limit: _limit, offset: _offset, ...filters } = body;
  const file = await unwrapBlob(api.hunts.export.$post({ json: { ...filters, format } }));
  saveBlob(file, `hunts.${format}`);
}

import { Box, Center, Container, Loader, ScrollArea, Skeleton } from '@mantine/core';
import { searchTitle } from '@ga-hunts/api/addresses';
import { useQueryClient } from '@tanstack/react-query';
import { CatchBoundary, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef, type JSX } from 'react';
import { HARVEST_LINK, SEARCH_PATH, STATE_NAME } from '../app/addresses';
import { useEmailConfirmed } from '../auth/useEmailConfirmed';
import {
  useAreaSearch,
  useFilterOptions,
  useHuntLocations,
  useHuntNames,
  useHuntSearch,
  useZoneMap,
} from '../api/queries';
import { hasLocationBody } from '../marks/useMarks';
import { BackToCalendar } from '../components/calendar/BackToCalendar';
import { FilterPanel } from '../components/filters/FilterPanel';
import { FilteredPageShell } from '../components/layout/FilteredPageShell';
import { Header } from '../components/layout/Header';
import { QuickFilters } from '../components/layout/QuickFilters';
import layout from '../components/layout/layout.module.css';
import { ScopeSwitch } from '../components/layout/ScopeSwitch';
import { useBreakpoints } from '../components/layout/useBreakpoints';
import { useFilterPanel } from '../components/layout/useFilterPanel';
import type { HuntMapHandle } from '../components/map/HuntMap';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { ResultsPane } from '../components/results/ResultsPane';
import { LastSeasonMapNote } from '../components/season/LastSeason';
import { harvestFromSearch } from '../harvest/links';
import { documentTitle, useWholeTitle } from '../hooks/useDocumentTitle';
import { useAutoLocate, useGeolocation } from '../hooks/useGeolocation';
import { showsAreas } from '../search/areas';
import { countLabel } from '../search/format';
import { landNameMap } from '../search/options';
import { effectiveSort } from '../search/request';
import { hasFilterParams } from '../search/saved';
import { scopeOf, type View } from '../search/schema';
import { rutFilterAvailable } from '../rut/rut';
import { reconcileWithOptions } from '../search/season';
import { withoutStaleSpecifics } from '../search/specifics';
import { huntCountsByName, withoutLocationNames } from '../map/zones';
import { useRememberedSearch } from '../search/useSavedSearch';
import { activeFilterCount, useResolvedSearch, useSearchController } from '../search/useSearchState';
import { clearCalendarReturn } from '../state/calendarReturn';
import { useUiStore } from '../state/ui';
import { countUse } from '../stats/count';
import { useCountPage } from '../stats/useCountPage';
import classes from './SearchPage.module.css';

// MapLibre is large: load it only when a map is actually shown.
const HuntMap = lazy(() => import('../components/map/HuntMap'));
const ZoneMap = lazy(() => import('../components/map/ZoneMap'));
// The calendar is a view of its own: opening the List shouldn't wait for it.
// As for a lazy page, a tab from before a release reloads once when the file is gone.
const CalendarPane = lazyRouteComponent(() => import('../components/calendar/CalendarPane'), 'CalendarPane');

/** The calendar's code didn't arrive: the header and the other views still work. */
function CalendarFailed(): JSX.Element {
  return (
    <QueryErrorAlert
      title="Could not load the calendar"
      error={new Error('Reloading the page usually fixes it.')}
      onRetry={() => {
        window.location.reload();
      }}
    />
  );
}

// Seen only while no season is open.
const SeasonFront = lazyRouteComponent(() => import('../components/season/SeasonOverview'), 'SeasonFront');

function SeasonFrontFailed(): JSX.Element {
  return (
    <QueryErrorAlert
      title="Could not load the seasons"
      error={new Error('Reloading the page usually fixes it.')}
      onRetry={() => {
        window.location.reload();
      }}
    />
  );
}

/**
 * The split view's results list scrolls in its own panel. The router scrolls it back to the top
 * on every navigation (new filters or page), as it does the window (router.tsx), while other
 * panels such as the filter sidebar keep their position.
 */
export const RESULTS_LIST_ID = 'results-list';

/** Until the filter options arrive, every weapon shares the "other" colour. */
const NO_WEAPON_ORDER: readonly string[] = [];

export function SearchPage(): JSX.Element {
  const { search, update, reset } = useSearchController();
  useRememberedSearch(search);
  useEmailConfirmed(search);
  useCountPage(SEARCH_PATH);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const resolved = useResolvedSearch(search);
  const scope = scopeOf(search);
  const options = useFilterOptions(resolved.season, scope);
  const { isDesktop, isTablet } = useBreakpoints();
  const filterPanel = useFilterPanel(isDesktop);
  const geo = useGeolocation();
  useAutoLocate(geo.locate);
  const setPicking = useUiStore((s) => s.setPickingLocation);
  const clearUserLocation = useUiStore((s) => s.clearUserLocation);
  const setRemoved = useUiStore((s) => s.setRemovedOnSeasonChange);

  const views: View[] = isDesktop ? ['list', 'map', 'split', 'calendar'] : ['list', 'map', 'calendar'];
  const view: View =
    search.view && views.includes(search.view) ? search.view : views.includes('split') ? 'split' : 'list';
  const calendar = view === 'calendar';
  // My hunts and Availability step the search's filters aside (no sidebar, drawer or quick filters):
  // My hunts ignores them, and Availability picks its animal beside the free days.
  const myHunts = calendar && search.cal !== undefined;
  const listTitle = resolved.season === null ? null : searchTitle(STATE_NAME, resolved.season);
  useWholeTitle(calendar ? documentTitle('Season calendar') : listTitle);
  const showList = view === 'list' || view === 'split';
  const showMap = view === 'map' || view === 'split';
  const hasLocation = resolved.location !== null;
  const sort = effectiveSort(search, hasLocation, resolved.recommend);

  // While no season is open, a search with nothing set opens on the seasons at a glance instead of a list.
  const { offSeason } = resolved;
  const front = showList && offSeason !== null && !hasFilterParams(search) ? offSeason : null;
  // The wide List is a table with a row per hunt; cards are one per area until an animal is picked. Only one is asked for.
  const table = isDesktop && view === 'list';
  const byArea = !table && showsAreas(search);
  const listBody = showList && front === null ? resolved.pageBody : null;
  const huntResult = useHuntSearch(byArea ? null : listBody);
  const areaResult = useAreaSearch(byArea ? listBody : null);
  const results = byArea ? areaResult : huntResult;
  // Public land: hunts as points. Statewide: the deer zone map, with each zone's hunt count.
  const statewide = scope === 'statewide';
  const locations = useHuntLocations(resolved.allBody, showMap && !statewide);
  const zoneMap = useZoneMap(resolved.season, showMap && statewide);
  // Area counts ignore the Location and County filters, so a picked zone doesn't leave the others at 0.
  const namesBody = useMemo(() => withoutLocationNames(resolved.allBody), [resolved.allBody]);
  const names = useHuntNames(namesBody, showMap && statewide);
  const nameCounts = useMemo(() => huntCountsByName(names.data?.names ?? []), [names.data]);
  const landNames = useMemo(() => landNameMap(options.data), [options.data]);
  // Both view, public land: a card brings its land into view on the map beside it.
  const huntMapRef = useRef<HuntMapHandle>(null);
  const mappedLands = useMemo(() => new Set(locations.data?.features.map((f) => f.id) ?? []), [locations.data]);
  const cardsShowOnMap = view === 'split' && !statewide;
  // Live result count for the drawer's button: from whichever query the current view runs.
  const emptyPending = resolved.phasePending || (offSeason !== null && results.isPlaceholderData);
  const resultCount = showList
    ? results.isPlaceholderData || front !== null || (emptyPending && results.data?.total === 0)
      ? undefined
      : byArea
        ? areaResult.data?.hunt_total
        : huntResult.data?.total
    : statewide
      ? names.isPlaceholderData || !names.data
        ? undefined
        : names.data.names.reduce((sum, n) => sum + n.hunt_count, 0)
      : locations.isPlaceholderData || !locations.data
        ? undefined
        : locations.data.features.reduce((sum, f) => sum + f.properties.hunt_count, locations.data.unmapped);

  // After switching hunt years, drop selections that year doesn't have (and say so).
  // A link carrying a rut filter or deer-only hunt specifics without Deer (or a rut filter on the
  // Statewide side) opens without them. Groups count once known (Big game holds Deer).
  const groups = options.data?.animalGroups;
  const staleRut = search.rut !== undefined && !rutFilterAvailable(search, groups);
  const specifics = withoutStaleSpecifics(search, groups).specification;
  const staleSpecifics = specifics !== search.specification;
  useEffect(() => {
    if (!staleRut && !staleSpecifics) return;
    update(
      {
        ...(staleRut ? { rut: undefined } : {}),
        ...(staleSpecifics ? { specification: specifics } : {}),
        page: search.page,
      },
      { replace: true },
    );
  }, [staleRut, staleSpecifics, specifics, update, search.page]);

  useEffect(() => {
    if (!options.data) return;
    const { search: next, removed } = reconcileWithOptions(search, options.data);
    if (!next) return;
    setRemoved(removed);
    update(next, { replace: true });
  }, [options.data, search, update, setRemoved]);

  const latest = resolved.seasons.at(-1) ?? null;
  const optionsError = resolved.seasonsError ?? options.error;
  const retryOptions = (): void => {
    if (resolved.seasonsError) resolved.refetchSeasons();
    if (options.error) void options.refetch();
  };
  const panel = (
    <FilterPanel
      search={search}
      update={update}
      landNames={landNames}
      onReset={reset}
      options={options.data}
      optionsLoading={(options.isLoading || (resolved.season === null && !resolved.seasonsPaused)) && !optionsError}
      optionsError={optionsError}
      onRetryOptions={retryOptions}
      locationSource={resolved.locationSource}
      geoStatus={geo.status}
      onLocate={geo.locate}
      onPickOnMap={() => {
        setPicking(true);
        filterPanel.closeDrawer();
        if (!showMap) update({ view: 'map' }, { replace: false });
      }}
      onClearLocation={() => {
        clearUserLocation();
        queryClient.removeQueries({
          predicate: (q) => (q.queryKey[0] === 'hunts' || q.queryKey[0] === 'locations') && hasLocationBody(q),
        });
        update({ near: undefined, radius_miles: undefined });
      }}
      when={resolved.when}
      dates={resolved.dates}
      showDistance={scope === 'public'}
      showDates={!calendar}
    />
  );

  // Without a year in the address, the hunts shown say which it is: they may arrive before the hunt years do, or be of
  // the year before when a new booklet has just been imported.
  const firstShown = byArea ? areaResult.data?.areas[0] : huntResult.data?.hunts[0];
  const latestShown = search.season === undefined ? firstShown?.season_start_year : undefined;
  const shownSeason = latestShown ?? resolved.season;

  const resultsPane = resolved.seasonsError ? (
    <QueryErrorAlert
      title="Could not load hunt years"
      error={resolved.seasonsError}
      onRetry={resolved.refetchSeasons}
    />
  ) : resolved.seasonsPaused ? (
    <OfflineUnavailableState onRetry={resolved.refetchSeasons} />
  ) : front !== null ? (
    <CatchBoundary getResetKey={() => front} errorComponent={SeasonFrontFailed}>
      <Suspense fallback={<Skeleton height={480} radius="md" aria-busy />}>
        <SeasonFront phase={front} today={resolved.today} view={search.view} mapLink={view !== 'split'} />
      </Suspense>
    </CatchBoundary>
  ) : (
    <ResultsPane
      result={results}
      body={resolved.pageBody}
      search={search}
      update={update}
      onReset={reset}
      sort={sort}
      hasLocation={hasLocation}
      recommend={resolved.recommend}
      season={shownSeason}
      when={resolved.when}
      dates={resolved.dates}
      landNames={landNames}
      layout={table ? 'table' : 'cards'}
      cardColumns={view === 'split' ? 1 : isTablet ? 2 : 1}
      mappedLands={cardsShowOnMap ? mappedLands : undefined}
      lastSeason={offSeason === 'ended'}
      emptyPending={emptyPending}
      onShowOnMap={(publicLandId) => {
        huntMapRef.current?.showLand(publicLandId);
      }}
      onPreviewOnMap={(publicLandId) => {
        huntMapRef.current?.previewLand(publicLandId);
      }}
    />
  );

  const map = (
    <Suspense
      fallback={
        <Center h="100%">
          <Loader role="status" aria-label="Loading map" />
        </Center>
      }
    >
      {statewide ? (
        <ZoneMap
          zoneMap={zoneMap.data}
          loading={zoneMap.isFetching || names.isFetching}
          error={resolved.seasonsError ?? zoneMap.error ?? names.error}
          onRetry={() => {
            if (resolved.seasonsError) resolved.refetchSeasons();
            if (zoneMap.error) void zoneMap.refetch();
            if (names.error) void names.refetch();
          }}
          counts={nameCounts}
          countsBody={namesBody}
          topLeftExtra={view === 'map' ? <BackToCalendar /> : undefined}
          locationNames={search.location_name}
          counties={search.county}
          season={resolved.season}
          onShowHunts={(locationName, county) => {
            update({
              location_name: [locationName],
              county: county === null ? undefined : [county],
              view: isDesktop ? 'split' : 'list',
            });
          }}
        />
      ) : (
        <HuntMap
          ref={huntMapRef}
          locations={locations.data}
          loading={locations.isFetching}
          error={resolved.seasonsError ?? locations.error}
          onRetry={() => {
            if (resolved.seasonsError) resolved.refetchSeasons();
            if (locations.error) void locations.refetch();
          }}
          searchPoint={resolved.location}
          radiusMiles={hasLocation ? search.radius_miles : undefined}
          season={search.season}
          huntYear={resolved.season}
          dates={resolved.dates}
          onLocate={geo.locate}
          geoStatus={geo.status}
          topLeftExtra={
            <>
              {view === 'map' && <BackToCalendar />}
              {offSeason === 'ended' && resolved.season !== null && <LastSeasonMapNote season={resolved.season} />}
            </>
          }
          onShowHunts={(publicLandId) => {
            update({ public_land: [publicLandId], view: isDesktop ? 'split' : 'list' });
          }}
        />
      )}
    </Suspense>
  );

  const filtersControl = {
    ...filterPanel,
    count: activeFilterCount(search, calendar ? {} : resolved.dates, hasLocation, groups),
  };

  return (
    <FilteredPageShell
      header={
        <Header
          seasons={resolved.seasons}
          season={resolved.season}
          onSeasonChange={(season) => {
            setRemoved([]);
            countUse((names) => names.huntYearName(season === latest));
            update({ season: season === latest ? undefined : season });
          }}
          view={view}
          views={views}
          onViewChange={(next) => {
            countUse((names) => names.viewName(next));
            update({ view: next }, { replace: true });
          }}
          showFilterButton={!myHunts}
          filterPanel={filtersControl}
          quickFilters={isDesktop && !myHunts ? <QuickFilters current={search} placement="header" /> : undefined}
        />
      }
      quickFilters={isDesktop || myHunts ? undefined : <QuickFilters current={search} placement="row" />}
      scopeSwitch={
        <ScopeSwitch
          scope={scope}
          fullWidth={!isTablet}
          onChange={(next) => {
            clearCalendarReturn();
            if (next === 'harvest') {
              void navigate({ ...HARVEST_LINK, search: harvestFromSearch(search, resolved.season) });
              return;
            }
            // The two sides share animals, weapons, specifications and dates; locations and land flags don't carry over.
            setRemoved([]);
            countUse((names) => names.scopeName(next));
            update({
              scope: next === 'public' ? undefined : next,
              location_type: undefined,
              location_name: undefined,
              public_land: undefined,
              county: undefined,
              rut: undefined,
              land_change: undefined,
            });
          }}
        />
      }
      filters={myHunts ? null : panel}
      filterPanel={filtersControl}
      fillViewport={showMap}
      drawerButtonLabel={
        calendar
          ? 'Show calendar'
          : resultCount === undefined
            ? 'Show results'
            : `Show ${countLabel(resultCount, showList && !byArea && huntResult.data?.clusters ? 'result' : 'hunt')}`
      }
    >
      {view === 'list' && (
        <Container size="xl" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          {resultsPane}
        </Container>
      )}
      {calendar && (
        <Container size="xl" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          {resolved.seasonsError ? (
            <QueryErrorAlert
              title="Could not load hunt years"
              error={resolved.seasonsError}
              onRetry={resolved.refetchSeasons}
            />
          ) : resolved.seasonsPaused ? (
            <OfflineUnavailableState onRetry={resolved.refetchSeasons} />
          ) : (
            <CatchBoundary getResetKey={() => view} errorComponent={CalendarFailed}>
              <Suspense
                fallback={
                  <Center py="xl">
                    <Loader role="status" aria-label="Loading calendar" />
                  </Center>
                }
              >
                <CalendarPane
                  search={search}
                  update={update}
                  onReset={reset}
                  body={resolved.calendarBody}
                  today={resolved.today}
                  wide={isDesktop}
                  weaponOrder={options.data?.weaponOrder ?? NO_WEAPON_ORDER}
                  hasLocation={hasLocation}
                  landNames={landNames}
                  season={resolved.season}
                  offSeason={offSeason}
                  animalGroups={groups}
                  animals={options.data?.animals}
                />
              </Suspense>
            </CatchBoundary>
          )}
        </Container>
      )}
      {view === 'map' && <Box className={classes.fullMap}>{map}</Box>}
      {view === 'split' && (
        <Box className={classes.split}>
          <ScrollArea className={classes.splitList} p="md" type="auto" viewportProps={{ id: RESULTS_LIST_ID }}>
            {resultsPane}
          </ScrollArea>
          <Box className={classes.splitMap}>{map}</Box>
        </Box>
      )}
    </FilteredPageShell>
  );
}

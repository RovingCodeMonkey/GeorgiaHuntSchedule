import { AppShell, Box, Button, Center, Container, Drawer, Group, Loader, ScrollArea } from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, type JSX } from 'react';
import { useFilterOptions, useHuntLocations, useHuntNames, useHuntSearch, useZoneMap } from '../api/queries';
import { FilterPanel } from '../components/filters/FilterPanel';
import { Header } from '../components/layout/Header';
import { ScopeSwitch } from '../components/layout/ScopeSwitch';
import { ResultsPane } from '../components/results/ResultsPane';
import { harvestFromSearch } from '../harvest/links';
import { useAutoLocate, useGeolocation } from '../hooks/useGeolocation';
import { countLabel } from '../search/format';
import { landNameMap } from '../search/options';
import { effectiveSort } from '../search/request';
import { scopeOf, type View } from '../search/schema';
import { reconcileWithOptions } from '../search/season';
import { huntCountsByName, withoutLocationNames } from '../map/zones';
import { activeFilterCount, useResolvedSearch, useSearchController } from '../search/useSearchState';
import { useUiStore } from '../state/ui';
import classes from './SearchPage.module.css';

// MapLibre is large: load it only when a map is actually shown.
const HuntMap = lazy(() => import('../components/map/HuntMap'));
const ZoneMap = lazy(() => import('../components/map/ZoneMap'));

const HEADER_HEIGHT = 60;
/** The Public land / Statewide switch, a second header row on every screen size. */
const SCOPE_BAR_HEIGHT = 48;

/**
 * The split view's results list scrolls in its own panel. The router scrolls it back to the top
 * on every navigation (new filters or page), as it does the window (router.tsx), while other
 * panels such as the filter sidebar keep their position.
 */
export const RESULTS_LIST_ID = 'results-list';

export function SearchPage(): JSX.Element {
  const { search, update, reset } = useSearchController();
  const navigate = useNavigate();
  const resolved = useResolvedSearch(search);
  const scope = scopeOf(search);
  const options = useFilterOptions(resolved.season, scope);
  // Read synchronously so the first render already has the right layout.
  const isDesktop = useMediaQuery('(min-width: 75em)', false, { getInitialValueInEffect: false });
  const isTablet = useMediaQuery('(min-width: 48em)', false, { getInitialValueInEffect: false });
  const [drawerOpen, drawer] = useDisclosure(false);
  const geo = useGeolocation();
  useAutoLocate(geo.locate);
  const setPicking = useUiStore((s) => s.setPickingLocation);
  const clearUserLocation = useUiStore((s) => s.clearUserLocation);
  const setRemoved = useUiStore((s) => s.setRemovedOnSeasonChange);

  const views: View[] = isDesktop ? ['list', 'map', 'split'] : ['list', 'map'];
  const view: View =
    search.view && views.includes(search.view) ? search.view : views.includes('split') ? 'split' : 'list';
  const showList = view !== 'map';
  const showMap = view !== 'list';
  const hasLocation = resolved.location !== null;
  const sort = effectiveSort(search, hasLocation);

  const hunts = useHuntSearch(showList ? resolved.pageBody : null);
  // Public land: hunts as points. Statewide: the deer zone map, with each zone's hunt count.
  const statewide = scope === 'statewide';
  const locations = useHuntLocations(resolved.allBody, showMap && !statewide);
  const zoneMap = useZoneMap(resolved.season, showMap && statewide);
  // Area counts ignore the Location and County filters, so a picked zone doesn't leave the others at 0.
  const namesBody = useMemo(() => withoutLocationNames(resolved.allBody), [resolved.allBody]);
  const names = useHuntNames(namesBody, showMap && statewide);
  const nameCounts = useMemo(() => huntCountsByName(names.data?.names ?? []), [names.data]);
  const landNames = useMemo(() => landNameMap(options.data), [options.data]);
  // Live result count for the drawer's button: from whichever query the current view runs.
  const resultCount = showList
    ? hunts.isPlaceholderData
      ? undefined
      : hunts.data?.total
    : statewide
      ? names.isPlaceholderData || !names.data
        ? undefined
        : names.data.names.reduce((sum, n) => sum + n.hunt_count, 0)
      : locations.isPlaceholderData || !locations.data
        ? undefined
        : locations.data.features.reduce((sum, f) => sum + f.properties.hunt_count, locations.data.unmapped);

  // After switching hunt years, drop selections that year doesn't have (and say so).
  useEffect(() => {
    if (!options.data) return;
    const { search: next, removed } = reconcileWithOptions(search, options.data);
    if (!next) return;
    setRemoved(removed);
    update(next, { replace: true });
  }, [options.data, search, update, setRemoved]);

  const latest = resolved.seasons.at(-1) ?? null;
  const panel = (
    <FilterPanel
      search={search}
      update={update}
      onReset={reset}
      options={options.data}
      optionsLoading={options.isLoading || resolved.season === null}
      locationSource={resolved.locationSource}
      geoStatus={geo.status}
      onLocate={geo.locate}
      onPickOnMap={() => {
        setPicking(true);
        drawer.close();
        if (view === 'list') update({ view: 'map' }, { replace: false });
      }}
      onClearLocation={() => {
        clearUserLocation();
        update({ near: undefined, radius_miles: undefined });
      }}
      when={resolved.when}
      dates={resolved.dates}
      showDistance={scope === 'public'}
    />
  );

  const results = (
    <ResultsPane
      result={hunts}
      body={resolved.pageBody}
      search={search}
      update={update}
      onReset={reset}
      sort={sort}
      hasLocation={hasLocation}
      season={resolved.season}
      when={resolved.when}
      dates={resolved.dates}
      landNames={landNames}
      layout={isDesktop && view === 'list' ? 'table' : 'cards'}
      cardColumns={view === 'split' ? 1 : isTablet ? 2 : 1}
    />
  );

  const map = (
    <Suspense
      fallback={
        <Center h="100%">
          <Loader aria-label="Loading map" />
        </Center>
      }
    >
      {statewide ? (
        <ZoneMap
          zoneMap={zoneMap.data}
          loading={zoneMap.isFetching || names.isFetching}
          counts={nameCounts}
          countsBody={namesBody}
          locationNames={search.location_name}
          counties={search.county}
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
          locations={locations.data}
          loading={locations.isFetching}
          searchPoint={resolved.location}
          radiusMiles={hasLocation ? search.radius_miles : undefined}
          season={search.season}
          onShowHunts={(publicLandId) => {
            update({ public_land: [publicLandId], view: isDesktop ? 'split' : 'list' });
          }}
        />
      )}
    </Suspense>
  );

  return (
    <AppShell
      header={{ height: HEADER_HEIGHT + SCOPE_BAR_HEIGHT }}
      navbar={{ width: 340, breakpoint: 'lg', collapsed: { mobile: true, desktop: false } }}
      padding={0}
    >
      <AppShell.Header>
        <Box h={HEADER_HEIGHT}>
          <Header
            seasons={resolved.seasons}
            season={resolved.season}
            onSeasonChange={(season) => {
              setRemoved([]);
              update({ season: season === latest ? undefined : season });
            }}
            view={view}
            views={views}
            onViewChange={(next) => {
              update({ view: next }, { replace: true });
            }}
            showFilterButton={!isDesktop}
            filtersOpen={drawerOpen}
            activeFilters={activeFilterCount(search, resolved.dates, hasLocation)}
            onToggleFilters={drawer.toggle}
          />
        </Box>
        <Group h={SCOPE_BAR_HEIGHT} px="sm" className={classes.scopeBar}>
          <ScopeSwitch
            scope={scope}
            fullWidth={!isTablet}
            onChange={(next) => {
              if (next === 'harvest') {
                void navigate({ to: '/harvest', search: harvestFromSearch(search, resolved.season) });
                return;
              }
              // The two sides share animals, weapons, specifications and dates; locations don't carry over.
              setRemoved([]);
              update({
                scope: next === 'public' ? undefined : next,
                location_type: undefined,
                location_name: undefined,
                public_land: undefined,
                county: undefined,
              });
            }}
          />
        </Group>
      </AppShell.Header>

      {isDesktop && (
        <AppShell.Navbar>
          <ScrollArea p="md" type="auto">
            {panel}
          </ScrollArea>
        </AppShell.Navbar>
      )}

      <AppShell.Main>
        {view === 'list' && (
          <Container size="xl" p={{ base: 'sm', sm: 'md' }} className={classes.safeBottom}>
            {results}
          </Container>
        )}
        {view === 'map' && <Box className={classes.fullMap}>{map}</Box>}
        {view === 'split' && (
          <Box className={classes.split}>
            <ScrollArea className={classes.splitList} p="md" type="auto" viewportProps={{ id: RESULTS_LIST_ID }}>
              {results}
            </ScrollArea>
            <Box className={classes.splitMap}>{map}</Box>
          </Box>
        )}
      </AppShell.Main>

      {!isDesktop && (
        <Drawer
          opened={drawerOpen}
          onClose={drawer.close}
          title="Filters"
          position="left"
          size={isTablet ? 400 : '100%'}
          scrollAreaComponent={ScrollArea.Autosize}
        >
          {panel}
          <Button fullWidth mt="lg" onClick={drawer.close} className={classes.safeBottom}>
            {resultCount === undefined ? 'Show results' : `Show ${countLabel(resultCount, 'hunt')}`}
          </Button>
        </Drawer>
      )}
    </AppShell>
  );
}

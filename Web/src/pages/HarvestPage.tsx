import { Button, Container, Group, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Text } from '@mantine/core';
import { IconCalendarOff, IconFilterOff } from '@tabler/icons-react';
import { harvestPath, harvestTitle } from '@ga-hunts/api/addresses';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useCallback, useMemo, type JSX } from 'react';
import { SEARCH_LINK, STATE, STATE_NAME } from '../app/addresses';
import { useHarvestStats, useSeasons } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { EmptyState } from '../components/EmptyState';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { HarvestCard } from '../components/harvest/HarvestCard';
import { HarvestChips } from '../components/harvest/HarvestChips';
import { HarvestFilters } from '../components/harvest/HarvestFilters';
import { HarvestTable } from '../components/harvest/HarvestTable';
import { HarvestTiles } from '../components/harvest/HarvestTiles';
import { FilteredPageShell } from '../components/layout/FilteredPageShell';
import { ShowAllHuntsButton } from '../components/marks/ShowMarks';
import { Header } from '../components/layout/Header';
import { QuickFilters } from '../components/layout/QuickFilters';
import layout from '../components/layout/layout.module.css';
import { ScopeSwitch } from '../components/layout/ScopeSwitch';
import { useBreakpoints } from '../components/layout/useBreakpoints';
import { useFilterPanel } from '../components/layout/useFilterPanel';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { PagerRow } from '../components/results/PagerRow';
import { HARVEST_SOURCE_NOTE } from '../harvest/labels';
import { searchFromHarvest } from '../harvest/links';
import { compareTotals, filterRows, harvestOptions, placeKey, sortRows, summarise } from '../harvest/rows';
import { harvestRowFilter, markedOnlySentence } from '../marks/marks';
import { useMyMarks, useShowMarks } from '../marks/useMarks';
import {
  HARVEST_ANIMALS,
  HARVEST_DESCENDING_FIRST,
  HARVEST_SORT_LABELS,
  HARVEST_SORTS,
  animalOf,
  formatHarvestSort,
  parseHarvestSort,
  type HarvestSortKey,
  type HarvestState,
} from '../harvest/schema';
import { countLabel, seasonLabel } from '../search/format';
import { DEFAULT_PAGE_SIZE } from '../search/request';
import { compactSearch, withPatch } from '../search/url';
import { useWholeTitle } from '../hooks/useDocumentTitle';
import { useCountPage } from '../stats/useCountPage';

const route = getRouteApi('/hunt/$state/harvest');

/**
 * Harvest results: what Georgia DNR reported from check-ins, season by season, one row per
 * statistic, as reported (no averaging; "—" when nobody checked in). Filters, sort and page live
 * in the URL; a season is a few hundred rows, filtered and sorted here.
 */
export function HarvestPage(): JSX.Element {
  const state = route.useSearch();
  const navigateHere = route.useNavigate();
  const navigate = useNavigate();
  const { isDesktop, isTablet } = useBreakpoints();
  const filterPanel = useFilterPanel(isDesktop);
  useWholeTitle(harvestTitle(STATE_NAME));
  useCountPage(harvestPath(STATE));

  const update = useCallback(
    (patch: Partial<HarvestState>, options: { replace?: boolean } = {}) => {
      void navigateHere({
        search: (prev) => withPatch<HarvestState>(prev, patch),
        replace: options.replace ?? false,
      });
    },
    [navigateHere],
  );
  const reset = useCallback(() => {
    void navigateHere({ search: (prev) => compactSearch<HarvestState>({ season: prev.season, animal: prev.animal }) });
  }, [navigateHere]);

  const stats = useHarvestStats(state.season);
  const compareSeason = state.compare !== undefined && state.compare !== state.season ? state.compare : undefined;
  const compareStats = useHarvestStats(compareSeason, compareSeason !== undefined);
  const huntYears = useSeasons();

  const data = stats.data;
  const seasons = data?.seasons ?? [];
  const latest = seasons.at(-1) ?? null;
  const season = data?.season ?? null;
  /** A season asked for that DNR hasn't published (or we haven't imported). */
  const missing = data !== undefined && season !== null && !seasons.includes(season);
  const animal = animalOf(state);
  const sort = useMemo(() => parseHarvestSort(state.sort), [state.sort]);
  const hasBooklet = season !== null && (huntYears.data ?? []).includes(season);

  const options = useMemo(
    () => (data ? harvestOptions(data.stats, { animal: state.animal }) : undefined),
    [data, state.animal],
  );
  // The account's "My marks" choice, when it leaves out unmarked hunts, keeps the places and animals
  // of the user's marked hunts (rows are places, so it hides nothing else).
  const show = useShowMarks();
  const { marks } = useMyMarks();
  const markedOnly = show.includes('none') ? null : markedOnlySentence(show);
  const filterAll = useMemo(() => {
    const keep = harvestRowFilter(marks, show);
    return (stats: Parameters<typeof filterRows>[0]) => {
      const filtered = filterRows(stats, state);
      return keep ? filtered.filter(keep) : filtered;
    };
  }, [marks, show, state]);
  const rows = useMemo(() => (data ? sortRows(filterAll(data.stats), sort) : []), [data, filterAll, sort]);
  const totals = useMemo(() => summarise(rows), [rows]);
  const areas = useMemo(() => new Set(rows.map(placeKey)).size, [rows]);
  const comparison = useMemo(
    () =>
      compareSeason !== undefined && compareStats.data
        ? { season: compareSeason, result: compareTotals(rows, filterAll(compareStats.data.stats)) }
        : null,
    [compareSeason, compareStats.data, rows, filterAll],
  );
  const animalHasRows = data?.stats.some((r) => r.animal === animal) ?? false;

  const size = state.page_size ?? DEFAULT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(state.page ?? 1, pages);
  const shown = rows.slice((page - 1) * size, page * size);

  const sortBy = (key: HarvestSortKey): void => {
    const descending = sort.key === key ? !sort.descending : HARVEST_DESCENDING_FIRST.has(key);
    update({ sort: formatHarvestSort({ key, descending }) });
  };

  const panel = (
    <HarvestFilters
      state={state}
      update={update}
      onReset={reset}
      options={options}
      seasons={seasons}
      season={missing ? null : season}
    />
  );

  const results = (
    <Stack gap="sm">
      <Text size="xs" c="dimmed">
        {HARVEST_SOURCE_NOTE}
      </Text>

      {stats.error && (
        <QueryErrorAlert
          title="Could not load harvest results"
          error={stats.error}
          onRetry={() => {
            void stats.refetch();
          }}
        />
      )}

      {isPausedWithoutData(stats) && (
        <OfflineUnavailableState
          onRetry={() => {
            void stats.refetch();
          }}
        />
      )}

      {data && seasons.length === 0 && (
        <EmptyState icon={<IconCalendarOff size={32} opacity={0.5} />} title="No harvest results yet">
          DNR publishes check-in results after each season ends.
        </EmptyState>
      )}

      {missing && latest !== null && (
        <EmptyState
          icon={<IconCalendarOff size={32} opacity={0.5} />}
          title={`No results for ${seasonLabel(season)} yet`}
          action={
            <Button
              variant="light"
              onClick={() => {
                update({ season: undefined, compare: undefined });
              }}
            >
              Show {seasonLabel(latest)}
            </Button>
          }
        >
          DNR publishes check-in results after each season ends.
        </EmptyState>
      )}

      {data && !missing && season !== null && (
        <>
          <Group justify="space-between" gap="xs">
            <Text fw={600} aria-live="polite">
              {countLabel(rows.length, 'result')}
              <Text span c="dimmed" fw={400}>
                {' '}
                in {seasonLabel(season)}
              </Text>
            </Text>
            {!isDesktop && (
              <Group gap="xs" wrap="nowrap">
                <SegmentedControl
                  size="xs"
                  aria-label="Animal"
                  value={animal}
                  onChange={(value) => {
                    const next = HARVEST_ANIMALS.find((a) => a === value);
                    if (next)
                      update({
                        animal: next === 'Deer' ? undefined : next,
                        weapon: undefined,
                        public_land: undefined,
                        location_name: undefined,
                        hunt_type: undefined,
                      });
                  }}
                  data={[...HARVEST_ANIMALS]}
                />
                <Select
                  aria-label="Sort by"
                  size="xs"
                  w={150}
                  allowDeselect={false}
                  data={HARVEST_SORTS.map((k) => ({ value: k, label: HARVEST_SORT_LABELS[k] }))}
                  value={sort.key}
                  onChange={(value) => {
                    const key = HARVEST_SORTS.find((k) => k === value);
                    if (key)
                      update({ sort: formatHarvestSort({ key, descending: HARVEST_DESCENDING_FIRST.has(key) }) });
                  }}
                  comboboxProps={{ shadow: 'md' }}
                />
              </Group>
            )}
          </Group>

          <HarvestChips state={state} options={options} update={update} onClearAll={reset} />

          {compareStats.error && (
            <QueryErrorAlert
              title="Could not load comparison season"
              error={compareStats.error}
              onRetry={() => {
                void compareStats.refetch();
              }}
            />
          )}

          {!animalHasRows ? (
            <EmptyState
              icon={<IconFilterOff size={32} opacity={0.5} />}
              title={`No ${animal === 'Bear' ? 'bear' : 'deer'} figures for ${seasonLabel(season)}`}
            >
              DNR's results for this season don't include {animal === 'Bear' ? 'bears' : 'deer'}.
            </EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<IconFilterOff size={32} opacity={0.5} />}
              title="No results match these filters"
              action={
                <Group gap="xs" justify="center">
                  <ShowAllHuntsButton />
                  <Button variant={markedOnly ? 'default' : 'light'} onClick={reset}>
                    Clear filters
                  </Button>
                </Group>
              }
            >
              {markedOnly
                ? `${markedOnly} Results are kept for the places and animals of those hunts.`
                : 'Try removing a filter or another season.'}
            </EmptyState>
          ) : (
            <>
              <HarvestTiles totals={totals} areas={areas} animal={animal} comparison={comparison} />
              {isDesktop ? (
                <HarvestTable rows={shown} animal={animal} sort={sort} onSort={sortBy} hasBooklet={hasBooklet} />
              ) : (
                <SimpleGrid cols={{ base: 1, sm: isTablet ? 2 : 1 }} spacing="sm">
                  {shown.map((row) => (
                    <HarvestCard key={row.id} row={row} animal={animal} hasBooklet={hasBooklet} />
                  ))}
                </SimpleGrid>
              )}
            </>
          )}

          {rows.length > size && (
            <PagerRow
              pages={pages}
              page={page}
              pageSize={size}
              onPage={(next) => {
                update({ page: next });
              }}
              onPageSize={(pageSize) => {
                update({ page_size: pageSize });
              }}
            />
          )}
        </>
      )}

      {!data && stats.isLoading && (
        <Stack gap="sm" aria-busy>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={isDesktop ? 48 : 120} radius="md" />
          ))}
        </Stack>
      )}
    </Stack>
  );

  const filtersControl = {
    ...filterPanel,
    count:
      (state.weapon?.length ?? 0) +
      (state.public_land?.length ?? 0) +
      (state.location_name?.length ?? 0) +
      (state.hunt_type?.length ?? 0),
  };

  return (
    <FilteredPageShell
      header={
        <Header
          seasons={seasons}
          season={missing ? null : season}
          yearLabel="Harvest season"
          share="page"
          onSeasonChange={(next) => {
            update({
              season: next === latest ? undefined : next,
              compare: state.compare === next ? undefined : state.compare,
            });
          }}
          showFilterButton
          filterPanel={filtersControl}
          quickFilters={isDesktop ? <QuickFilters current={null} placement="header" /> : undefined}
        />
      }
      quickFilters={isDesktop ? undefined : <QuickFilters current={null} placement="row" />}
      scopeSwitch={
        <ScopeSwitch
          scope="harvest"
          fullWidth={!isTablet}
          onChange={(next) => {
            if (next !== 'harvest') void navigate({ ...SEARCH_LINK, search: searchFromHarvest(state, next) });
          }}
        />
      }
      filters={panel}
      filterPanel={filtersControl}
      drawerButtonLabel={data ? `Show ${countLabel(rows.length, 'result')}` : 'Show results'}
    >
      <Container size="xl" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
        {results}
      </Container>
    </FilteredPageShell>
  );
}

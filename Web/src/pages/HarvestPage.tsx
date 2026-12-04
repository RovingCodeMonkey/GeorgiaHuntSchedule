import {
  Alert,
  AppShell,
  Box,
  Button,
  Center,
  Container,
  Drawer,
  Group,
  Pagination,
  ScrollArea,
  SegmentedControl,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
} from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { IconAlertTriangle, IconCalendarOff, IconFilterOff } from '@tabler/icons-react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useCallback, useMemo, type JSX, type ReactNode } from 'react';
import { useHarvestStats, useSeasons } from '../api/queries';
import { HarvestCard } from '../components/harvest/HarvestCard';
import { HarvestChips } from '../components/harvest/HarvestChips';
import { HarvestFilters } from '../components/harvest/HarvestFilters';
import { HarvestTable } from '../components/harvest/HarvestTable';
import { HarvestTiles } from '../components/harvest/HarvestTiles';
import { Header } from '../components/layout/Header';
import { ScopeSwitch } from '../components/layout/ScopeSwitch';
import { searchFromHarvest } from '../harvest/links';
import { compareTotals, filterRows, harvestOptions, placeKey, sortRows, summarise } from '../harvest/rows';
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
import { PAGE_SIZES } from '../search/schema';
import classes from './SearchPage.module.css';

const route = getRouteApi('/harvest');

const HEADER_HEIGHT = 60;
const SCOPE_BAR_HEIGHT = 48;
const DEFAULT_PAGE_SIZE = 25;

/** Drops undefined values and empty lists so URLs stay short. */
function compact(state: HarvestState): HarvestState {
  return Object.fromEntries(
    (Object.entries(state) as [string, unknown][]).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
    ),
  );
}

/**
 * Harvest results: what Georgia DNR reported from check-ins, season by season, one row per
 * statistic, as reported (no averaging; "—" when nobody checked in). Filters, sort and page live
 * in the URL; a season is a few hundred rows, filtered and sorted here.
 */
export function HarvestPage(): JSX.Element {
  const state = route.useSearch();
  const navigateHere = route.useNavigate();
  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 75em)', false, { getInitialValueInEffect: false });
  const isTablet = useMediaQuery('(min-width: 48em)', false, { getInitialValueInEffect: false });
  const [drawerOpen, drawer] = useDisclosure(false);

  const update = useCallback(
    (patch: Partial<HarvestState>, options: { replace?: boolean } = {}) => {
      void navigateHere({
        search: (prev) => compact({ ...prev, page: undefined, ...patch }),
        replace: options.replace ?? false,
      });
    },
    [navigateHere],
  );
  const reset = useCallback(() => {
    void navigateHere({ search: (prev) => compact({ season: prev.season, animal: prev.animal }) });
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
  const rows = useMemo(() => (data ? sortRows(filterRows(data.stats, state), sort) : []), [data, state, sort]);
  const totals = useMemo(() => summarise(rows), [rows]);
  const areas = useMemo(() => new Set(rows.map(placeKey)).size, [rows]);
  const comparison = useMemo(
    () =>
      compareSeason !== undefined && compareStats.data
        ? { season: compareSeason, result: compareTotals(rows, filterRows(compareStats.data.stats, state)) }
        : null,
    [compareSeason, compareStats.data, rows, state],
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
        Check-in results as Georgia DNR reported them (WMA Hunt Summaries). Hunters are check-ins: one person in three
        hunts counts three times. Success is harvest ÷ hunters, so it passes 100% where hunters may take more than one
        (bonus hunts).
      </Text>

      {stats.error && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Could not load harvest results">
          {stats.error.message}
          <Button
            size="compact-sm"
            variant="light"
            color="red"
            mt="xs"
            onClick={() => {
              void stats.refetch();
            }}
          >
            Try again
          </Button>
        </Alert>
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
                <Button variant="light" onClick={reset}>
                  Clear filters
                </Button>
              }
            >
              Try removing a filter or another season.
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
            <Group justify="space-between" gap="xs" mt="xs">
              <Pagination
                total={pages}
                value={page}
                onChange={(next) => {
                  update({ page: next === 1 ? undefined : next });
                }}
                size="sm"
                siblings={1}
                boundaries={1}
              />
              <Select
                aria-label="Results per page"
                size="xs"
                w={110}
                data={PAGE_SIZES.map((n) => ({ value: String(n), label: `${String(n)} / page` }))}
                value={String(size)}
                allowDeselect={false}
                onChange={(value) => {
                  update({ page_size: value === null ? undefined : Number(value) });
                }}
              />
            </Group>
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

  return (
    <AppShell
      header={{ height: HEADER_HEIGHT + SCOPE_BAR_HEIGHT }}
      navbar={{ width: 340, breakpoint: 'lg', collapsed: { mobile: true, desktop: false } }}
      padding={0}
    >
      <AppShell.Header>
        <Box h={HEADER_HEIGHT}>
          <Header
            seasons={seasons}
            season={missing ? null : season}
            yearLabel="Harvest season"
            onSeasonChange={(next) => {
              update({
                season: next === latest ? undefined : next,
                compare: state.compare === next ? undefined : state.compare,
              });
            }}
            showFilterButton={!isDesktop}
            filtersOpen={drawerOpen}
            activeFilters={
              (state.weapon?.length ?? 0) +
              (state.public_land?.length ?? 0) +
              (state.location_name?.length ?? 0) +
              (state.hunt_type?.length ?? 0)
            }
            onToggleFilters={drawer.toggle}
          />
        </Box>
        <Group h={SCOPE_BAR_HEIGHT} px="sm" className={classes.scopeBar}>
          <ScopeSwitch
            scope="harvest"
            fullWidth={!isTablet}
            onChange={(next) => {
              if (next === 'harvest') return;
              const back = searchFromHarvest(state);
              void navigate({
                to: '/',
                // Harvest areas are public land; the statewide side keeps only animal and weapon.
                search:
                  next === 'public' ? back : { ...back, scope: next, public_land: undefined, location_name: undefined },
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
        <Container size="xl" p={{ base: 'sm', sm: 'md' }} className={classes.safeBottom}>
          {results}
        </Container>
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
            {data ? `Show ${countLabel(rows.length, 'result')}` : 'Show results'}
          </Button>
        </Drawer>
      )}
    </AppShell>
  );
}

function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  readonly icon: JSX.Element;
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: JSX.Element;
}): JSX.Element {
  return (
    <Center py="xl">
      <Stack align="center" gap="xs" maw={380} ta="center">
        {icon}
        <Text fw={600}>{title}</Text>
        <Text size="sm" c="dimmed">
          {children}
        </Text>
        {action}
      </Stack>
    </Center>
  );
}

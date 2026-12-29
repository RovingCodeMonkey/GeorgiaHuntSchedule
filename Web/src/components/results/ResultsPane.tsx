import { Alert, Button, Group, Menu, SimpleGrid, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconDownload, IconFilterOff } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, useState, type JSX } from 'react';
import type { AreaSearchResponse, HuntSearchResponse } from '../../api/client';
import { isPausedWithoutData } from '../../api/queryState';
import { useShowMarks } from '../../marks/useMarks';
import { countLabel, seasonLabel } from '../../search/format';
import { pageSize, type ApiSearchBody } from '../../search/request';
import { SCOPE_LABELS, scopeOf, type SearchState, type SortKey, type When } from '../../search/schema';
import {
  DESCENDING_FIRST,
  formatSort,
  matchingPreset,
  recommendAvailable,
  recommendHelp,
  trophyAvailable,
  type RecommendOptions,
  type SortRule,
} from '../../search/sort';
import { CLEAR_DATES, whenChipLabel, type DateWindow } from '../../search/when';
import { useUiStore } from '../../state/ui';
import { countUse } from '../../stats/count';
import { BackToCalendar } from '../calendar/BackToCalendar';
import { EmptyState } from '../EmptyState';
import { OfficialNote } from '../OfficialNote';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { ActiveChips } from '../filters/ActiveChips';
import { ShowAllHuntsButton, ShowIgnoredButton } from '../marks/ShowMarks';
import { markedOnlySentence } from '../../marks/marks';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { SortControl } from '../filters/SortControl';
import { HEADER_HEIGHT, SCOPE_BAR_HEIGHT } from '../layout/sizes';
import { nearbyColumn } from '../../nearby/nearby';
import { rutFilterAvailable } from '../../rut/rut';
import { crowdingGroup, selectedAnimals } from '../../search/animals';
import { resultEntries, resultsCountLabel } from '../../search/clusters';
import { ALL_SPECIALTY, visibleSpecialty } from '../../search/specifics';
import { LastSeasonBadge, LastSeasonNote } from '../season/LastSeason';
import { areasCountLabel } from '../../search/areas';
import { AreaCard } from './AreaCard';
import { ClusterCard } from './ClusterCard';
import { useSearchOptions } from '../../search/useSearchOptions';
import { HuntCard } from './HuntCard';
import { HuntsTable } from './HuntsTable';
import { PagerRow } from './PagerRow';
import { useExportDownload } from './useExportDownload';

const AskAiPanel = lazy(() => import('./AskAiPanel'));

/** Every hunt year's label is as wide. */
const ANY_YEAR = 2026;

export interface ResultsPaneProps {
  /** The page of hunts or, with no animal picked and `layout` cards, of areas (`showsAreas`). */
  readonly result: UseQueryResult<HuntSearchResponse> | UseQueryResult<AreaSearchResponse>;
  /** The request behind `result` (for the export). */
  readonly body: ApiSearchBody | null;
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>) => void;
  readonly onReset: () => void;
  readonly sort: readonly SortRule[];
  readonly hasLocation: boolean;
  /** What the Recommended sort needs (undefined while loading: it isn't offered). */
  readonly recommend?: RecommendOptions | undefined;
  readonly season: number | null;
  /** The date mode and dates in effect. */
  readonly when: When;
  readonly dates: DateWindow;
  /** Public land id → name (labels the map's "Show these hunts" filter). */
  readonly landNames: ReadonlyMap<number, string>;
  /** Table on wide list views; cards otherwise (in 1 or 2 columns). */
  readonly layout: 'table' | 'cards';
  readonly cardColumns: 1 | 2;
  /**
   * Lands drawn on the map beside the cards (Both view, public land): their cards get "Show on map",
   * which calls `onShowOnMap`. Absent = no map beside the cards.
   */
  readonly mappedLands?: ReadonlySet<number> | undefined;
  readonly onShowOnMap?: (publicLandId: number) => void;
  /** A mapped land's card under the mouse marks it on the map (its id), and leaving clears it (null). */
  readonly onPreviewOnMap?: (publicLandId: number | null) => void;
  /** The latest hunt year is over and these are its hunts: a note and badges say so. */
  readonly lastSeason?: boolean;
  /** An empty answer isn't the last word yet (`ResolvedSearch.phasePending`): the skeleton stays instead. */
  readonly emptyPending?: boolean;
}

export function ResultsPane(props: ResultsPaneProps): JSX.Element {
  const { result, body, search, update, onReset, sort, hasLocation, season, when, dates, layout, cardColumns } = props;
  // "Only these" found nothing: the fix is the regular hunts, not more specialty kinds.
  const onlySpecialty = search.specialty_only === true && (search.specialty?.length ?? 0) > 0;
  const { landNames, mappedLands, onShowOnMap, onPreviewOnMap, recommend, lastSeason = false } = props;
  const recommendOk = recommendAvailable(search, recommend);
  const showOnMap = (landId: number | null): (() => void) | undefined =>
    landId !== null && onShowOnMap && mappedLands?.has(landId)
      ? () => {
          onShowOnMap(landId);
        }
      : undefined;
  const previewOnMap = (landId: number | null): ((on: boolean) => void) | undefined =>
    landId !== null && onPreviewOnMap && mappedLands?.has(landId)
      ? (on) => {
          onPreviewOnMap(on ? landId : null);
        }
      : undefined;
  const datesLabel = whenChipLabel(when, dates);
  const options = useSearchOptions(search);
  // The all-years lists have the same groups and arrive sooner, so the note above the first hunts comes with them.
  const groups = options?.animalGroups ?? recommend?.groups;
  const rutFiltered = rutFilterAvailable(search, groups) && (search.rut?.length ?? 0) > 0;
  const marks = useShowMarks();
  const markedOnly = markedOnlySentence(marks);
  const isPhone = useMediaQuery('(max-width: 36em)');
  const removed = useUiStore((s) => s.removedOnSeasonChange);
  const clearRemoved = useUiStore((s) => s.setRemovedOnSeasonChange);
  const held = props.emptyPending === true && result.data?.total === 0;
  const data = held ? undefined : result.data;
  const loading = held || result.isLoading;
  const paused = isPausedWithoutData(result);
  const hunts = data && 'hunts' in data ? data.hunts : null;
  const entries = useMemo(() => (data && 'hunts' in data ? resultEntries(data) : []), [data]);
  // Long small-game seasons can fill an unfiltered table: say so, and point to the animals and the Calendar.
  const crowding = useMemo(
    () =>
      hunts && layout === 'table'
        ? crowdingGroup(
            search,
            groups,
            hunts.map((h) => h.animal),
          )
        : null,
    [hunts, layout, search, groups],
  );
  const size = pageSize(search);
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;
  const download = useExportDownload();
  const [asking, setAsking] = useState(false);

  const setSort = (rules: readonly SortRule[]): void => {
    countUse((names) => names.sortName(rules));
    // Recommended is the default whenever it applies: picking it keeps `sort` out of the URL, so a
    // shared link opens on it too (and falls back for a recipient searching other animals).
    const isDefault = recommendOk && matchingPreset(rules)?.id === 'recommended';
    update({ sort: isDefault ? undefined : formatSort(rules) });
  };
  const sortByColumn = (key: SortKey): void => {
    const first = sort[0];
    const descending = first?.key === key ? !first.descending : DESCENDING_FIRST.has(key);
    setSort([{ key, descending }, ...sort.filter((r) => r.key !== key)]);
  };

  return (
    <Stack gap="sm">
      <BackToCalendar />
      {removed.length > 0 && season !== null && (
        <Alert
          color="yellow"
          withCloseButton
          onClose={() => {
            clearRemoved([]);
          }}
          p="xs"
        >
          Not among {seasonLabel(season)} {SCOPE_LABELS[scopeOf(search)].toLowerCase()} hunts, so removed from your
          filters: {removed.join(', ')}
        </Alert>
      )}
      {result.error && (
        <QueryErrorAlert
          title="Search failed"
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      )}

      {lastSeason && !paused && data && data.total > 0 && <LastSeasonNote />}

      <Group justify="space-between" gap="xs">
        <Text fw={600} aria-live="polite">
          {!paused && data
            ? 'areas' in data
              ? areasCountLabel(data)
              : resultsCountLabel(data)
            : loading
              ? 'Searching…'
              : ''}
          {season !== null ? (
            <Text span c="dimmed" fw={400}>
              {' '}
              in {seasonLabel(season)}
            </Text>
          ) : (
            // Room for the year on its way: without it the row would wrap once it is known, and move what is below.
            loading && (
              <Text span fw={400} aria-hidden style={{ visibility: 'hidden' }}>
                {' '}
                in {seasonLabel(ANY_YEAR)}
              </Text>
            )
          )}
          {/* The table's rows have no badge of their own. */}
          {lastSeason && layout === 'table' && (
            <Text span ml="xs">
              <LastSeasonBadge />
            </Text>
          )}
        </Text>
        <Group gap="xs" wrap="nowrap" miw={0} style={{ flex: '1 1 auto', justifyContent: 'flex-end' }}>
          <SortControl
            rules={sort}
            hasLocation={hasLocation}
            recommend={recommendOk ? recommendHelp(search, recommend) : null}
            trophy={trophyAvailable(search, recommend)}
            onChange={setSort}
          />
          {body && (
            <Menu position="bottom-end" shadow="md">
              <Menu.Target>
                <Button
                  variant="default"
                  px="sm"
                  style={{ flexShrink: 0 }}
                  leftSection={isPhone ? undefined : <IconDownload size={16} />}
                  disabled={paused || !data || data.total === 0}
                  loading={download.isPending}
                >
                  Export or ask AI
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>All {data ? countLabel(data.hunt_total, 'hunt') : ''}</Menu.Label>
                <Menu.Item
                  onClick={() => {
                    download.mutate({ request: body, format: 'csv' });
                  }}
                >
                  CSV
                </Menu.Item>
                <Menu.Item
                  onClick={() => {
                    download.mutate({ request: body, format: 'xlsx' });
                  }}
                >
                  Excel (XLSX)
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item
                  onClick={() => {
                    setAsking(true);
                  }}
                >
                  Ask an AI about these hunts
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
          {asking && body && data && (
            <Suspense fallback={null}>
              <AskAiPanel
                search={search}
                body={body}
                facts={{ hunts: data.hunt_total, season, dates, landNames, groups, marks }}
                onClose={() => {
                  setAsking(false);
                }}
              />
            </Suspense>
          )}
        </Group>
      </Group>

      {download.error && (
        <QueryErrorAlert
          title="Download failed"
          error={download.error}
          onRetry={() => {
            download.mutate(download.variables);
          }}
        />
      )}

      <ActiveChips
        search={search}
        datesLabel={datesLabel}
        hasLocation={hasLocation}
        landNames={landNames}
        update={update}
        onClearAll={onReset}
      />

      {!data && loading && (
        <SimpleGrid cols={{ base: 1, sm: cardColumns }} spacing="sm" aria-busy>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={120} radius="md" />
          ))}
        </SimpleGrid>
      )}

      {paused && (
        <OfflineUnavailableState
          onRetry={() => {
            void result.refetch();
          }}
        />
      )}

      {!paused && data?.total === 0 && (
        <EmptyState
          icon={<IconFilterOff size={32} opacity={0.5} />}
          title="No hunts match these filters"
          action={
            <Group gap="xs" justify="center">
              <ShowAllHuntsButton />
              <ShowIgnoredButton />
              {onlySpecialty && (
                <Button
                  variant="light"
                  onClick={() => {
                    update({ specialty_only: undefined });
                  }}
                >
                  Show regular hunts too
                </Button>
              )}
              {!onlySpecialty && data.hidden_specialty > 0 && (
                <Button
                  variant="light"
                  onClick={() => {
                    // Every Specialty choice the year and side have.
                    update({ specialty: visibleSpecialty(options?.specifications ?? ALL_SPECIALTY).map((c) => c.tag) });
                  }}
                >
                  Include specialty hunts ({data.hidden_specialty.toLocaleString()})
                </Button>
              )}
              {datesLabel && (
                <Button
                  variant="light"
                  onClick={() => {
                    update(CLEAR_DATES);
                  }}
                >
                  Show any dates
                </Button>
              )}
              <Button variant={datesLabel ? 'default' : 'light'} onClick={onReset}>
                Clear filters
              </Button>
            </Group>
          }
        >
          {markedOnly ??
            (data.hidden_specialty > 0
              ? `${countLabel(data.hidden_specialty, 'quota, youth or other specialty hunt')} would match. They're hidden unless picked under Specialty hunts.`
              : 'Try removing a filter, widening the dates or distance, or switching the hunt year.')}
        </EmptyState>
      )}

      {!paused && data && data.total > 0 && crowding && (
        <Group gap="xs" justify="space-between" wrap="wrap" role="note">
          <Text size="sm" c="dimmed">
            {crowding} seasons fill most of this page. Pick an animal, or see what opens when in the Calendar.
          </Text>
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => {
              countUse((names) => names.viewName('calendar'));
              update({ view: 'calendar' });
            }}
          >
            Open the Calendar
          </Button>
        </Group>
      )}

      {!paused && data && data.total > 0 && (
        <div style={{ opacity: result.isPlaceholderData ? 0.6 : 1, transition: 'opacity 120ms' }}>
          {'areas' in data ? (
            <SimpleGrid cols={{ base: 1, sm: cardColumns }} spacing="sm">
              {data.areas.map((area) => (
                <AreaCard
                  key={area.public_land_id ?? area.name}
                  area={area}
                  body={body}
                  searchDates={dates}
                  lastSeason={lastSeason}
                  onShowOnMap={showOnMap(area.public_land_id)}
                  onPreviewOnMap={previewOnMap(area.public_land_id)}
                />
              ))}
            </SimpleGrid>
          ) : layout === 'table' ? (
            <HuntsTable
              hunts={data.hunts}
              entries={entries}
              sort={sort}
              showDistance={hasLocation}
              showRut={scopeOf(search) === 'public'}
              sortBestBuck={trophyAvailable(search, recommend)}
              nearby={nearbyColumn(selectedAnimals(search, groups) ?? search.animal, scopeOf(search) === 'public')}
              dates={dates}
              onSort={sortByColumn}
              stickyOffset={HEADER_HEIGHT + SCOPE_BAR_HEIGHT}
            />
          ) : (
            <SimpleGrid cols={{ base: 1, sm: cardColumns }} spacing="sm">
              {entries.map((entry) =>
                entry.kind === 'hunt' ? (
                  <HuntCard
                    key={entry.key}
                    hunt={entry.hunt}
                    searchDates={dates}
                    rutFiltered={rutFiltered}
                    bucks={sort.some((r) => r.key === 'trophy_success')}
                    lastSeason={lastSeason}
                    onShowOnMap={showOnMap(entry.hunt.public_land_id)}
                    onPreviewOnMap={previewOnMap(entry.hunt.public_land_id)}
                  />
                ) : (
                  <ClusterCard
                    key={entry.key}
                    label={entry.cluster.label}
                    hunts={entry.hunts}
                    searchDates={dates}
                    lastSeason={lastSeason}
                    onShowOnMap={showOnMap(entry.hunts[0].public_land_id)}
                    onPreviewOnMap={previewOnMap(entry.hunts[0].public_land_id)}
                  />
                ),
              )}
            </SimpleGrid>
          )}
        </div>
      )}

      {!paused && data && data.total > size && (
        <PagerRow
          pages={pages}
          page={search.page ?? 1}
          pageSize={size}
          onPage={(page) => {
            update({ page });
          }}
          onPageSize={(pageSize) => {
            update({ page_size: pageSize });
          }}
        />
      )}
      {data && data.total > 0 && <OfficialNote />}
    </Stack>
  );
}

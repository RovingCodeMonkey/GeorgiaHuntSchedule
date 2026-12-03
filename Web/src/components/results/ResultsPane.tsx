import {
  ActionIcon,
  Alert,
  Button,
  Center,
  Group,
  Menu,
  Pagination,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
} from '@mantine/core';
import { useMediaQuery, useNetwork } from '@mantine/hooks';
import { IconAlertTriangle, IconDownload, IconFilterOff, IconWifiOff } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { JSX } from 'react';
import { ApiError, type HuntSearchResponse } from '../../api/client';
import { exportUrl } from '../../api/queries';
import { countLabel, seasonLabel } from '../../search/format';
import { pageSize, type ApiSearchBody } from '../../search/request';
import { PAGE_SIZES, SCOPE_LABELS, scopeOf, type SearchState, type SortKey, type When } from '../../search/schema';
import { DESCENDING_FIRST, formatSort, type SortRule } from '../../search/sort';
import { CLEAR_DATES, whenChipLabel, type DateWindow } from '../../search/when';
import { useUiStore } from '../../state/ui';
import { ActiveChips } from '../filters/ActiveChips';
import { SortControl } from '../filters/SortControl';
import { HuntCard } from './HuntCard';
import { HuntsTable } from './HuntsTable';

export interface ResultsPaneProps {
  readonly result: UseQueryResult<HuntSearchResponse>;
  /** The request behind `result` (for the export link). */
  readonly body: ApiSearchBody | null;
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>) => void;
  readonly onReset: () => void;
  readonly sort: readonly SortRule[];
  readonly hasLocation: boolean;
  readonly season: number | null;
  /** The date mode and dates in effect. */
  readonly when: When;
  readonly dates: DateWindow;
  /** Public land id → name (labels the map's "Show these hunts" filter). */
  readonly landNames: ReadonlyMap<number, string>;
  /** Table on wide list views; cards otherwise (in 1 or 2 columns). */
  readonly layout: 'table' | 'cards';
  readonly cardColumns: 1 | 2;
}

export function ResultsPane(props: ResultsPaneProps): JSX.Element {
  const { result, body, search, update, onReset, sort, hasLocation, season, when, dates, layout, cardColumns } = props;
  const { landNames } = props;
  const datesLabel = whenChipLabel(when, dates);
  const network = useNetwork();
  const isPhone = useMediaQuery('(max-width: 36em)');
  const removed = useUiStore((s) => s.removedOnSeasonChange);
  const clearRemoved = useUiStore((s) => s.setRemovedOnSeasonChange);
  const data = result.data;
  const size = pageSize(search);
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;

  const setSort = (rules: readonly SortRule[]): void => {
    update({ sort: formatSort(rules) });
  };
  const sortByColumn = (key: SortKey): void => {
    const first = sort[0];
    const descending = first?.key === key ? !first.descending : DESCENDING_FIRST.has(key);
    setSort([{ key, descending }, ...sort.filter((r) => r.key !== key)]);
  };

  return (
    <Stack gap="sm">
      {!network.online && (
        <Alert color="gray" icon={<IconWifiOff size={18} />} p="xs">
          You're offline. Results shown may be out of date.
        </Alert>
      )}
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
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Search failed">
          {result.error.message}
          {result.error instanceof ApiError && result.error.requestId && (
            <Text size="xs" c="dimmed" mt={4}>
              Reference: {result.error.requestId}
            </Text>
          )}
          <Button
            size="compact-sm"
            variant="light"
            color="red"
            mt="xs"
            onClick={() => {
              void result.refetch();
            }}
          >
            Try again
          </Button>
        </Alert>
      )}

      <Group justify="space-between" gap="xs">
        <Text fw={600} aria-live="polite">
          {data ? countLabel(data.total, 'hunt') : result.isLoading ? 'Searching…' : ''}
          {season !== null && (
            <Text span c="dimmed" fw={400}>
              {' '}
              in {seasonLabel(season)}
            </Text>
          )}
        </Text>
        <Group gap="xs" wrap="nowrap" style={{ flex: '1 1 auto', justifyContent: 'flex-end' }}>
          <SortControl rules={sort} hasLocation={hasLocation} onChange={setSort} />
          {body && (
            <Menu position="bottom-end" shadow="md">
              <Menu.Target>
                {isPhone ? (
                  <ActionIcon variant="default" size={36} aria-label="Export" disabled={!data || data.total === 0}>
                    <IconDownload size={18} />
                  </ActionIcon>
                ) : (
                  <Button
                    variant="default"
                    leftSection={<IconDownload size={16} />}
                    disabled={!data || data.total === 0}
                  >
                    Export
                  </Button>
                )}
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>All {data ? countLabel(data.total, 'hunt') : ''}</Menu.Label>
                <Menu.Item component="a" href={exportUrl(body, 'csv')} download>
                  CSV
                </Menu.Item>
                <Menu.Item component="a" href={exportUrl(body, 'xlsx')} download>
                  Excel (XLSX)
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      <ActiveChips
        search={search}
        datesLabel={datesLabel}
        hasLocation={hasLocation}
        landNames={landNames}
        update={update}
        onClearAll={onReset}
      />

      {!data && result.isLoading && (
        <SimpleGrid cols={{ base: 1, sm: cardColumns }} spacing="sm" aria-busy>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={120} radius="md" />
          ))}
        </SimpleGrid>
      )}

      {data?.total === 0 && (
        <Center py="xl">
          <Stack align="center" gap="xs" maw={360} ta="center">
            <IconFilterOff size={32} opacity={0.5} />
            <Text fw={600}>No hunts match these filters</Text>
            <Text size="sm" c="dimmed">
              Try removing a filter, widening the dates or distance, or switching the hunt year.
            </Text>
            <Group gap="xs" justify="center">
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
          </Stack>
        </Center>
      )}

      {data && data.total > 0 && (
        <div style={{ opacity: result.isPlaceholderData ? 0.6 : 1, transition: 'opacity 120ms' }}>
          {layout === 'table' ? (
            <HuntsTable hunts={data.hunts} sort={sort} showDistance={hasLocation} onSort={sortByColumn} />
          ) : (
            <SimpleGrid cols={{ base: 1, sm: cardColumns }} spacing="sm">
              {data.hunts.map((hunt) => (
                <HuntCard key={hunt.id} hunt={hunt} />
              ))}
            </SimpleGrid>
          )}
        </div>
      )}

      {data && data.total > size && (
        <Group justify="space-between" gap="xs" mt="xs">
          <Pagination
            total={pages}
            value={search.page ?? 1}
            onChange={(page) => {
              update({ page: page === 1 ? undefined : page });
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
    </Stack>
  );
}

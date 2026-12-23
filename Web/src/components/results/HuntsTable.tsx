import { Box, Group, Table, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronRight } from '@tabler/icons-react';
import { useEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react';
import { areaPageLink } from '../../app/addresses';
import type { HuntDto } from '../../api/client';
import { clusterAnimals, clusterTitle, sharedValue, type ResultEntry } from '../../search/clusters';
import { ClusterMarkButton } from '../marks/ClusterMarkButton';
import { countyLabel, isEstimateScore, spokenLabel, tableLabel } from '../../antlers/antlers';
import { TagBadges } from './TagBadges';
import { BookletButton } from '../booklet/BookletButton';
import { corpsLine } from '../../corps/corps';
import { hogRuleLine } from '../../hogs/hogs';
import { percentLabel } from '../../harvest/labels';
import { useMarkLookup } from '../../marks/useMarks';
import { dateRangeLabel, milesLabel, weaponLabel } from '../../search/format';
import type { SortKey } from '../../search/schema';
import type { SortRule } from '../../search/sort';
import { AnchorLink } from '../AnchorLink';
import { FriendBubbles } from '../friends/FriendBubbles';
import { NoticeBadges } from '../notices/NoticeBadges';
import { LandChangeBadge } from './LandChangeBadge';
import { noticePlaceOf } from '../../notices/notices';
import { MarkButton } from '../marks/MarkButton';
import type { DateWindow } from '../../search/when';
import { RutCell } from '../rut/RutTags';
import type { NearbyColumn } from '../../nearby/nearby';
import { NearbyHarvestLine } from '../nearby/NearbyHarvest';
import { averageHint, lastSeasonIsOlder } from './harvest';
import { columnSort } from './columnSort';
import { PlainTh, SortableTh } from './SortableTh';
import { dataColumns, type DataColumns } from './tableColumns';

export interface HuntsTableProps {
  readonly hunts: readonly HuntDto[];
  /** The page as results (`resultEntries`): clusters show as one row that expands. Default: `hunts`. */
  readonly entries?: readonly ResultEntry[];
  readonly sort: readonly SortRule[];
  readonly showDistance: boolean;
  /** The Rut column (the public-land side: statewide hunts have no area to place in the rut). */
  readonly showRut: boolean;
  /** Whether "Best buck" can be sorted by (`trophyAvailable`: Deer alone on public land). */
  readonly sortBestBuck?: boolean;
  /** The harvest-nearby column (`nearbyColumn`: the public-land side with Bear or Turkey picked), or null. */
  readonly nearby: NearbyColumn | null;
  /** The search's dates, which the Rut column describes (or the user's Going days). */
  readonly dates: DateWindow;
  /** Header click: sort by that column (toggling direction if it's already first). */
  readonly onSort: (key: SortKey) => void;
  /** How far below the top of the page the header row sticks: the app's fixed header. */
  readonly stickyOffset?: number;
}

const NONE = '—';
const BEST_BUCK_HINT = 'Best buck on record in the area, in inches. NT: a non-typical rack. "~": an estimate';

/**
 * Desktop results. Headers sort; the first sort key shows its direction. One Dates column (sorting
 * by start). The Rut and the last four columns, the previous season's check-in results and a
 * weighted average success rate (`harvest.ts`), show only when a hunt on the page has a value for
 * them (or the table is sorted by one), so a small-game page isn't a wall of dashes. Signed in, a
 * first column shows and changes the user's mark on each hunt. The header row sticks under the app
 * header while the page scrolls; only a table too wide for its space scrolls sideways (and then
 * its header scrolls with it).
 */
export function HuntsTable({
  hunts,
  entries,
  sort,
  showDistance,
  showRut,
  sortBestBuck = false,
  nearby,
  dates,
  onSort,
  stickyOffset = 0,
}: HuntsTableProps): JSX.Element {
  const primary = sort[0];
  const marks = useMarkLookup();
  const { wrapper, table, overflowing } = useTableOverflow();
  const rows = entries ?? hunts.map((hunt): ResultEntry => ({ kind: 'hunt', key: `h${String(hunt.id)}`, hunt }));
  const data = dataColumns(hunts, showRut, primary?.key);
  const columns: Columns = {
    buckSuccess: sort.some((r) => r.key === 'trophy_success'),
    canMark: marks.canMark,
    showDistance,
    nearby: nearby !== null,
    dates,
    ...data,
    // A cluster row's Animal cell is its expand button.
    animal: data.animal || rows.some((entry) => entry.kind === 'cluster'),
  };
  const header = (key: SortKey, label: string, hint?: string): ReactNode => (
    <SortableTh
      label={label}
      hint={hint}
      sorted={columnSort(primary?.key, primary?.descending ?? false, key)}
      onSort={() => {
        onSort(key);
      }}
    />
  );

  return (
    <Box
      ref={wrapper}
      data-overflowing={overflowing}
      style={{ overflowX: overflowing ? 'auto' : 'visible', maxWidth: '100%' }}
    >
      <Table
        ref={table}
        striped
        highlightOnHover
        stickyHeader={!overflowing}
        stickyHeaderOffset={stickyOffset}
        verticalSpacing="xs"
        // Tighter with the buck columns, so a Deer page still fits a 1280px screen.
        horizontalSpacing={columns.bestBuck ? 5 : 8}
        fz="sm"
      >
        <Table.Thead>
          <Table.Tr>
            {marks.canMark && <Table.Th w={1}>Mark</Table.Th>}
            {header('location_name', 'Location')}
            {columns.animal && header('animal', 'Animal')}
            {header('weapon', 'Weapon')}
            {header('start_date', 'Dates', 'Sorts by the first day; "Ending soonest" in Sort sorts by the last')}
            {header('specifications', 'Specifications')}
            {showDistance && header('distance', 'Distance')}
            {columns.showRut &&
              header('rut', 'Rut', 'Deer rut stage in the area on your dates; sorts by the earliest peak week')}
            {nearby && header('nearby_harvest', nearby.label, nearby.hint)}
            {columns.bestBuck &&
              (sortBestBuck ? (
                header('antlers', 'Best buck', BEST_BUCK_HINT)
              ) : (
                <PlainTh label="Best buck" hint={BEST_BUCK_HINT} />
              ))}
            {columns.buckSuccess && (
              <PlainTh
                label="Buck success"
                hint="Bucks taken ÷ hunters, weighted toward recent seasons; does never count"
                align="right"
              />
            )}
            {columns.hunters &&
              header('last_hunters', 'Hunters', 'Hunters who checked in last season (DNR check-in results)')}
            {columns.harvest && header('last_harvest', 'Harvest', 'Animals taken last season')}
            {columns.success && header('last_success', 'Success', 'Last season: harvest ÷ hunters')}
            {columns.avg &&
              header(
                'avg_success',
                'Avg success',
                'Success over every earlier season, weighted toward recent ones; small hunts lean toward the typical rate',
              )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((entry) =>
            entry.kind === 'hunt' ? (
              <HuntRow key={entry.key} hunt={entry.hunt} columns={columns} />
            ) : (
              <ClusterRows key={entry.key} label={entry.cluster.label} hunts={entry.hunts} columns={columns} />
            ),
          )}
        </Table.Tbody>
      </Table>
    </Box>
  );
}

/** Whether the table is wider than its space (then it scrolls sideways), kept up to date as either resizes. */
function useTableOverflow(): {
  readonly wrapper: RefObject<HTMLDivElement | null>;
  readonly table: RefObject<HTMLTableElement | null>;
  readonly overflowing: boolean;
} {
  const wrapper = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const outer = wrapper.current;
    const inner = table.current;
    if (!outer || !inner) return;
    const check = (): void => {
      setOverflowing(inner.offsetWidth > outer.clientWidth + 1);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(outer);
    observer.observe(inner);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { wrapper, table, overflowing };
}

/** Which optional columns the table shows. */
interface Columns extends DataColumns {
  readonly canMark: boolean;
  readonly showDistance: boolean;
  readonly nearby: boolean;
  readonly dates: DateWindow;
  /** "Trophy bucks + success" is on. */
  readonly buckSuccess: boolean;
}

function BestBuckCell({ antlers }: { readonly antlers: HuntDto['antlers'] }): JSX.Element {
  if (!antlers) return <Table.Td>{NONE}</Table.Td>;
  return (
    <Table.Td>
      <Text span size="sm" style={{ whiteSpace: 'nowrap' }} title={spokenLabel(antlers)}>
        {tableLabel(antlers)}
      </Text>
      {isEstimateScore(antlers) && (
        <Text size="xs" c="dimmed">
          Estimate
        </Text>
      )}
      {antlers.county && (
        <Text size="xs" c="dimmed">
          County-wide: {countyLabel(antlers.county)}
        </Text>
      )}
    </Table.Td>
  );
}

/** Long names and county lists wrap at this width, so the columns to their right keep room. */
const WIDE_CELL = 230;

function LocationCell({ hunt, children }: { readonly hunt: HuntDto; readonly children?: ReactNode }): JSX.Element {
  return (
    <Table.Td>
      <Box maw={WIDE_CELL}>
        {hunt.public_land_id === null ? (
          <Text size="sm" fw={500}>
            {hunt.location_name}
          </Text>
        ) : (
          <AnchorLink
            {...areaPageLink(hunt.public_land_id, hunt.location_name)}
            search={{ season: hunt.season_start_year }}
            size="sm"
            fw={500}
          >
            {hunt.location_name}
          </AnchorLink>
        )}
        <Text size="xs" c="dimmed">
          {hunt.location_type}
          {hunt.counties.length > 0 && ` · ${hunt.counties.join(', ')}`}
        </Text>
        {children}
      </Box>
    </Table.Td>
  );
}

/** "Sep 12 – Oct 16, 2026", breaking only after the dash when the column is narrow; or "Dates not published". */
function DateCell({ hunt }: { readonly hunt: HuntDto }): JSX.Element {
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date);
  const [from, to] = dates?.split(' – ') ?? [];
  return (
    <Table.Td>
      {from === undefined ? (
        <Text span size="sm" c="dimmed" fs="italic">
          Dates not published
        </Text>
      ) : (
        <>
          <span style={{ whiteSpace: 'nowrap' }}>{to === undefined ? from : `${from} –`}</span>
          {to !== undefined && (
            <>
              {' '}
              <span style={{ whiteSpace: 'nowrap' }}>{to}</span>
            </>
          )}
        </>
      )}
    </Table.Td>
  );
}

/** The rut, nearby harvest and harvest history cells of one hunt. */
function DataCells({ hunt: h, columns }: { readonly hunt: HuntDto; readonly columns: Columns }): JSX.Element {
  return (
    <>
      {columns.showRut && (
        <Table.Td>
          <RutCell hunt={h} dates={columns.dates} />
        </Table.Td>
      )}
      {columns.nearby && (
        <Table.Td>{h.nearby_harvest ? <NearbyHarvestLine nearby={h.nearby_harvest} compact /> : NONE}</Table.Td>
      )}
      {columns.bestBuck && <BestBuckCell antlers={h.antlers} />}
      {columns.buckSuccess && (
        <Table.Td ta="right">{percentLabel(h.buck_history?.avg_success ?? null) ?? NONE}</Table.Td>
      )}
      {columns.hunters && <Table.Td ta="right">{h.last_hunters?.toLocaleString() ?? NONE}</Table.Td>}
      {columns.harvest && <Table.Td ta="right">{h.last_harvest?.toLocaleString() ?? NONE}</Table.Td>}
      {columns.success && (
        <Table.Td ta="right">
          {percentLabel(h.last_success) ?? NONE}
          {lastSeasonIsOlder(h) && (
            <Text size="xs" c="dimmed">
              {h.last_season}
            </Text>
          )}
        </Table.Td>
      )}
      {columns.avg && (
        <Table.Td ta="right">
          {h.avg_success === null ? (
            NONE
          ) : (
            <Tooltip label={averageHint(h)} withArrow>
              <Text span size="sm">
                {percentLabel(h.avg_success)}
              </Text>
            </Tooltip>
          )}
        </Table.Td>
      )}
    </>
  );
}

/** One hunt's row; `nested` is a cluster's species row (the place and dates are on the row above). */
function HuntRow({
  hunt: h,
  columns,
  nested = false,
}: {
  readonly hunt: HuntDto;
  readonly columns: Columns;
  readonly nested?: boolean;
}): JSX.Element {
  const marks = useMarkLookup();
  return (
    <Table.Tr>
      {columns.canMark && (
        <Table.Td>
          <MarkButton hunt={h} mark={marks.markOf(h.id)} />
        </Table.Td>
      )}
      {nested ? (
        <Table.Td>{columns.canMark && <FriendBubbles hunt={h} />}</Table.Td>
      ) : (
        <LocationCell hunt={h}>
          <LandChangeBadge change={h.land_change} />
          <NoticeBadges notices={h.notices} place={noticePlaceOf(h.location_type)} />
          {columns.canMark && <FriendBubbles hunt={h} />}
        </LocationCell>
      )}
      {columns.animal && <Table.Td pl={nested ? 'xl' : undefined}>{h.animal}</Table.Td>}
      <Table.Td>{weaponLabel(h.weapon_type)}</Table.Td>
      <DateCell hunt={h} />
      <Table.Td>
        <Box maw={WIDE_CELL}>
          <Group gap={4} wrap="nowrap" justify="space-between" align="flex-start">
            <Box flex={1}>
              <TagBadges tags={h.specifications} />
            </Box>
            <BookletButton hunt={h} />
          </Group>
          {h.hog_rule && (
            <Text size="xs" c="dimmed">
              {hogRuleLine(h.hog_rule)}
            </Text>
          )}
          {h.corps && (
            <Text size="xs" c="dimmed">
              {corpsLine(h.corps)}
            </Text>
          )}
        </Box>
      </Table.Td>
      {columns.showDistance && <Table.Td style={{ whiteSpace: 'nowrap' }}>{milesLabel(h.distance_miles)}</Table.Td>}
      <DataCells hunt={h} columns={columns} />
    </Table.Tr>
  );
}

/**
 * A cluster: one row with the group's animals ("Small game: Squirrel, Raccoon"), a Mark button for
 * them all and values only where every species has the same; it expands to a row per species.
 */
function ClusterRows({
  label,
  hunts,
  columns,
}: {
  readonly label: string;
  readonly hunts: readonly [HuntDto, ...HuntDto[]];
  readonly columns: Columns;
}): JSX.Element {
  const [opened, { toggle }] = useDisclosure(false);
  const first = hunts[0];
  const notices = hunts.find((h) => h.notices.length > 0)?.notices ?? [];
  const same = <T,>(pick: (h: HuntDto) => T | null): T | null => sharedValue(hunts, pick);
  const avg = same((h) => h.avg_success);
  const success = same((h) => h.last_success);
  return (
    <>
      <Table.Tr>
        {columns.canMark && (
          <Table.Td>
            <ClusterMarkButton hunts={hunts} title={clusterTitle(label, hunts)} />
          </Table.Td>
        )}
        <LocationCell hunt={first}>
          <LandChangeBadge change={first.land_change} />
          <NoticeBadges notices={notices} place={noticePlaceOf(first.location_type)} />
          {columns.canMark && <FriendBubbles hunts={hunts} />}
        </LocationCell>
        <Table.Td>
          <UnstyledButton onClick={toggle} aria-expanded={opened} fz="sm">
            <Group gap={4} wrap="nowrap" align="flex-start">
              <IconChevronRight
                size={14}
                aria-hidden
                style={{ marginTop: 3, flexShrink: 0, transform: opened ? 'rotate(90deg)' : undefined }}
              />
              <span>
                <Text span fw={600} size="sm">
                  {label}:
                </Text>{' '}
                {clusterAnimals(hunts)}
              </span>
            </Group>
          </UnstyledButton>
        </Table.Td>
        <Table.Td>{weaponLabel(first.weapon_type)}</Table.Td>
        <DateCell hunt={first} />
        <Table.Td>
          <TagBadges tags={first.specifications} />
        </Table.Td>
        {columns.showDistance && (
          <Table.Td style={{ whiteSpace: 'nowrap' }}>{milesLabel(first.distance_miles)}</Table.Td>
        )}
        {columns.showRut && <Table.Td>{NONE}</Table.Td>}
        {columns.nearby && <Table.Td>{NONE}</Table.Td>}
        {columns.bestBuck && <BestBuckCell antlers={first.antlers} />}
        {columns.buckSuccess && (
          <Table.Td ta="right">{percentLabel(same((h) => h.buck_history?.avg_success ?? null)) ?? NONE}</Table.Td>
        )}
        {columns.hunters && <Table.Td ta="right">{same((h) => h.last_hunters)?.toLocaleString() ?? NONE}</Table.Td>}
        {columns.harvest && <Table.Td ta="right">{same((h) => h.last_harvest)?.toLocaleString() ?? NONE}</Table.Td>}
        {columns.success && <Table.Td ta="right">{percentLabel(success) ?? NONE}</Table.Td>}
        {columns.avg && <Table.Td ta="right">{percentLabel(avg) ?? NONE}</Table.Td>}
      </Table.Tr>
      {opened && hunts.map((h) => <HuntRow key={h.id} hunt={h} columns={columns} nested />)}
    </>
  );
}

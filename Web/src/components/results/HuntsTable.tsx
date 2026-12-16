import { Box, Group, Table, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronRight } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { clusterAnimals, clusterTitle, sharedValue, type ResultEntry } from '../../search/clusters';
import { ClusterMarkButton } from '../marks/ClusterMarkButton';
import { TagBadges } from './TagBadges';
import { BookletButton } from '../booklet/BookletButton';
import { corpsLine } from '../../corps/corps';
import { hogRuleLine } from '../../hogs/hogs';
import { percentLabel } from '../../harvest/labels';
import { useMarkLookup } from '../../marks/useMarks';
import { dateLabel, milesLabel, weaponLabel } from '../../search/format';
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
import { SortableTh } from './SortableTh';

export interface HuntsTableProps {
  readonly hunts: readonly HuntDto[];
  /** The page as results (`resultEntries`): clusters show as one row that expands. Default: `hunts`. */
  readonly entries?: readonly ResultEntry[];
  readonly sort: readonly SortRule[];
  readonly showDistance: boolean;
  /** The Rut column (the public-land side: statewide hunts have no area to place in the rut). */
  readonly showRut: boolean;
  /** The harvest-nearby column (`nearbyColumn`: the public-land side with Bear or Turkey picked), or null. */
  readonly nearby: NearbyColumn | null;
  /** The search's dates, which the Rut column describes (or the user's Going days). */
  readonly dates: DateWindow;
  /** Header click: sort by that column (toggling direction if it's already first). */
  readonly onSort: (key: SortKey) => void;
}

const NONE = '—';

/**
 * Desktop results. Headers sort; the first sort key shows its direction. The last four columns are
 * the previous season's check-in results and a weighted average success rate (`harvest.ts`).
 * Signed in, a first column shows and changes the user's mark on each hunt.
 */
export function HuntsTable({
  hunts,
  entries,
  sort,
  showDistance,
  showRut,
  nearby,
  dates,
  onSort,
}: HuntsTableProps): JSX.Element {
  const primary = sort[0];
  const marks = useMarkLookup();
  const columns: Columns = { canMark: marks.canMark, showDistance, showRut, nearby: nearby !== null, dates };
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
    <Table.ScrollContainer minWidth={1100}>
      <Table striped highlightOnHover stickyHeader verticalSpacing="xs" fz="sm">
        <Table.Thead>
          <Table.Tr>
            {marks.canMark && <Table.Th w={1}>Mark</Table.Th>}
            {header('location_name', 'Location')}
            {header('animal', 'Animal')}
            {header('weapon', 'Weapon')}
            {header('start_date', 'Start')}
            {header('end_date', 'End')}
            {header('specifications', 'Specifications')}
            {showDistance && header('distance', 'Distance')}
            {showRut &&
              header('rut', 'Rut', 'Deer rut stage in the area on your dates; sorts by the earliest peak week')}
            {nearby && header('nearby_harvest', nearby.label, nearby.hint)}
            {header('last_hunters', 'Hunters', 'Hunters who checked in last season (DNR check-in results)')}
            {header('last_harvest', 'Harvest', 'Animals taken last season')}
            {header('last_success', 'Success', 'Last season: harvest ÷ hunters')}
            {header(
              'avg_success',
              'Avg success',
              'Success over every earlier season, weighted toward recent ones; small hunts lean toward the typical rate',
            )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(entries ?? hunts.map((hunt): ResultEntry => ({ kind: 'hunt', key: `h${String(hunt.id)}`, hunt }))).map(
            (entry) =>
              entry.kind === 'hunt' ? (
                <HuntRow key={entry.key} hunt={entry.hunt} columns={columns} />
              ) : (
                <ClusterRows key={entry.key} label={entry.cluster.label} hunts={entry.hunts} columns={columns} />
              ),
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

/** Which optional columns the table shows. */
interface Columns {
  readonly canMark: boolean;
  readonly showDistance: boolean;
  readonly showRut: boolean;
  readonly nearby: boolean;
  readonly dates: DateWindow;
}

function LocationCell({ hunt, children }: { readonly hunt: HuntDto; readonly children?: ReactNode }): JSX.Element {
  return (
    <Table.Td>
      {hunt.public_land_id === null ? (
        <Text size="sm" fw={500}>
          {hunt.location_name}
        </Text>
      ) : (
        <AnchorLink
          to="/area/$publicLandId"
          params={{ publicLandId: String(hunt.public_land_id) }}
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
    </Table.Td>
  );
}

function DateCells({ hunt }: { readonly hunt: HuntDto }): JSX.Element {
  return hunt.start_date === null || hunt.end_date === null ? (
    <Table.Td colSpan={2}>
      <Text span size="sm" c="dimmed" fs="italic">
        Dates not published
      </Text>
    </Table.Td>
  ) : (
    <>
      <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(hunt.start_date)}</Table.Td>
      <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(hunt.end_date)}</Table.Td>
    </>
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
      <Table.Td ta="right">{h.last_hunters?.toLocaleString() ?? NONE}</Table.Td>
      <Table.Td ta="right">{h.last_harvest?.toLocaleString() ?? NONE}</Table.Td>
      <Table.Td ta="right">
        {percentLabel(h.last_success) ?? NONE}
        {lastSeasonIsOlder(h) && (
          <Text size="xs" c="dimmed">
            {h.last_season}
          </Text>
        )}
      </Table.Td>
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
      <Table.Td pl={nested ? 'xl' : undefined}>{h.animal}</Table.Td>
      <Table.Td>{weaponLabel(h.weapon_type)}</Table.Td>
      <DateCells hunt={h} />
      <Table.Td>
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
        <DateCells hunt={first} />
        <Table.Td>
          <TagBadges tags={first.specifications} />
        </Table.Td>
        {columns.showDistance && (
          <Table.Td style={{ whiteSpace: 'nowrap' }}>{milesLabel(first.distance_miles)}</Table.Td>
        )}
        {columns.showRut && <Table.Td>{NONE}</Table.Td>}
        {columns.nearby && <Table.Td>{NONE}</Table.Td>}
        <Table.Td ta="right">{same((h) => h.last_hunters)?.toLocaleString() ?? NONE}</Table.Td>
        <Table.Td ta="right">{same((h) => h.last_harvest)?.toLocaleString() ?? NONE}</Table.Td>
        <Table.Td ta="right">{percentLabel(success) ?? NONE}</Table.Td>
        <Table.Td ta="right">{percentLabel(avg) ?? NONE}</Table.Td>
      </Table.Tr>
      {opened && hunts.map((h) => <HuntRow key={h.id} hunt={h} columns={columns} nested />)}
    </>
  );
}

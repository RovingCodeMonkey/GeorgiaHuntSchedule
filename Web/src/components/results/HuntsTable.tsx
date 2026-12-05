import { Badge, Group, Table, Text, Tooltip } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { percentLabel } from '../../harvest/labels';
import { useMarkLookup } from '../../marks/useMarks';
import { dateLabel, milesLabel } from '../../search/format';
import type { SortKey } from '../../search/schema';
import type { SortRule } from '../../search/sort';
import { AnchorLink } from '../AnchorLink';
import { FriendBubbles } from '../friends/FriendBubbles';
import { NoticeBadges } from '../notices/NoticeBadges';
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
  sort,
  showDistance,
  showRut,
  nearby,
  dates,
  onSort,
}: HuntsTableProps): JSX.Element {
  const primary = sort[0];
  const marks = useMarkLookup();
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
          {hunts.map((h) => (
            <Table.Tr key={h.id}>
              {marks.canMark && (
                <Table.Td>
                  <MarkButton hunt={h} mark={marks.markOf(h.id)} />
                </Table.Td>
              )}
              <Table.Td>
                {h.public_land_id === null ? (
                  <Text size="sm" fw={500}>
                    {h.location_name}
                  </Text>
                ) : (
                  <AnchorLink
                    to="/area/$publicLandId"
                    params={{ publicLandId: String(h.public_land_id) }}
                    search={{ season: h.season_start_year }}
                    size="sm"
                    fw={500}
                  >
                    {h.location_name}
                  </AnchorLink>
                )}
                <Text size="xs" c="dimmed">
                  {h.location_type}
                  {h.counties.length > 0 && ` · ${h.counties.join(', ')}`}
                </Text>
                <NoticeBadges notices={h.notices} place={noticePlaceOf(h.location_type)} />
                {marks.canMark && <FriendBubbles hunt={h} />}
              </Table.Td>
              <Table.Td>{h.animal}</Table.Td>
              <Table.Td>{h.weapon_type}</Table.Td>
              {h.start_date === null || h.end_date === null ? (
                <Table.Td colSpan={2}>
                  <Text span size="sm" c="dimmed" fs="italic">
                    Dates not published
                  </Text>
                </Table.Td>
              ) : (
                <>
                  <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(h.start_date)}</Table.Td>
                  <Table.Td style={{ whiteSpace: 'nowrap' }}>{dateLabel(h.end_date)}</Table.Td>
                </>
              )}
              <Table.Td>
                <Group gap={4}>
                  {h.specifications.map((s) => (
                    <Badge key={s} size="xs" variant="outline" color="gray">
                      {s}
                    </Badge>
                  ))}
                </Group>
              </Table.Td>
              {showDistance && <Table.Td style={{ whiteSpace: 'nowrap' }}>{milesLabel(h.distance_miles)}</Table.Td>}
              {showRut && (
                <Table.Td>
                  <RutCell hunt={h} dates={dates} />
                </Table.Td>
              )}
              {nearby && (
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
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

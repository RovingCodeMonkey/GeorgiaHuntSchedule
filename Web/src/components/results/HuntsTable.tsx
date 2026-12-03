import { Badge, Group, Table, Text, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { dateLabel, milesLabel } from '../../search/format';
import type { SortKey } from '../../search/schema';
import type { SortRule } from '../../search/sort';
import classes from './HuntsTable.module.css';

export interface HuntsTableProps {
  readonly hunts: readonly HuntDto[];
  readonly sort: readonly SortRule[];
  readonly showDistance: boolean;
  /** Header click: sort by that column (toggling direction if it's already first). */
  readonly onSort: (key: SortKey) => void;
}

/** Desktop results. Headers sort; the first sort key shows its direction. */
export function HuntsTable({ hunts, sort, showDistance, onSort }: HuntsTableProps): JSX.Element {
  const primary = sort[0];
  const header = (key: SortKey, label: string): ReactNode => (
    <Table.Th>
      <UnstyledButton
        className={classes.sortButton}
        onClick={() => {
          onSort(key);
        }}
      >
        <Group gap={4} wrap="nowrap">
          <Text fw={600} size="sm">
            {label}
          </Text>
          {primary?.key === key ? (
            primary.descending ? (
              <IconArrowDown size={14} />
            ) : (
              <IconArrowUp size={14} />
            )
          ) : (
            <IconSelector size={14} opacity={0.4} />
          )}
        </Group>
      </UnstyledButton>
    </Table.Th>
  );

  return (
    <Table.ScrollContainer minWidth={860}>
      <Table striped highlightOnHover stickyHeader verticalSpacing="xs" fz="sm">
        <Table.Thead>
          <Table.Tr>
            {header('location_name', 'Location')}
            {header('animal', 'Animal')}
            {header('weapon', 'Weapon')}
            {header('start_date', 'Start')}
            {header('end_date', 'End')}
            {header('specifications', 'Specifications')}
            {showDistance && header('distance', 'Distance')}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {hunts.map((h) => (
            <Table.Tr key={h.id}>
              <Table.Td>
                <Text size="sm" fw={500}>
                  {h.location_name}
                </Text>
                <Text size="xs" c="dimmed">
                  {h.location_type}
                  {h.counties.length > 0 && ` · ${h.counties.join(', ')}`}
                </Text>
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
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

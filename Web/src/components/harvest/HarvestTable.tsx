import { Badge, Group, Stack, Table, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { harvestDates, huntLabel } from '../../harvest/labels';
import { huntsHere } from '../../harvest/links';
import { placeName, successOf } from '../../harvest/rows';
import type { HarvestAnimal, HarvestSort, HarvestSortKey } from '../../harvest/schema';
import { colorFor } from '../../map/layers';
import { AnchorLink } from '../AnchorLink';
import classes from '../results/HuntsTable.module.css';
import { SuccessCell } from './SuccessCell';

export interface HarvestTableProps {
  readonly rows: readonly HarvestStatDto[];
  readonly animal: HarvestAnimal;
  readonly sort: HarvestSort;
  /** Header click: sort by that column (toggling direction if it's already the sort). */
  readonly onSort: (key: HarvestSortKey) => void;
  /** True when we have that season's booklet, so a row with no hunts is worth marking. */
  readonly hasBooklet: boolean;
}

/**
 * Desktop harvest results, one row per DNR statistic, as reported. Deer show bucks, does and the
 * total; bears only the total (DNR doesn't split them).
 */
export function HarvestTable({ rows, animal, sort, onSort, hasBooklet }: HarvestTableProps): JSX.Element {
  const deer = animal === 'Deer';
  const header = (key: HarvestSortKey, label: string, hint?: string, right = false): ReactNode => (
    <Table.Th
      aria-sort={sort.key === key ? (sort.descending ? 'descending' : 'ascending') : undefined}
      ta={right ? 'right' : undefined}
    >
      <Tooltip label={hint} disabled={!hint} withArrow multiline maw={260}>
        <UnstyledButton
          className={classes.sortButton}
          onClick={() => {
            onSort(key);
          }}
        >
          <Group gap={4} wrap="nowrap" justify={right ? 'flex-end' : undefined}>
            <Text fw={600} size="sm">
              {label}
            </Text>
            {sort.key === key ? (
              sort.descending ? (
                <IconArrowDown size={14} />
              ) : (
                <IconArrowUp size={14} />
              )
            ) : (
              <IconSelector size={14} opacity={0.4} />
            )}
          </Group>
        </UnstyledButton>
      </Tooltip>
    </Table.Th>
  );
  const plain = (label: string): ReactNode => (
    <Table.Th ta="right">
      <Text fw={600} size="sm">
        {label}
      </Text>
    </Table.Th>
  );

  return (
    <Table.ScrollContainer minWidth={deer ? 960 : 800}>
      <Table striped highlightOnHover stickyHeader verticalSpacing="xs" fz="sm">
        <Table.Thead>
          <Table.Tr>
            {header('area', 'Area')}
            <Table.Th>
              <Text fw={600} size="sm">
                Hunt
              </Text>
            </Table.Th>
            {header('dates', 'Dates')}
            {header('hunters', 'Hunters', 'Hunter check-ins: one person in three hunts counts three times', true)}
            {deer && plain('Bucks')}
            {deer && plain('Does')}
            {header('total', deer ? 'Total' : 'Bears', undefined, true)}
            {header('success', 'Success', 'Harvest ÷ hunters, as DNR reported it', true)}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.id}>
              <Table.Td>
                <Stack gap={2}>
                  <Group gap={6} wrap="nowrap">
                    <Text size="sm" fw={500}>
                      {placeName(r)}
                    </Text>
                    {r.locationType && (
                      <Badge size="xs" variant="light" color={colorFor(r.locationType)} style={{ flexShrink: 0 }}>
                        {r.locationType}
                      </Badge>
                    )}
                  </Group>
                  <AnchorLink to="/" search={huntsHere(r)} size="xs">
                    Hunts here this year
                  </AnchorLink>
                </Stack>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{huntLabel(r)}</Text>
                <Text size="xs" c="dimmed">
                  DNR: {r.sourceHunt}
                </Text>
                {hasBooklet && r.huntIds.length === 0 && (
                  <Text size="xs" c="dimmed" fs="italic">
                    Not in our booklet
                  </Text>
                )}
              </Table.Td>
              <Table.Td style={{ whiteSpace: 'nowrap' }}>
                <Text size="sm" c={r.startDate === null ? 'dimmed' : undefined}>
                  {harvestDates(r)}
                </Text>
              </Table.Td>
              <Table.Td ta="right">{r.hunterNumber.toLocaleString()}</Table.Td>
              {deer && <Table.Td ta="right">{r.harvestedMale?.toLocaleString() ?? '—'}</Table.Td>}
              {deer && <Table.Td ta="right">{r.harvestedFemale?.toLocaleString() ?? '—'}</Table.Td>}
              <Table.Td ta="right">{r.harvestedTotal.toLocaleString()}</Table.Td>
              <Table.Td>
                <SuccessCell rate={successOf(r)} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

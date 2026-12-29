import { Badge, Group, Stack, Table, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { placeName } from '../../harvest/rows';
import type { HarvestAnimal, HarvestSort, HarvestSortKey } from '../../harvest/schema';
import { typeBadgeProps } from '../../map/typeBadge';
import { columnSort } from '../results/columnSort';
import { PlainTh, SortableTh } from '../results/SortableTh';
import { HarvestRowCells } from './HarvestRowCells';
import { PlaceLink } from './PlaceLink';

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
    <SortableTh
      label={label}
      hint={hint}
      align={right ? 'right' : 'left'}
      sorted={columnSort(sort.key, sort.descending, key)}
      onSort={() => {
        onSort(key);
      }}
    />
  );

  return (
    // Fits beside the filters from the width where they stand beside it (1200 px).
    <Table.ScrollContainer type="native" tabIndex={0} minWidth={deer ? 820 : 700}>
      <Table striped highlightOnHover stickyHeader verticalSpacing="xs" fz="sm">
        <Table.Thead>
          <Table.Tr>
            {header('area', 'Area')}
            <PlainTh label="Hunt" />
            {header('dates', 'Dates')}
            {header('hunters', 'Hunters', 'Hunter check-ins: one person in three hunts counts three times', true)}
            {deer && <PlainTh label="Bucks" align="right" />}
            {deer && <PlainTh label="Does" align="right" />}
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
                      <Badge size="xs" {...typeBadgeProps(r.locationType)} style={{ flexShrink: 0 }}>
                        {r.locationType}
                      </Badge>
                    )}
                  </Group>
                  <PlaceLink row={r} />
                </Stack>
              </Table.Td>
              <HarvestRowCells row={r} deer={deer} notInBooklet={hasBooklet && r.huntIds.length === 0} />
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

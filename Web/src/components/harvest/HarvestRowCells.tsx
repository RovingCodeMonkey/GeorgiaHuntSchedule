import { Table, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { harvestDates, huntLabel } from '../../harvest/labels';
import { successOf } from '../../harvest/rows';
import { SuccessCell } from './SuccessCell';

/**
 * One DNR statistic's cells after its place: hunt, dates, hunters, bucks and does (deer only),
 * total, success. The harvest table and the area page's latest season share them.
 */
export function HarvestRowCells({
  row,
  deer,
  notInBooklet = false,
}: {
  readonly row: HarvestStatDto;
  /** Deer split the harvest into bucks and does; bears have only a total. */
  readonly deer: boolean;
  /** Mark a statistic that matched none of our booklet's hunts. */
  readonly notInBooklet?: boolean;
}): JSX.Element {
  const label = huntLabel(row);
  return (
    <>
      <Table.Td>
        {label && <Text size="sm">{label}</Text>}
        <Text size="xs" c="dimmed">
          DNR: {row.sourceHunt}
        </Text>
        {notInBooklet && (
          <Text size="xs" c="dimmed" fs="italic">
            Not in our booklet
          </Text>
        )}
      </Table.Td>
      <Table.Td style={{ whiteSpace: 'nowrap' }}>
        <Text size="sm" c={row.startDate === null ? 'dimmed' : undefined}>
          {harvestDates(row)}
        </Text>
      </Table.Td>
      <Table.Td ta="right">{row.hunterNumber.toLocaleString()}</Table.Td>
      {deer && <Table.Td ta="right">{row.harvestedMale?.toLocaleString() ?? '—'}</Table.Td>}
      {deer && <Table.Td ta="right">{row.harvestedFemale?.toLocaleString() ?? '—'}</Table.Td>}
      <Table.Td ta="right">{row.harvestedTotal.toLocaleString()}</Table.Td>
      <Table.Td>
        <SuccessCell rate={successOf(row)} />
      </Table.Td>
    </>
  );
}

import { Group, Table, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconSelector } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { ColumnSort } from './columnSort';
import classes from './SortableTh.module.css';

/**
 * A table header that sorts its column when clicked: an arrow shows the direction when the column
 * is the sort, and `aria-sort` tells screen readers the same. `hint` adds a tooltip.
 */
export function SortableTh({
  label,
  sorted,
  onSort,
  hint,
  align = 'left',
}: {
  readonly label: string;
  readonly sorted: ColumnSort;
  readonly onSort: () => void;
  readonly hint?: string | undefined;
  readonly align?: 'left' | 'right';
}): JSX.Element {
  const right = align === 'right';
  return (
    <Table.Th aria-sort={sorted ?? undefined} ta={right ? 'right' : undefined}>
      <Tooltip label={hint} disabled={!hint} withArrow multiline maw={260}>
        <UnstyledButton className={classes.sortButton} onClick={onSort}>
          {/* The arrow drops under the label only when the column is squeezed. */}
          <Group gap={4} style={{ rowGap: 0 }} justify={right ? 'flex-end' : undefined}>
            <Text fw={600} size="sm">
              {label}
            </Text>
            {sorted === 'descending' ? (
              <IconArrowDown size={14} />
            ) : sorted === 'ascending' ? (
              <IconArrowUp size={14} />
            ) : (
              <IconSelector size={14} opacity={0.4} />
            )}
          </Group>
        </UnstyledButton>
      </Tooltip>
    </Table.Th>
  );
}

/** A header that doesn't sort, styled like the sortable ones. */
export function PlainTh({
  label,
  align = 'left',
}: {
  readonly label: string;
  readonly align?: 'left' | 'right';
}): JSX.Element {
  return (
    <Table.Th ta={align === 'right' ? 'right' : undefined}>
      <Text fw={600} size="sm">
        {label}
      </Text>
    </Table.Th>
  );
}

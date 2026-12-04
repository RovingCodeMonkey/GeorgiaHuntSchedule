import { Button, Pill, SegmentedControl, Stack, Text } from '@mantine/core';
import { IconBookmark } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import { HUNT_FILTER_OPTIONS, huntFilterLabel } from '../../marks/marks';
import { useHuntFilter, useSetHuntFilter } from '../../marks/useMarks';

/** The account's "Show hunts" choice (All, Interested, Going, Both), saved on every change. */
export function ShowHuntsControl(): JSX.Element {
  const filter = useHuntFilter();
  const setFilter = useSetHuntFilter();
  const labelId = useId();
  return (
    <Stack gap={4}>
      <Text id={labelId} size="xs" fw={600} c="dimmed">
        Show hunts
      </Text>
      <SegmentedControl
        size="xs"
        fullWidth
        aria-labelledby={labelId}
        value={filter}
        data={HUNT_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        onChange={(value) => {
          const next = HUNT_FILTER_OPTIONS.find((o) => o.value === value)?.value;
          if (next && next !== filter) void setFilter(next);
        }}
      />
    </Stack>
  );
}

/** The removable chip for the account's choice while it isn't All; nothing otherwise. */
export function MarkedChip(): JSX.Element | null {
  const filter = useHuntFilter();
  const setFilter = useSetHuntFilter();
  const label = huntFilterLabel(filter);
  if (!label) return null;
  return (
    <Pill
      size="md"
      withRemoveButton
      onRemove={() => void setFilter('all')}
      // Mantine hides a pill's remove button from keyboards and screen readers; this one is the
      // only way back to all hunts outside the account menu, so it stays reachable.
      removeButtonProps={{ 'aria-label': 'Show all hunts', 'aria-hidden': false, tabIndex: 0 }}
    >
      <IconBookmark size={12} aria-hidden style={{ marginRight: 4, verticalAlign: '-1px' }} />
      Only {label.toLowerCase()}
    </Pill>
  );
}

/** "Show all hunts", for empty states and notes while the choice isn't All. */
export function ShowAllHuntsButton(): JSX.Element | null {
  const filter = useHuntFilter();
  const setFilter = useSetHuntFilter();
  if (filter === 'all') return null;
  return (
    <Button size="compact-sm" variant="light" onClick={() => void setFilter('all')}>
      Show all hunts
    </Button>
  );
}

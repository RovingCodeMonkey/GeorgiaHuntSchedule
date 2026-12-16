import { Button, CloseButton, Group, Pill } from '@mantine/core';
import type { JSX } from 'react';
import { isDefaultShow } from '../../marks/marks';
import { useShowMarks } from '../../marks/useMarks';
import { MarkedChip } from '../marks/ShowMarks';
import { areaValues, fromAreaValues, type HarvestOptions } from '../../harvest/rows';
import type { HarvestState } from '../../harvest/schema';
import { seasonLabelShort } from '../../search/format';

interface Chip {
  readonly key: string;
  readonly label: string;
  readonly remove: () => void;
}

/** Every active harvest filter as a removable chip, plus "Clear all". */
export function HarvestChips({
  state,
  options,
  update,
  onClearAll,
}: {
  readonly state: HarvestState;
  readonly options: HarvestOptions | undefined;
  readonly update: (patch: Partial<HarvestState>) => void;
  readonly onClearAll: () => void;
}): JSX.Element | null {
  const chips: Chip[] = [];
  for (const weapon of state.weapon ?? []) {
    chips.push({
      key: `weapon:${weapon}`,
      label: weapon,
      remove: () => {
        update({ weapon: (state.weapon ?? []).filter((w) => w !== weapon) });
      },
    });
  }
  const areaLabels = new Map((options?.areas ?? []).map((a) => [a.value, a.label]));
  const areas = areaValues(state);
  for (const area of areas) {
    chips.push({
      key: area,
      label: areaLabels.get(area) ?? (area.startsWith('name:') ? area.slice(5) : 'Selected area'),
      remove: () => {
        update(fromAreaValues(areas.filter((a) => a !== area)));
      },
    });
  }
  for (const type of state.hunt_type ?? []) {
    chips.push({
      key: `type:${type}`,
      label: type,
      remove: () => {
        update({ hunt_type: (state.hunt_type ?? []).filter((t) => t !== type) });
      },
    });
  }
  if (state.compare !== undefined) {
    chips.push({
      key: 'compare',
      label: `Compared with ${seasonLabelShort(state.compare)}`,
      remove: () => {
        update({ compare: undefined });
      },
    });
  }
  // The account's "My marks" choice gets a chip too; "Clear all" leaves it (it isn't in the URL).
  const markedOnly = !isDefaultShow(useShowMarks());
  if (chips.length === 0 && !markedOnly) return null;

  return (
    <Group gap={6} role="group" aria-label="Active filters">
      <MarkedChip />
      {chips.map((chip) => (
        <Pill
          key={chip.key}
          size="md"
          withRemoveButton
          onRemove={chip.remove}
          removeButtonProps={{ 'aria-label': `Remove ${chip.label}`, 'aria-hidden': false, tabIndex: 0 }}
        >
          {chip.label}
        </Pill>
      ))}
      {chips.length > 0 && (
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          onClick={onClearAll}
          rightSection={<CloseButton component="span" size="xs" />}
        >
          Clear all
        </Button>
      )}
    </Group>
  );
}

import { Chip, Group, Stack, Text } from '@mantine/core';
import { useId, type JSX } from 'react';
import type { SpecificChip } from '../../search/specifics';

export interface HuntSpecificsFilterProps {
  /** The chips the year and side have; deer-only ones only with Deer (`visibleSpecifics`). */
  readonly chips: readonly SpecificChip[];
  readonly value: readonly string[] | undefined;
  readonly onChange: (tags: string[]) => void;
  /** Animals other than Deer are searched too: a deer-only pick then keeps deer hunts only. */
  readonly otherAnimals: boolean;
}

/** "Hunt specifics": hunts must have every picked one (Bonus, Buck only, Dog hunting…). */
export function HuntSpecificsFilter({
  chips,
  value,
  onChange,
  otherAnimals,
}: HuntSpecificsFilterProps): JSX.Element | null {
  const labelId = useId();
  if (chips.length === 0) return null;
  const picked = value ?? [];
  const deerPicked = chips.some((c) => c.deerOnly && picked.includes(c.tag));
  return (
    <Stack gap={6} role="group" aria-labelledby={labelId}>
      <Text id={labelId} size="sm" fw={500}>
        Hunt specifics
      </Text>
      <Chip.Group
        multiple
        value={[...picked]}
        onChange={(next) => {
          // In the chips' order, whatever order they were tapped in.
          onChange(chips.map((c) => c.tag).filter((t) => next.includes(t)));
        }}
      >
        <Group gap={6}>
          {chips.map((c) => (
            <Chip key={c.tag} value={c.tag} size="sm" variant="outline">
              {c.label}
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      <Text size="xs" c="dimmed">
        Hunts must have every one picked.
        {otherAnimals && deerPicked && ' Only deer hunts are shown while a deer choice is picked.'}
      </Text>
    </Stack>
  );
}

import { Chip, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { useId, type JSX } from 'react';
import { SPECIALTY_HELP, SPECIALTY_MODE_HELP, type SpecialtyChip } from '../../search/specifics';
import { HuntTagIcon } from './HuntTagIcon';

export interface SpecialtyFilterProps {
  /** The chips the year and side have (`visibleSpecialty`). */
  readonly chips: readonly SpecialtyChip[];
  readonly value: readonly string[] | undefined;
  /** Removing the last kind drops "Only these" too (the caller's update does). */
  readonly onChange: (tags: string[]) => void;
  /** "Only these": the picked kinds without the regular hunts. */
  readonly only: boolean;
  readonly onOnlyChange: (only: boolean) => void;
  readonly hideLabel?: boolean;
}

const MODES = [
  { value: 'also', label: 'With regular hunts' },
  { value: 'only', label: 'Only these' },
];

/**
 * "Specialty hunts": quota, youth, other specialty, mobility-impaired, veteran and Hunt & Learn hunts
 * are left out of the search unless picked here. Once a kind is picked, a switch says whether its
 * hunts (any of them) join the regular ones or replace them.
 */
export function SpecialtyFilter({
  chips,
  value,
  onChange,
  only,
  onOnlyChange,
  hideLabel = false,
}: SpecialtyFilterProps): JSX.Element | null {
  const labelId = useId();
  if (chips.length === 0) return null;
  const picked = value ?? [];
  return (
    <Stack
      gap={6}
      role="group"
      aria-labelledby={hideLabel ? undefined : labelId}
      aria-label={hideLabel ? 'Specialty hunts' : undefined}
    >
      {!hideLabel && (
        <Text id={labelId} size="sm" fw={500}>
          Specialty hunts
        </Text>
      )}
      <Chip.Group
        multiple
        value={[...picked]}
        onChange={(next) => {
          onChange(chips.map((c) => c.tag).filter((t) => next.includes(t)));
        }}
      >
        <Group gap={6}>
          {chips.map((c) => (
            <Chip key={c.tag} value={c.tag} size="sm" variant="outline" color={c.color}>
              <Group gap={6} wrap="nowrap" component="span">
                <HuntTagIcon tag={c.tag} size={16} />
                {c.filterLabel ?? c.label}
              </Group>
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      {picked.length > 0 && (
        <SegmentedControl
          fullWidth
          size="xs"
          aria-label="Show the kinds picked"
          data={MODES}
          value={only ? 'only' : 'also'}
          onChange={(mode) => {
            onOnlyChange(mode === 'only');
          }}
        />
      )}
      <Text size="xs" c="dimmed">
        {picked.length === 0 ? SPECIALTY_HELP : SPECIALTY_MODE_HELP[only ? 'only' : 'also']}
      </Text>
    </Stack>
  );
}

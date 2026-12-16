import { Chip, Group, Stack, Text } from '@mantine/core';
import { useId, type JSX } from 'react';
import { SPECIALTY_HELP, type SpecialtyChip } from '../../search/specifics';
import { HuntTagIcon } from './HuntTagIcon';

export interface SpecialtyFilterProps {
  /** The chips the year and side have (`visibleSpecialty`). */
  readonly chips: readonly SpecialtyChip[];
  readonly value: readonly string[] | undefined;
  readonly onChange: (tags: string[]) => void;
  readonly hideLabel?: boolean;
}

/**
 * "Specialty": quota, youth, specialty, mobility-impaired, veteran and Hunt & Learn hunts are left
 * out of the search unless picked here; each pick adds its hunts (any of them) to the regular ones.
 */
export function SpecialtyFilter({ chips, value, onChange, hideLabel = false }: SpecialtyFilterProps): JSX.Element | null {
  const labelId = useId();
  if (chips.length === 0) return null;
  return (
    <Stack
      gap={6}
      role="group"
      aria-labelledby={hideLabel ? undefined : labelId}
      aria-label={hideLabel ? 'Specialty' : undefined}
    >
      {!hideLabel && (
        <Text id={labelId} size="sm" fw={500}>
          Specialty
        </Text>
      )}
      <Chip.Group
        multiple
        value={[...(value ?? [])]}
        onChange={(next) => {
          onChange(chips.map((c) => c.tag).filter((t) => next.includes(t)));
        }}
      >
        <Group gap={6}>
          {chips.map((c) => (
            <Chip key={c.tag} value={c.tag} size="sm" variant="outline" color={c.color}>
              <Group gap={6} wrap="nowrap" component="span">
                <HuntTagIcon tag={c.tag} size={16} />
                {c.label}
              </Group>
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      <Text size="xs" c="dimmed">
        {SPECIALTY_HELP}
      </Text>
    </Stack>
  );
}

import { Anchor, Chip, Group, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useId, type JSX } from 'react';
import { RUT_STAGES, type RutStageKey } from '../../rut/rut';
import { AboutRutModal } from './AboutRutModal';
import { RutSwatch } from './RutTags';

export interface RutFilterProps {
  readonly value: readonly RutStageKey[] | undefined;
  readonly onChange: (stages: RutStageKey[]) => void;
  /** Other animals are picked too: picking a stage then shows deer hunts only. */
  readonly otherAnimals: boolean;
  /** Inside a section whose line names it: no heading of its own. */
  readonly hideLabel?: boolean;
}

/**
 * The "Deer rut" filter: five stage chips, each a swatch and its name. Rendered only while Deer is
 * in the Animal filter on the public-land side (the page decides).
 */
export function RutFilter({ value, onChange, otherAnimals, hideLabel = false }: RutFilterProps): JSX.Element {
  const [about, { open, close }] = useDisclosure(false);
  const labelId = useId();
  const picked = value ?? [];

  return (
    <Stack
      gap={6}
      role="group"
      aria-labelledby={hideLabel ? undefined : labelId}
      aria-label={hideLabel ? 'Deer rut' : undefined}
    >
      {!hideLabel && (
        <Text id={labelId} size="sm" fw={500}>
          Deer rut
        </Text>
      )}
      <Chip.Group
        multiple
        value={[...picked]}
        onChange={(next) => {
          // Keep the stages' own order, whatever order they were tapped in.
          onChange(RUT_STAGES.map((s) => s.key).filter((k) => next.includes(k)));
        }}
      >
        <Group gap={6}>
          {RUT_STAGES.map((s) => (
            <Chip key={s.key} value={s.key} size="sm" variant="outline">
              <Group gap={6} wrap="nowrap" component="span">
                <RutSwatch stage={s.key} />
                {s.label}
              </Group>
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      <Text size="xs" c="dimmed">
        Hunts open during a picked stage in any part of their area, on your dates. Stage dates are estimates from each
        county&apos;s peak week on DNR&apos;s rut map.
        {otherAnimals && picked.length > 0 && ' Only deer hunts are shown while a rut stage is picked.'}{' '}
        <Anchor component="button" type="button" size="xs" onClick={open}>
          About the rut map
        </Anchor>
      </Text>
      <AboutRutModal opened={about} onClose={close} />
    </Stack>
  );
}

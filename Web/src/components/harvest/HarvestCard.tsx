import { Badge, Card, Group, Stack, Text } from '@mantine/core';
import { IconCalendarEvent, IconTarget } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { bucksDoesLabel, gameNoun, harvestDates, huntLabel } from '../../harvest/labels';
import { placeName, successOf } from '../../harvest/rows';
import type { HarvestAnimal } from '../../harvest/schema';
import { colorFor } from '../../map/layers';
import { countLabel } from '../../search/format';
import { PlaceLink } from './PlaceLink';
import { SuccessCell } from './SuccessCell';

/** One DNR statistic on phones and tablets: place, hunt, dates, then the figures. */
export function HarvestCard({
  row,
  animal,
  hasBooklet,
}: {
  readonly row: HarvestStatDto;
  readonly animal: HarvestAnimal;
  readonly hasBooklet: boolean;
}): JSX.Element {
  const split = animal === 'Deer' ? bucksDoesLabel(row.harvestedMale, row.harvestedFemale) : null;
  const label = huntLabel(row);
  const figures = `${row.harvestedTotal.toLocaleString()} ${gameNoun(animal, row.harvestedTotal)}${split ? ` (${split})` : ''}`;

  return (
    <Card withBorder padding="sm" radius="md">
      <Stack gap={6}>
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <Text fw={600} size="sm" lh={1.3}>
            {placeName(row)}
          </Text>
          {row.locationType && (
            <Badge size="sm" color={colorFor(row.locationType)} variant="light" style={{ flexShrink: 0 }}>
              {row.locationType}
            </Badge>
          )}
        </Group>
        <Group gap={4} wrap="nowrap" align="flex-start">
          <IconTarget size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            {label && <Text size="sm">{label}</Text>}
            <Text size="xs" c="dimmed">
              DNR: {row.sourceHunt}
            </Text>
          </div>
        </Group>
        <Group gap={4}>
          <IconCalendarEvent size={15} aria-hidden />
          <Text size="sm" c={row.startDate === null ? 'dimmed' : undefined}>
            {harvestDates(row)}
          </Text>
        </Group>
        <Group justify="space-between" align="flex-end" wrap="nowrap">
          <Text size="sm">
            {countLabel(row.hunterNumber, 'hunter')} · {figures}
          </Text>
          <SuccessCell rate={successOf(row)} />
        </Group>
        <Group justify="space-between" gap="xs">
          <PlaceLink row={row} />
          {hasBooklet && row.huntIds.length === 0 && (
            <Text size="xs" c="dimmed" fs="italic">
              Not in our booklet
            </Text>
          )}
        </Group>
      </Stack>
    </Card>
  );
}

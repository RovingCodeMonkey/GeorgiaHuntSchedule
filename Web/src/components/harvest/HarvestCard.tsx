import { Badge, Card, Group, Stack, Text } from '@mantine/core';
import { IconCalendarEvent, IconTarget } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { gameNoun, harvestDates, huntLabel } from '../../harvest/labels';
import { huntsHere } from '../../harvest/links';
import { placeName, successOf } from '../../harvest/rows';
import type { HarvestAnimal } from '../../harvest/schema';
import { colorFor } from '../../map/layers';
import { AnchorLink } from '../AnchorLink';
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
  const figures =
    animal === 'Deer' && row.harvestedMale !== null && row.harvestedFemale !== null
      ? `${row.harvestedTotal.toLocaleString()} deer (${row.harvestedMale.toLocaleString()} bucks, ${row.harvestedFemale.toLocaleString()} does)`
      : `${row.harvestedTotal.toLocaleString()} ${gameNoun(animal, row.harvestedTotal)}`;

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
            <Text size="sm">{huntLabel(row)}</Text>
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
            {row.hunterNumber.toLocaleString()} {row.hunterNumber === 1 ? 'hunter' : 'hunters'} · {figures}
          </Text>
          <SuccessCell rate={successOf(row)} />
        </Group>
        <Group justify="space-between" gap="xs">
          <AnchorLink to="/" search={huntsHere(row)} size="xs">
            Hunts here this year
          </AnchorLink>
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

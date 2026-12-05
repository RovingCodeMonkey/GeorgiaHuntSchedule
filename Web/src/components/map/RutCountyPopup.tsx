import { ColorSwatch, Group, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import { RUT_ZONE_COLORS, weeksLabel, type RutCountyInfo } from '../../map/rut';
import { rutStages, rutZone } from '@ga-hunts/api/rut';
import { daysLabel } from '../../search/format';
import { LessCertainTag, RutSwatch } from '../rut/RutTags';

/** A clicked county on the "Peak rut week" layer: its peak week and zone, and every stage's dates. */
export function RutCountyPopup({
  county,
  rut,
  season,
}: {
  readonly county: string;
  readonly rut: RutCountyInfo | null;
  readonly season: number | null;
}): JSX.Element {
  if (!rut) {
    return (
      <Stack gap={2}>
        <Text fw={600} size="sm">
          {county} County
        </Text>
        <Text size="xs" c="dimmed">
          Not on DNR&apos;s rut map
        </Text>
      </Stack>
    );
  }
  const year = season ?? new Date().getFullYear();
  const zone = rutZone(rut.peak_start);
  return (
    <Stack gap={4}>
      <Group gap={6} wrap="nowrap">
        <ColorSwatch color={RUT_ZONE_COLORS[zone.key]} size={14} />
        <Text fw={600} size="sm">
          {county} County
        </Text>
      </Group>
      <Text size="xs">
        Peak week {weeksLabel(rut.peak_start, rut.peak_start, year)} · {zone.key} {zone.name}
      </Text>
      {rut.low_sample && <LessCertainTag />}
      <Stack gap={2} role="list" aria-label={`${county} County rut stages`}>
        {rutStages(rut.peak_start, year).map((s) => (
          <Group key={s.key} gap={6} wrap="nowrap" role="listitem">
            <RutSwatch stage={s.key} />
            <Text size="xs">
              {s.label}: {daysLabel(s.from, s.to)}
            </Text>
          </Group>
        ))}
      </Stack>
    </Stack>
  );
}

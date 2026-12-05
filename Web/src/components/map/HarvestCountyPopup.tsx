import { Group, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { CountyHarvestResponse } from '../../api/client';
import { rateLabel, type CountyHarvestInfo } from '../../map/harvest';
import { aboutCount, LEVEL_LABELS } from '../../nearby/nearby';
import { LevelDot } from '../nearby/NearbyHarvest';

/**
 * A clicked county on a harvest layer: its level, the rate and each year DNR reported, counted
 * across the whole county (private land included), never a chance of success.
 */
export function HarvestCountyPopup({
  county,
  figure,
  response,
}: {
  readonly county: string;
  readonly figure: CountyHarvestInfo | null;
  readonly response: CountyHarvestResponse;
}): JSX.Element {
  const bear = response.animal === 'Bear';
  if (!figure) {
    return (
      <Stack gap={4}>
        <Text fw={600} size="sm">
          {county} County
        </Text>
        <Text size="xs" c="dimmed">
          {bear
            ? 'DNR reports bears outside north Georgia only as zone totals, not by county.'
            : 'No Game Check figures for this county.'}
        </Text>
      </Stack>
    );
  }
  const years = figure.years.map((y) => `${String(y.year)}: ${String(y.harvested)}`).join(' · ');
  return (
    <Stack gap={4}>
      <Group gap={6} wrap="nowrap">
        <LevelDot level={figure.level} />
        <Text fw={600} size="sm">
          {county} County · {LEVEL_LABELS[figure.level]}
        </Text>
      </Group>
      <Text size="xs">
        {aboutCount(figure.per_year)} {bear ? 'bears a year' : 'gobblers a spring'} ·{' '}
        {rateLabel(response.unit, figure.rate)}
      </Text>
      <Text size="xs" c="dimmed">
        {bear ? 'Seasons' : 'Springs'}: {years}
      </Text>
      <Text size="xs" c="dimmed">
        County-wide, private land included. Never a chance of success.
      </Text>
    </Stack>
  );
}

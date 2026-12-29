import { Group, Stack, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import type { SeasonDays } from '../../api/client';
import { daysLabel } from '../../search/format';
import { TagBadges } from '../results/TagBadges';

/**
 * A season's days, a line for each, with their rules as badges. The hunt year in the heading says the years. `differ` is
 * what stands where hunts on the same days have other rules: a link to them, or the words alone.
 */
export function DaysList({
  days,
  align = 'left',
  differ = 'rules differ',
}: {
  readonly days: readonly SeasonDays[];
  readonly align?: 'left' | 'right';
  readonly differ?: ReactNode;
}): JSX.Element {
  return (
    // Beside a long note the days keep their room, so no badge is cut short.
    <Stack
      gap={4}
      align={align === 'right' ? 'flex-end' : 'flex-start'}
      style={align === 'right' ? { flexShrink: 0, maxWidth: '60%' } : undefined}
    >
      {days.map(({ from, to, undated, rules, varies }, i) => (
        <Group key={i} gap={6} justify={align === 'right' ? 'flex-end' : 'flex-start'}>
          <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
            {from !== null && to !== null ? daysLabel(from, to) : undated}
          </Text>
          <TagBadges tags={rules} whole />
          {varies && (
            <Text size="xs" c="dimmed">
              {differ}
            </Text>
          )}
        </Group>
      ))}
    </Stack>
  );
}

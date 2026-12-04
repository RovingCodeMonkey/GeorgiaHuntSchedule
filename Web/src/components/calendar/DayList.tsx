import { Badge, Group, Paper, Stack, Title } from '@mantine/core';
import type { JSX } from 'react';
import type { CalendarEventDto } from '../../api/client';
import { dayTitle } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import { EventRow } from './EventRow';

export interface DayListProps {
  /** The days to list, in order; days without events are left out. */
  readonly days: readonly string[];
  readonly byDay: ReadonlyMap<string, readonly CalendarEventDto[]>;
  readonly today: string;
  readonly search: SearchState;
}

/** One section per day that has events (the phone's week, and a month cell's "+N more"). */
export function DayList({ days, byDay, today, search }: DayListProps): JSX.Element {
  return (
    <Stack gap="sm">
      {days.map((day) => {
        const events = byDay.get(day);
        if (!events?.length) return null;
        return (
          <Paper key={day} withBorder radius="md" p={4} component="section" aria-label={dayTitle(day)}>
            <Group gap="xs" px="sm" pt={6} pb={2}>
              <Title order={3} size="h6">
                {dayTitle(day)}
              </Title>
              {day === today && (
                <Badge size="xs" variant="outline">
                  Today
                </Badge>
              )}
            </Group>
            {events.map((event) => (
              <EventRow key={`${event.kind}:${event.animal}:${event.weapon_type}`} event={event} search={search} />
            ))}
          </Paper>
        );
      })}
    </Stack>
  );
}

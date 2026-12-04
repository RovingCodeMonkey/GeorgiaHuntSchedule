import { Box, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import type { JSX } from 'react';
import type { CalendarEventDto } from '../../api/client';
import { splitShown } from '../../calendar/events';
import { dayNumber, dayTitle, inMonth } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import classes from './Calendar.module.css';
import { DayList } from './DayList';
import { EventRow } from './EventRow';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface MonthGridProps {
  /** 42 days, Sunday first (`monthGridOf`). */
  readonly days: readonly string[];
  /** Any day of the month shown; days of other months are dimmed. */
  readonly on: string;
  readonly byDay: ReadonlyMap<string, readonly CalendarEventDto[]>;
  readonly today: string;
  readonly search: SearchState;
}

/** The desktop month: each day lists its first groups, then "+N more" with the whole day in a popover. */
export function MonthGrid({ days, on, byDay, today, search }: MonthGridProps): JSX.Element {
  return (
    <Box className={classes.grid} role="table" aria-label="Month">
      <Box role="row" display="contents">
        {WEEKDAYS.map((name) => (
          <Text key={name} role="columnheader" size="xs" fw={600} c="dimmed" className={classes.weekday}>
            {name}
          </Text>
        ))}
      </Box>
      {Array.from({ length: days.length / 7 }, (_, week) => (
        <Box key={week} role="row" display="contents">
          {days.slice(week * 7, week * 7 + 7).map((day) => {
            const events = byDay.get(day) ?? [];
            const { shown, more } = splitShown(events);
            const cellClass = [
              classes.cell,
              inMonth(day, on) ? '' : classes.otherMonth,
              day === today ? classes.today : '',
            ].join(' ');
            return (
              <Box
                key={day}
                role="cell"
                aria-label={dayTitle(day)}
                aria-current={day === today ? 'date' : undefined}
                className={cellClass}
              >
                <Text className={classes.dayNumber} aria-hidden>
                  {dayNumber(day)}
                </Text>
                <Stack gap={2}>
                  {shown.map((event) => (
                    <EventRow
                      key={`${event.kind}:${event.animal}:${event.weapon_type}`}
                      event={event}
                      search={search}
                      compact
                    />
                  ))}
                  {more > 0 && (
                    <Popover width={360} position="bottom" shadow="md" withinPortal>
                      <Popover.Target>
                        <UnstyledButton px={4} aria-label={`${String(more)} more on ${dayTitle(day)}`}>
                          <Text size="xs" c="dimmed" fw={600}>
                            +{more} more
                          </Text>
                        </UnstyledButton>
                      </Popover.Target>
                      <Popover.Dropdown p="xs" mah={420} style={{ overflowY: 'auto' }}>
                        <DayList days={[day]} byDay={byDay} today={today} search={search} />
                      </Popover.Dropdown>
                    </Popover>
                  )}
                </Stack>
              </Box>
            );
          })}
        </Box>
      ))}
    </Box>
  );
}

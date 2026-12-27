import { easternTime, tripClock } from '@ga-hunts/api/trip-events';
import { Group, Stack, Text } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBell,
  IconCircleCheck,
  IconClockExclamation,
  IconDeviceMobile,
  IconEye,
  IconHome,
  IconMapPinFilled,
  IconShieldCheck,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import type { JSX } from 'react';

/** A line's picture; a kind this page doesn't know yet has none. */
export function LineIcon({ kind }: { readonly kind: string }): JSX.Element {
  const props = { size: 18, 'aria-hidden': true, style: { flexShrink: 0, marginTop: 2 } } as const;
  switch (kind) {
    case 'leaving':
      return <IconArrowRight {...props} />;
    case 'arrived':
      return <IconMapPinFilled {...props} />;
    case 'home':
      return <IconShieldCheck {...props} />;
    case 'out':
      return <IconCircleCheck {...props} />;
    case 'not_going':
      return <IconHome {...props} />;
    case 'asked':
      return <IconBell {...props} />;
    case 'overdue':
      return <IconClockExclamation {...props} />;
    case 'phone_wrong':
      return <IconDeviceMobile {...props} />;
    case 'told':
      return <IconAlertTriangle {...props} color="var(--mantine-color-red-text)" />;
    case 'sighting':
      return <IconEye {...props} color="var(--mantine-color-blue-text)" />;
    default:
      return <span aria-hidden style={{ width: 18, flexShrink: 0 }} />;
  }
}

/** One line of a trip's log. */
export interface CheckInLine {
  readonly id: number;
  readonly kind: string;
  readonly text: string;
  readonly note?: string;
  readonly at: string;
  /** When it got here, if it waited on a phone without signal; else null. */
  readonly received_at: string | null;
}

/**
 * Check-ins by day, as each was said: oldest first on the trip, newest first for someone at home, who looks for the latest
 * word. `none` stands there when there are none.
 */
export function CheckInLines({
  lines,
  newestFirst = false,
  none,
}: {
  readonly lines: readonly CheckInLine[];
  readonly newestFirst?: boolean;
  readonly none: string;
}): JSX.Element {
  const order = newestFirst ? -1 : 1;
  const days = new Map<string, CheckInLine[]>();
  for (const line of [...lines].sort((a, b) => order * (a.at.localeCompare(b.at) || a.id - b.id))) {
    if (line.text === '') continue;
    const { day } = easternTime(new Date(line.at));
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  if (days.size === 0) {
    return (
      <Text size="sm" c="dimmed">
        {none}
      </Text>
    );
  }
  return (
    <>
      {[...days].map(([day, said]) => (
        <Stack key={day} gap="xs" component="section" aria-label={dayjs(day).format('dddd, MMM D')}>
          <Text size="sm" fw={600} c="dimmed" ta="center">
            {dayjs(day).format('dddd, MMM D')}
          </Text>
          <Stack gap="xs" component="ol" m={0} p={0} style={{ listStyle: 'none' }}>
            {said.map((line) => (
              <Group key={line.id} component="li" gap="sm" wrap="nowrap" align="flex-start">
                <LineIcon kind={line.kind} />
                <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
                  <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                    {line.text}
                  </Text>
                  {line.received_at && (
                    <Text size="xs" c="dimmed">
                      The phone had no signal until {tripClock(line.received_at, new Date(line.at))}.
                    </Text>
                  )}
                  {line.note && (
                    <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                      “{line.note}”
                    </Text>
                  )}
                </Stack>
                <Text component="time" dateTime={line.at} size="xs" c="dimmed" style={{ flexShrink: 0, marginTop: 2 }}>
                  {tripClock(line.at, new Date(line.at))}
                </Text>
              </Group>
            ))}
          </Stack>
        </Stack>
      ))}
    </>
  );
}

import type { TripEventDto } from '@ga-hunts/api/rpc';
import { easternTime, tripClock } from '@ga-hunts/api/trip-events';
import { Center, Group, Loader, Stack, Text } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBell,
  IconCircleCheck,
  IconClockExclamation,
  IconHome,
  IconMapPinFilled,
  IconShieldCheck,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import type { JSX } from 'react';
import type { TripDto } from '../../trips/core/plan';
import { useTripLog } from '../../trips/useTrips';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { Section } from '../Section';

/** A line's picture; a kind this page doesn't know yet has none. */
function LineIcon({ kind }: { readonly kind: string }): JSX.Element {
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
    case 'told':
      return <IconAlertTriangle {...props} color="var(--mantine-color-red-text)" />;
    default:
      return <span aria-hidden style={{ width: 18, flexShrink: 0 }} />;
  }
}

/** The trip's log by day, newest at the bottom: who left, arrived, got home or is overdue, as each line was said. */
export function CheckInsTab({ trip }: { readonly trip: TripDto }): JSX.Element {
  const log = useTripLog(trip);
  const days = new Map<string, TripEventDto[]>();
  for (const line of [...(log.data ?? [])].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
    if (line.text === '') continue;
    const { day } = easternTime(new Date(line.at));
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  return (
    <Section title="Check-ins" description="Only people on the trip see these.">
      {log.isPending ? (
        <Center p="md">
          <Loader role="status" aria-label="Loading the check-ins" />
        </Center>
      ) : log.error && !log.data ? (
        <QueryErrorAlert title="Could not load the check-ins" error={log.error} onRetry={() => void log.refetch()} />
      ) : days.size === 0 ? (
        <Text size="sm" c="dimmed">
          Nobody has checked in yet.
        </Text>
      ) : (
        [...days].map(([day, lines]) => (
          <Stack key={day} gap="xs" component="section" aria-label={dayjs(day).format('dddd, MMM D')}>
            <Text size="sm" fw={600} c="dimmed" ta="center">
              {dayjs(day).format('dddd, MMM D')}
            </Text>
            <Stack gap="xs" component="ol" m={0} p={0} style={{ listStyle: 'none' }}>
              {lines.map((line) => (
                <Group key={line.id} component="li" gap="sm" wrap="nowrap" align="flex-start">
                  <LineIcon kind={line.kind} />
                  <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
                    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                      {line.text}
                    </Text>
                    {line.note && (
                      <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                        “{line.note}”
                      </Text>
                    )}
                  </Stack>
                  <Text
                    component="time"
                    dateTime={line.at}
                    size="xs"
                    c="dimmed"
                    style={{ flexShrink: 0, marginTop: 2 }}
                  >
                    {tripClock(line.at, new Date(line.at))}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Stack>
        ))
      )}
    </Section>
  );
}

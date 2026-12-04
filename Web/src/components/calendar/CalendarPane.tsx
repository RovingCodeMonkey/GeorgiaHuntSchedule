import {
  ActionIcon,
  Alert,
  Button,
  Center,
  Group,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { IconAlertTriangle, IconCalendarOff, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useMemo, type JSX } from 'react';
import { useCalendarEvents } from '../../api/queries';
import { eventsByDay, toCalendarBody } from '../../calendar/events';
import { dayTitle, holdsDay, rangeOf, rangeTitle, step, type CalendarSpan } from '../../calendar/window';
import { countLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import { CALENDAR_EVENTS, type SearchState } from '../../search/schema';
import { ActiveChips } from '../filters/ActiveChips';
import { DayList } from './DayList';
import { MonthGrid } from './MonthGrid';

export interface CalendarPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  readonly onReset: () => void;
  /** The search's filters (every match, unpaged); null until the hunt year is known. */
  readonly body: ApiSearchBody | null;
  readonly today: string;
  /** Phones: a week as a list of days. Desktop: a month grid. */
  readonly span: CalendarSpan;
  readonly hasLocation: boolean;
  readonly landNames: ReadonlyMap<number, string>;
}

const SHOW_CHOICES = [
  { value: 'both', label: 'Both' },
  { value: 'open', label: 'Opens' },
  { value: 'close', label: 'Closes' },
];

/**
 * The season calendar: what opens and closes on each day of a week (phones) or month (desktop),
 * grouped by animal and weapon. The search's filters apply; its dates are replaced by the days shown.
 */
export function CalendarPane(props: CalendarPaneProps): JSX.Element {
  const { search, update, today, span } = props;
  const on = search.on ?? today;
  const range = useMemo(() => rangeOf(on, span), [on, span]);
  const body = useMemo(() => (props.body ? toCalendarBody(props.body, range) : null), [props.body, range]);
  const result = useCalendarEvents(body);
  const data = result.data;
  const byDay = useMemo(() => eventsByDay(data?.events ?? [], search.events), [data, search.events]);
  const period = span === 'week' ? 'week' : 'month';
  const empty = data !== undefined && !result.isPlaceholderData && byDay.size === 0;

  const go = (next: string | undefined): void => {
    update({ on: next }, { replace: true });
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" gap="xs">
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="default"
            size={44}
            aria-label={`Previous ${period}`}
            onClick={() => {
              go(step(on, -1, span));
            }}
          >
            <IconChevronLeft size={20} />
          </ActionIcon>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={`Next ${period}`}
            onClick={() => {
              go(step(on, 1, span));
            }}
          >
            <IconChevronRight size={20} />
          </ActionIcon>
          <Title order={2} size="h4" px="xs" aria-live="polite">
            {rangeTitle(on, span)}
          </Title>
        </Group>
        <Group gap="xs" wrap="nowrap">
          <Button
            variant="default"
            size="sm"
            disabled={holdsDay(on, today, span)}
            onClick={() => {
              go(undefined);
            }}
          >
            {span === 'week' ? 'This week' : 'Today'}
          </Button>
          <SegmentedControl
            size="sm"
            aria-label="Show"
            value={search.events ?? 'both'}
            onChange={(value) => {
              update({ events: CALENDAR_EVENTS.find((k) => k === value) }, { replace: true });
            }}
            data={SHOW_CHOICES}
          />
        </Group>
      </Group>

      <ActiveChips
        search={search}
        datesLabel={null}
        hasLocation={props.hasLocation}
        landNames={props.landNames}
        update={update}
        onClearAll={props.onReset}
      />

      {result.error && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Could not load the calendar">
          {result.error.message}
          <Button
            size="compact-sm"
            variant="light"
            color="red"
            mt="xs"
            onClick={() => {
              void result.refetch();
            }}
          >
            Try again
          </Button>
        </Alert>
      )}

      {data && data.undated > 0 && (
        <Text size="xs" c="dimmed">
          {countLabel(data.undated, 'matching hunt')} without published dates {data.undated === 1 ? 'is' : 'are'} not on
          the calendar.
        </Text>
      )}

      {!data && result.isLoading && <Skeleton height={span === 'week' ? 320 : 560} radius="md" aria-busy />}

      {empty ? (
        <Center py="xl">
          <Stack align="center" gap="xs" maw={380} ta="center">
            <IconCalendarOff size={32} opacity={0.5} />
            <Text fw={600}>
              Nothing {search.events === 'open' ? 'opens' : search.events === 'close' ? 'closes' : 'opens or closes'}{' '}
              this {period}
            </Text>
            {data.next_open !== null && search.events !== 'close' && (
              <Button
                variant="light"
                onClick={() => {
                  go(data.next_open ?? undefined);
                }}
              >
                Next opening: {dayTitle(data.next_open)}
              </Button>
            )}
          </Stack>
        </Center>
      ) : (
        data &&
        (span === 'week' ? (
          <DayList days={range.days} byDay={byDay} today={today} search={search} />
        ) : (
          <MonthGrid days={range.days} on={on} byDay={byDay} today={today} search={search} />
        ))
      )}
    </Stack>
  );
}

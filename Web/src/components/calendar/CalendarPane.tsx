import { ActionIcon, Button, Group, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconCalendarOff, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useMemo, type JSX } from 'react';
import { useCalendarSpans } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { spansByAnimal, toCalendarBody } from '../../calendar/spans';
import { legendWeapons } from '../../calendar/weapons';
import { dayTitle, holdsDay, rangeTitle, step, weekOf } from '../../calendar/window';
import { useShowMarks } from '../../marks/useMarks';
import { markedOnlySentence } from '../../marks/marks';
import { countLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import { CALENDAR_EVENTS, type SearchState } from '../../search/schema';
import { useCalendarReturn } from '../../state/calendarReturn';
import { EmptyState } from '../EmptyState';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { ActiveChips } from '../filters/ActiveChips';
import { ShowAllHuntsButton, ShowIgnoredButton } from '../marks/ShowMarks';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { MyHuntsPane } from './MyHuntsPane';
import { SpanBar } from './SpanBar';
import { WeaponLegend } from './WeaponLegend';
import { WeekGrid } from './WeekGrid';

export interface CalendarPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  readonly onReset: () => void;
  /** The search's filters (every match, unpaged); null until the hunt year is known. */
  readonly body: ApiSearchBody | null;
  readonly today: string;
  /** Desktop: labels in a column beside the days. Phones and tablets: each label above its bar. */
  readonly wide: boolean;
  /** The booklet's main weapons, in order (`FilterOptions.weaponOrder`): their colours. */
  readonly weaponOrder: readonly string[];
  readonly hasLocation: boolean;
  readonly landNames: ReadonlyMap<number, string>;
  /** The hunt year shown (My hunts keeps that year's marks); null until known. */
  readonly season: number | null;
}

const MODE_CHOICES = [
  { value: 'all', label: 'All hunts' },
  { value: 'mine', label: 'My hunts' },
];

const SHOW_CHOICES = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Opens' },
  { value: 'close', label: 'Closes' },
];

const EMPTY_TITLES = {
  all: 'Nothing open this week',
  open: 'Nothing opens this week',
  close: 'Nothing closes this week',
} as const;

/**
 * The season calendar. All hunts: a week, Monday first, with a bar per group of hunts from the day
 * they open (or the week's first day) to the day they close (or its last), under a heading per
 * animal; the search's filters apply, its dates replaced by the week shown. My hunts: the user's own
 * marked hunts by week or month (`MyHuntsPane`).
 */
export function CalendarPane(props: CalendarPaneProps): JSX.Element {
  const { search, update, today, wide, weaponOrder } = props;
  const mine = search.cal === 'mine';
  const on = search.on ?? today;
  const week = useMemo(() => weekOf(on), [on]);
  // My hunts reads the user's marks: no calendar search then.
  const body = useMemo(() => (props.body && !mine ? toCalendarBody(props.body, week) : null), [props.body, week, mine]);
  const result = useCalendarSpans(body);
  const data = result.data;
  const sections = useMemo(() => spansByAnimal(data?.spans ?? [], search.events), [data, search.events]);
  const gridSections = useMemo(
    () => sections.map((s) => ({ animal: s.animal, icon: s.icon, items: s.spans })),
    [sections],
  );
  const legend = useMemo(
    () =>
      legendWeapons(
        sections.flatMap((s) => s.spans),
        weaponOrder,
      ),
    [sections, weaponOrder],
  );
  const markedOnly = markedOnlySentence(useShowMarks());
  const paused = isPausedWithoutData(result);
  const empty = !paused && data !== undefined && !result.isPlaceholderData && sections.length === 0;
  // Back on the calendar: the List's "Back to calendar" has done its job.
  const clearReturn = useCalendarReturn((s) => s.clear);
  useEffect(() => {
    clearReturn();
  }, [clearReturn]);

  const go = (next: string | undefined): void => {
    update({ on: next }, { replace: true });
  };

  const modeSwitch = (
    <SegmentedControl
      size="sm"
      aria-label="Calendar"
      value={mine ? 'mine' : 'all'}
      onChange={(value) => {
        update({ cal: value === 'mine' ? 'mine' : undefined }, { replace: true });
      }}
      data={MODE_CHOICES}
      style={{ alignSelf: 'flex-start' }}
    />
  );

  if (mine) {
    return (
      <Stack gap="sm">
        {modeSwitch}
        <MyHuntsPane
          search={search}
          update={update}
          today={today}
          wide={wide}
          weaponOrder={weaponOrder}
          season={props.season}
        />
      </Stack>
    );
  }

  return (
    <Stack gap="sm">
      {modeSwitch}
      <Group justify="space-between" gap="xs">
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="default"
            size={44}
            aria-label="Previous week"
            onClick={() => {
              go(step(on, -1));
            }}
          >
            <IconChevronLeft size={20} />
          </ActionIcon>
          <ActionIcon
            variant="default"
            size={44}
            aria-label="Next week"
            onClick={() => {
              go(step(on, 1));
            }}
          >
            <IconChevronRight size={20} />
          </ActionIcon>
          <Title order={2} size="h4" px="xs" aria-live="polite">
            {rangeTitle(on)}
          </Title>
        </Group>
        <Group gap="xs" wrap="nowrap">
          <Button
            variant="default"
            size="sm"
            disabled={holdsDay(on, today)}
            onClick={() => {
              go(undefined);
            }}
          >
            This week
          </Button>
          <SegmentedControl
            size="sm"
            aria-label="Show"
            value={search.events ?? 'all'}
            onChange={(value) => {
              update({ events: CALENDAR_EVENTS.find((k) => k === value) }, { replace: true });
            }}
            data={SHOW_CHOICES}
          />
        </Group>
      </Group>

      {legend.length > 0 && <WeaponLegend weapons={legend} />}

      <ActiveChips
        search={search}
        datesLabel={null}
        hasLocation={props.hasLocation}
        landNames={props.landNames}
        update={update}
        onClearAll={props.onReset}
      />

      {result.error && (
        <QueryErrorAlert
          title="Could not load the calendar"
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      )}

      {!paused && data && data.undated > 0 && (
        <Text size="xs" c="dimmed">
          {countLabel(data.undated, 'matching hunt')} without published dates {data.undated === 1 ? 'is' : 'are'} not on
          the calendar.
        </Text>
      )}

      {!data && result.isLoading && <Skeleton height={360} radius="md" aria-busy />}

      {paused ? (
        <OfflineUnavailableState
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : empty ? (
        <EmptyState
          icon={<IconCalendarOff size={32} opacity={0.5} />}
          title={EMPTY_TITLES[search.events ?? 'all']}
          action={
            <Group gap="xs" justify="center">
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
              <ShowAllHuntsButton />
              <ShowIgnoredButton />
            </Group>
          }
        >
          {markedOnly ?? undefined}
        </EmptyState>
      ) : (
        data && (
          <div style={{ opacity: result.isPlaceholderData ? 0.6 : 1, transition: 'opacity 120ms' }}>
            <WeekGrid
              week={week}
              sections={gridSections}
              today={today}
              wide={wide}
              itemKey={(span) =>
                [span.weapon_type, span.from, span.to, String(span.opens), String(span.closes)].join('|')
              }
              renderItem={(span, todayColumn) => (
                <SpanBar
                  span={span}
                  week={week}
                  todayColumn={todayColumn}
                  weaponOrder={weaponOrder}
                  wide={wide}
                  search={search}
                />
              )}
            />
          </div>
        )
      )}
    </Stack>
  );
}

import { ActionIcon, Button, Group, SegmentedControl, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconCalendarOff, IconChevronLeft, IconChevronRight, IconLogin } from '@tabler/icons-react';
import { useRouterState } from '@tanstack/react-router';
import { useMemo, type JSX } from 'react';
import { useMe } from '../../auth/session';
import {
  mineEmptyTitle,
  myBars,
  myBarsByAnimal,
  myMarks,
  nextPlanned,
  undatedCount,
  undatedNote,
  type MyBar,
} from '../../calendar/mine';
import { legendWeapons } from '../../calendar/weapons';
import {
  dayTitle,
  holdsDay,
  holdsMonth,
  monthOf,
  monthTitle,
  rangeTitle,
  step,
  stepMonth,
  weekOf,
  type CalendarRange,
} from '../../calendar/window';
import { useMyMarks } from '../../marks/useMarks';
import type { HuntMarkDto } from '../../marks/marks';
import { CALENDAR_PERIODS, MINE_CHOICES, type MineChoice, type SearchState } from '../../search/schema';
import { ButtonLink } from '../ButtonLink';
import { EmptyState } from '../EmptyState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import classes from './Calendar.module.css';
import { MyHuntBar } from './MyHuntBar';
import { WeaponLegend } from './WeaponLegend';
import { WeekGrid } from './WeekGrid';

export interface MyHuntsPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  readonly today: string;
  readonly wide: boolean;
  readonly weaponOrder: readonly string[];
  /** The hunt year shown; null until known. */
  readonly season: number | null;
}

const PERIOD_CHOICES = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

const SHOW_CHOICES = [
  { value: 'both', label: 'Both' },
  { value: 'going', label: 'Going' },
  { value: 'interested', label: 'Interested' },
];

const barKey = (bar: MyBar): string => `${String(bar.mark.hunt_id)}|${bar.range.from}`;

/**
 * My hunts: the user's Interested and Going hunts of the hunt year, by week or by month (the month's
 * weeks stacked). Only the hunt year and the Both / Going / Interested choice apply, never the
 * search's filters. The marks are the ones every page already reads (`['marks']`), so there is no
 * search here, and a mark changed anywhere shows at once.
 */
export function MyHuntsPane({ search, update, today, wide, weaponOrder, season }: MyHuntsPaneProps): JSX.Element {
  const me = useMe();
  const signedIn = Boolean(me.data?.user);
  const marksQuery = useMyMarks();
  const { marks } = marksQuery;
  const href = useRouterState({ select: (s) => s.location.href });
  const month = search.period === 'month';
  const show = search.mine;
  const on = search.on ?? today;
  const weeks = useMemo(() => (month ? monthOf(on).weeks : [weekOf(on)]), [month, on]);
  const shown = useMemo(() => (season === null ? [] : myMarks(marks, season, show)), [marks, season, show]);
  const legend = useMemo(
    () =>
      legendWeapons(
        shown.filter((m) => m.start_date !== null),
        weaponOrder,
      ),
    [shown, weaponOrder],
  );

  const go = (next: string | undefined): void => {
    update({ on: next }, { replace: true });
  };
  const current = month ? holdsMonth(on, today) : holdsDay(on, today);
  const unit = month ? 'month' : 'week';

  if (me.isLoading) return <Skeleton height={360} radius="md" aria-busy />;
  if (me.error && !me.data) {
    return (
      <QueryErrorAlert
        title="Could not check sign-in status"
        error={me.error}
        onRetry={() => {
          void me.refetch();
        }}
      />
    );
  }
  if (!signedIn) {
    return (
      <EmptyState
        icon={<IconLogin size={32} opacity={0.5} />}
        title="Sign in to plan your hunts"
        action={
          <ButtonLink to="/login" search={{ redirect: href }}>
            Sign in
          </ButtonLink>
        }
      >
        My hunts shows the hunts you mark Interested or Going, on your days, by week or by month.
      </EmptyState>
    );
  }

  return (
    <Stack gap="sm">
      <Group justify="space-between" gap="xs">
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="default"
            size={44}
            aria-label={`Previous ${unit}`}
            onClick={() => {
              go(month ? stepMonth(on, -1) : step(on, -1));
            }}
          >
            <IconChevronLeft size={20} />
          </ActionIcon>
          <ActionIcon
            variant="default"
            size={44}
            aria-label={`Next ${unit}`}
            onClick={() => {
              go(month ? stepMonth(on, 1) : step(on, 1));
            }}
          >
            <IconChevronRight size={20} />
          </ActionIcon>
          <Title order={2} size="h4" px="xs" aria-live="polite">
            {month ? monthTitle(on) : rangeTitle(on)}
          </Title>
        </Group>
        <Group gap="xs">
          <Button
            variant="default"
            size="sm"
            disabled={current}
            onClick={() => {
              go(undefined);
            }}
          >
            {month ? 'This month' : 'This week'}
          </Button>
          <SegmentedControl
            size="sm"
            aria-label="Period"
            value={search.period ?? 'week'}
            onChange={(value) => {
              const period = CALENDAR_PERIODS.find((p) => p === value);
              update({ period: period === 'month' ? 'month' : undefined }, { replace: true });
            }}
            data={PERIOD_CHOICES}
          />
          <SegmentedControl
            size="sm"
            aria-label="Show"
            value={show ?? 'both'}
            onChange={(value) => {
              update({ mine: MINE_CHOICES.find((c) => c === value) }, { replace: true });
            }}
            data={SHOW_CHOICES}
          />
        </Group>
      </Group>

      {legend.length > 0 && <WeaponLegend weapons={legend} />}

      {marksQuery.error && (
        <QueryErrorAlert
          title="Could not load your marks"
          error={marksQuery.error}
          onRetry={() => {
            void marksQuery.refetch();
          }}
        />
      )}

      {season !== null && <UndatedNote marks={marks} season={season} show={show} />}

      {marksQuery.isLoading || season === null ? (
        <Skeleton height={360} radius="md" aria-busy />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<IconCalendarOff size={32} opacity={0.5} />}
          title={mineEmptyTitle(show)}
          action={
            <ButtonLink to="/" search={{ season, view: 'list' }} variant="light">
              Find hunts to mark
            </ButtonLink>
          }
        >
          Mark hunts Interested or Going from the list, the map or an area page, and they show here.
        </EmptyState>
      ) : (
        <Weeks
          weeks={weeks}
          month={month ? on : null}
          marks={marks}
          season={season}
          show={show}
          today={today}
          wide={wide}
          weaponOrder={weaponOrder}
          search={search}
          onGo={go}
        />
      )}
    </Stack>
  );
}

function UndatedNote(props: {
  readonly marks: readonly HuntMarkDto[];
  readonly season: number;
  readonly show: MineChoice | undefined;
}): JSX.Element | null {
  const note = undatedNote(undatedCount(props.marks, props.season, props.show));
  if (note === null) return null;
  return (
    <Text size="xs" c="dimmed">
      {note}
    </Text>
  );
}

interface WeeksProps {
  readonly weeks: readonly CalendarRange[];
  /** A day of the month shown (its weeks are stacked), or null for one week. */
  readonly month: string | null;
  readonly marks: readonly HuntMarkDto[];
  readonly season: number;
  readonly show: MineChoice | undefined;
  readonly today: string;
  readonly wide: boolean;
  readonly weaponOrder: readonly string[];
  readonly search: SearchState;
  readonly onGo: (on: string) => void;
}

/**
 * One week, or a month's weeks stacked, each a strip with its own day header (days outside the month
 * dimmed). A week with nothing shows a thin "Nothing planned" row; a lone empty week offers the next
 * planned day.
 */
function Weeks({ weeks, month, marks, season, show, today, wide, weaponOrder, search, onGo }: WeeksProps): JSX.Element {
  const last = weeks.at(-1);
  const all = useMemo(
    () => weeks.map((week) => myBarsByAnimal(myBars(marks, season, show, week))),
    [weeks, marks, season, show],
  );
  const nothing = all.every((sections) => sections.length === 0);
  const next = last && nothing ? nextPlanned(marks, season, show, last.to) : null;
  return (
    <Stack gap={month === null ? 0 : 'lg'}>
      {weeks.map((week, i) => (
        <WeekGrid
          key={week.from}
          week={week}
          sections={(all[i] ?? []).map((s) => ({ animal: s.animal, icon: s.icon, items: s.bars }))}
          today={today}
          wide={wide}
          itemKey={barKey}
          dimDay={month === null ? undefined : (day) => !holdsMonth(month, day)}
          empty={
            <Text size="sm" c="dimmed" className={classes.nothingPlanned}>
              Nothing planned
            </Text>
          }
          renderItem={(bar, todayColumn) => (
            <MyHuntBar
              bar={bar}
              week={week}
              todayColumn={todayColumn}
              weaponOrder={weaponOrder}
              wide={wide}
              search={search}
            />
          )}
        />
      ))}
      {next !== null && (
        <Button
          variant="light"
          style={{ alignSelf: 'flex-start' }}
          mt="sm"
          onClick={() => {
            onGo(next);
          }}
        >
          Next planned: {dayTitle(next)}
        </Button>
      )}
    </Stack>
  );
}

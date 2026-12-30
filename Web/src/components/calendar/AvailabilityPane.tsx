import { Button, SegmentedControl, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconLogin } from '@tabler/icons-react';
import { useRouterState } from '@tanstack/react-router';
import dayjs from 'dayjs';
import { useEffect, useMemo, useState, type JSX } from 'react';
import type { AnimalGroup } from '../../api/client';
import { useCalendarRanges } from '../../api/queries';
import { useMe } from '../../auth/session';
import {
  bookedDays,
  bookedOn,
  dayCount,
  dayPickName,
  freeBars,
  freeListSearch,
  holds,
  openFreeDays,
  pickable,
  pickDay,
  rangeKey,
  savedAnnouncement,
  shownRun,
  weekendRuns,
  wholeHuntCosts,
  type FreeBar,
} from '../../calendar/free';
import { companions, conflicted, conflicts } from '../../calendar/highlights';
import { myBars, myBarsByAnimal, planBarKey, type MyBar } from '../../calendar/mine';
import { toMonthsBody } from '../../calendar/spans';
import { legendWeapons } from '../../calendar/weapons';
import { holdsMonth, monthOf, weekOf, type CalendarRange } from '../../calendar/window';
import type { DayRange } from '../../marks/days';
import { huntOfMark } from '../../marks/marks';
import { useChangeFreeDays, useFreeDays } from '../../marks/useFreeDays';
import type { ApiSearchBody } from '../../search/request';
import { LIST_FILTERS, type CalendarPeriod, type SearchState } from '../../search/schema';
import { useCalendarReturn } from '../../state/calendarReturn';
import { ButtonLink } from '../ButtonLink';
import { EmptyState } from '../EmptyState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import classes from './Calendar.module.css';
import { FirstDayBar, FreeDaysBar } from './FreeDaysBar';
import { MyFreeDatesPanel } from './MyFreeDatesPanel';
import { focusPlanBar } from './focusPlanBar';
import { MyHuntBar } from './MyHuntBar';
import { PeriodNav } from './PeriodNav';
import type { CalendarPlans } from './useCalendarPlans';
import type { PlanRequest } from './usePlanSheet';
import { WeaponLegend } from './WeaponLegend';
import { WeekGrid, type GridSection } from './WeekGrid';

export interface AvailabilityPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  /** The search's filters (every match, unpaged); null until the hunt year is known. */
  readonly body: ApiSearchBody | null;
  readonly today: string;
  readonly wide: boolean;
  readonly weaponOrder: readonly string[];
  /** The hunt year shown; null until known. */
  readonly season: number | null;
  readonly on: string;
  readonly period: CalendarPeriod;
  readonly onGo: (on: string | undefined) => void;
  readonly onPeriod: (period: CalendarPeriod) => void;
  readonly plans: CalendarPlans;
  readonly onPlan: (request: PlanRequest) => void;
  /** The animal filter's choices. */
  readonly animals: readonly string[];
  readonly groups: readonly AnimalGroup[];
  readonly hasLocation: boolean;
  readonly landNames: ReadonlyMap<number, string>;
}

/** A row in a week: a set of free days, the first day waiting for its last, or a Going hunt. */
type Row =
  | { readonly kind: 'free'; readonly bar: FreeBar }
  | { readonly kind: 'first'; readonly day: string }
  | { readonly kind: 'booked'; readonly bar: MyBar };

const rowKey = (row: Row): string =>
  row.kind === 'free'
    ? `f${rangeKey(row.bar.range)}`
    : row.kind === 'first'
      ? `p${row.day}`
      : `b${String(row.bar.mark.hunt_id)}|${row.bar.range.from}`;

const NO_COUNTS: ReadonlyMap<string, number> = new Map();

/** Every filter but the animal: what "Clear all" beside the animal takes off. */
const CLEAR_BUT_ANIMAL: Partial<SearchState> = {
  ...Object.fromEntries(LIST_FILTERS.filter((f) => f !== 'animal' && f !== 'animal_group').map((f) => [f, undefined])),
  public_land: undefined,
  county: undefined,
  rut: undefined,
  radius_miles: undefined,
  specialty_only: undefined,
};

/**
 * Availability: the days the user can hunt, marked on the calendar's weeks (by month, the default, or
 * by week) with two taps, first day then last; a free day tapped again comes off. The user's Going
 * hunts show as on My hunts, and their days come off the free ones. Each set of free days counts the
 * hunts open on it under the search's animal and filters and links to the List on those dates; "My
 * free dates" sits beside it (a tab of its own on phones). Signed in only; the days are the user's
 * own and go to no one else.
 */
export function AvailabilityPane(props: AvailabilityPaneProps): JSX.Element {
  const { season, wide } = props;
  const me = useMe();
  const href = useRouterState({ select: (s) => s.location.href });
  const [tab, setTab] = useState<'calendar' | 'dates'>('calendar');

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
  if (!me.data?.user) {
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
        Availability shows the days you can hunt and the hunts open on them. Only you see your free days.
      </EmptyState>
    );
  }
  if (season === null) return <Skeleton height={360} radius="md" aria-busy />;
  // By user: a first day one person picked must not wait for the next one's tap on the same open page.
  return <Availability key={me.data.user.id} {...props} season={season} wide={wide} tab={tab} onTab={setTab} />;
}

function Availability(
  props: AvailabilityPaneProps & {
    readonly season: number;
    readonly tab: 'calendar' | 'dates';
    readonly onTab: (tab: 'calendar' | 'dates') => void;
  },
): JSX.Element {
  const { search, update, today, wide, season, on, period, onGo, onPeriod, plans, onPlan, weaponOrder } = props;
  const free = useFreeDays();
  const change = useChangeFreeDays();
  const remember = useCalendarReturn((s) => s.set);
  const sheet = useMediaQuery('(max-width: 48em)');
  // The first day picked, waiting for its last: kept across months, dropped by Clear, Escape or leaving.
  const [first, setFirst] = useState<string | null>(null);
  // The set the second tap made, for screen readers.
  const [saved, setSaved] = useState<DayRange | null>(null);
  const [openBar, setOpenBar] = useState<string | null>(null);

  useEffect(() => {
    if (first === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setFirst(null);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [first]);

  const booked = useMemo(() => bookedDays(plans.marks, season), [plans.marks, season]);
  const open = useMemo(() => openFreeDays(free.days, booked, season, today), [free.days, booked, season, today]);

  const rangesBody = useMemo(
    () => (props.body && open.length > 0 ? { ...toMonthsBody(props.body), ranges: open.slice(0, 200) } : null),
    [props.body, open],
  );
  const countsQuery = useCalendarRanges(rangesBody);
  const counts = useMemo(
    () =>
      countsQuery.data && !countsQuery.isError
        ? new Map(countsQuery.data.ranges.map((r) => [rangeKey(r), r.hunts]))
        : NO_COUNTS,
    [countsQuery.data, countsQuery.isError],
  );
  const costs = useMemo(
    () => wholeHuntCosts(plans.marks, free.days, season, today),
    [plans.marks, free.days, season, today],
  );

  const month = period === 'month';
  const weeks = useMemo(() => (month ? monthOf(on).weeks : [weekOf(on)]), [month, on]);
  const goingMarks = useMemo(
    () => plans.marks.filter((m) => m.status === 'going' && m.start_date !== null),
    [plans.marks],
  );
  const legend = useMemo(() => legendWeapons(goingMarks, weaponOrder), [goingMarks, weaponOrder]);
  const clashing = useMemo(() => conflicted(conflicts(plans.marks)), [plans.marks]);

  const sections = useMemo(
    () =>
      weeks.map((week): GridSection<Row>[] => {
        const freeRows: Row[] = freeBars(open, week).map((bar): Row => ({ kind: 'free', bar }));
        if (first !== null && week.days.includes(first)) freeRows.push({ kind: 'first', day: first });
        freeRows.sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
        const going = myBarsByAnimal(myBars(plans.marks, season, 'going', week)).map((s) => ({
          animal: s.animal,
          icon: s.icon,
          items: s.bars.map((bar): Row => ({ kind: 'booked', bar })),
        }));
        return freeRows.length > 0 ? [{ animal: 'Free', icon: 'free' as const, items: freeRows }, ...going] : going;
      }),
    [weeks, open, first, plans.marks, season],
  );

  const pick = (day: string): void => {
    const result = pickDay(first, day, open);
    setFirst(result.first);
    if (result.change) {
      setSaved(result.change.add?.[0] ?? null);
      void change(result.change);
    }
  };
  const weekends = weekendRuns(weeks, season, today);
  const shown = shownRun(weeks);
  const anyShown = shown !== null && open.some((r) => r.to >= shown.from && r.from <= shown.to);
  const clear = (): void => {
    if (first !== null) {
      setFirst(null);
      return;
    }
    if (shown) void change({ remove: [shown] });
  };
  const listOpened = (): void => {
    remember(search);
  };
  const savedSet = saved && (open.find((r) => r.from <= saved.from && saved.from <= r.to) ?? saved);

  const calendar = (
    <Stack gap="sm" style={{ minWidth: 0 }}>
      <PeriodNav on={on} today={today} period={period} onGo={onGo} onPeriod={onPeriod}>
        <Button
          variant="default"
          size="sm"
          disabled={weekends.length === 0}
          onClick={() => {
            void change({ add: weekends });
          }}
        >
          All weekends
        </Button>
        <Button variant="subtle" color="gray" size="sm" disabled={first === null && !anyShown} onClick={clear}>
          Clear
        </Button>
      </PeriodNav>
      {free.error && (
        <QueryErrorAlert
          title="Could not load your free days"
          error={free.error}
          onRetry={() => {
            void free.refetch();
          }}
        />
      )}
      <WeaponLegend weapons={legend} period={period} free />
      <Text size="sm" className={classes.availabilityHint}>
        {first === null
          ? 'Pick the first and last day you can hunt. Pick a free day again to take it off.'
          : `Free from ${dayjs(first).format('ddd, MMM D')}. Now pick your last free day.`}
      </Text>
      <span className={classes.visuallyHidden} aria-live="polite">
        {savedSet ? savedAnnouncement(savedSet, counts.get(rangeKey(savedSet))) : ''}
      </span>
      {free.isLoading ? (
        <Skeleton height={360} radius="md" aria-busy />
      ) : (
        <Stack gap={month ? 'lg' : 0}>
          {weeks.map((week, i) => (
            <WeekGrid
              key={week.from}
              week={week}
              sections={sections[i] ?? []}
              today={today}
              wide={wide}
              itemKey={rowKey}
              dimDay={month ? (day) => !holdsMonth(on, day) : undefined}
              onDay={pick}
              dayToggle={(day) => ({
                label: dayPickName(day, {
                  free: holds(open, day),
                  booked: bookedOn(plans.marks, season, day),
                  first: first === day,
                }),
                pressed: holds(open, day),
                first: first === day,
                disabled: !pickable(day, season, today),
              })}
              empty={
                <Text size="sm" c="dimmed" className={classes.nothingPlanned}>
                  No free days marked
                </Text>
              }
              renderItem={(row, todayColumn) => (
                <WeekRow
                  row={row}
                  week={week}
                  todayColumn={todayColumn}
                  counts={counts}
                  listOpened={listOpened}
                  openBar={openBar}
                  onOpenBar={setOpenBar}
                  sheet={sheet}
                  clashing={clashing}
                  {...props}
                />
              )}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );

  const panel = (
    <MyFreeDatesPanel
      search={search}
      update={update}
      today={today}
      sets={open}
      counts={counts}
      freeDays={dayCount(open)}
      bookedDays={dayCount(booked)}
      costs={costs}
      onPickDays={(cost) => {
        onPlan({ hunt: huntOfMark(cost.mark, season), mark: cost.mark });
      }}
      animals={props.animals}
      groups={props.groups}
      hasLocation={props.hasLocation}
      landNames={props.landNames}
      onClearFilters={() => {
        update(CLEAR_BUT_ANIMAL);
      }}
      onOpen={listOpened}
    />
  );

  if (wide) {
    return (
      <div className={classes.mineLayout}>
        {calendar}
        {panel}
      </div>
    );
  }
  return (
    <Stack gap="sm">
      <SegmentedControl
        fullWidth
        aria-label="Availability view"
        value={props.tab}
        onChange={(value) => {
          props.onTab(value === 'dates' ? 'dates' : 'calendar');
        }}
        data={[
          { value: 'calendar', label: 'Calendar' },
          { value: 'dates', label: 'My free dates' },
        ]}
      />
      {props.tab === 'dates' ? panel : calendar}
    </Stack>
  );
}

/** A row's first day, for the Free section's order. */
const dayOf = (row: Row): string =>
  row.kind === 'free' ? row.bar.from : row.kind === 'first' ? row.day : row.bar.from;

function WeekRow({
  row,
  week,
  todayColumn,
  counts,
  listOpened,
  openBar,
  onOpenBar,
  sheet,
  clashing,
  ...props
}: AvailabilityPaneProps & {
  readonly season: number;
  readonly row: Row;
  readonly week: CalendarRange;
  readonly todayColumn: number | null;
  readonly counts: ReadonlyMap<string, number>;
  readonly listOpened: () => void;
  readonly openBar: string | null;
  readonly onOpenBar: (key: string | null) => void;
  readonly sheet: boolean;
  readonly clashing: ReadonlySet<number>;
}): JSX.Element {
  const { search, today, wide, season, plans, onPlan, weaponOrder } = props;
  if (row.kind === 'free') {
    return (
      <FreeDaysBar
        bar={row.bar}
        week={week}
        todayColumn={todayColumn}
        wide={wide}
        count={counts.get(rangeKey(row.bar.range))}
        list={freeListSearch(search, row.bar.range, today)}
        onOpen={listOpened}
      />
    );
  }
  if (row.kind === 'first') {
    return (
      <FirstDayBar
        day={row.day}
        week={week}
        todayColumn={todayColumn}
        wide={wide}
        text={`From ${dayjs(row.day).format('MMM D')} · now pick your last day`}
      />
    );
  }
  const key = `${week.from}|${planBarKey(row.bar)}`;
  return (
    <MyHuntBar
      bar={row.bar}
      week={week}
      todayColumn={todayColumn}
      weaponOrder={weaponOrder}
      wide={wide}
      search={search}
      companions={companions(row.bar.mark, plans.friendHunts)}
      clash={clashing.has(row.bar.mark.hunt_id)}
      season={season}
      planOpen={openBar === key}
      onPlanOpen={(isOpen) => {
        onOpenBar(isOpen ? key : null);
      }}
      sheet={sheet}
      onMore={onPlan}
      onSaved={focusPlanBar}
    />
  );
}

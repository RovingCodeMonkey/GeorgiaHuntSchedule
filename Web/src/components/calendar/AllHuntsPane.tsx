import type { OffSeason } from '@ga-hunts/api/season-phase';
import { Button, Group, Paper, SegmentedControl, Skeleton, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconCalendarOff } from '@tabler/icons-react';
import { useId, useMemo, type JSX } from 'react';
import type { CalendarSpanDto } from '../../api/client';
import { useCalendarMonth, useCalendarSpans } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { markSpan } from '../../calendar/conflicts';
import { conflicted, conflicts, plannedWithin, plansByDay, spanHighlight } from '../../calendar/highlights';
import { sectionSummary, spanKey, spansByAnimal, toCalendarBody } from '../../calendar/spans';
import { legendWeapons } from '../../calendar/weapons';
import { dayTitle, monthRange, weekOf, type CalendarRange } from '../../calendar/window';
import { daysSummary } from '../../marks/days';
import { huntOfMark, markedOnlySentence } from '../../marks/marks';
import { useShowMarks } from '../../marks/useMarks';
import { countLabel, huntTitle } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import { CALENDAR_EVENTS, type CalendarPeriod, type SearchState } from '../../search/schema';
import { narrowsCalendar } from '../../search/seasonOverview';
import { useCalendarOpen } from '../../state/calendarOpen';
import { EmptyState } from '../EmptyState';
import { ActiveChips } from '../filters/ActiveChips';
import { ShowAllHuntsButton, ShowIgnoredButton } from '../marks/ShowMarks';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { LastSeasonNote } from '../season/LastSeason';
import { SeasonBars } from '../season/SeasonOverview';
import classes from './Calendar.module.css';
import type { DrawerTarget } from './CalendarDayDrawer';
import { MonthGrid } from './MonthGrid';
import { PeriodNav } from './PeriodNav';
import { SpanBar } from './SpanBar';
import { SpanHuntRows } from './SpanHuntRows';
import type { CalendarPlans } from './useCalendarPlans';
import type { PlanRequest } from './usePlanSheet';
import { WeaponLegend } from './WeaponLegend';
import { WeekGrid } from './WeekGrid';

/** Past this many bars in a week (over several animals), all but the big game sections start folded. */
const DENSE_BARS = 18;
/** Past this many hunts open on a day, the month offers ways to narrow it down. */
const DENSE_DAY = 30;

const SHOW_CHOICES = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Opens' },
  { value: 'close', label: 'Closes' },
];

const EMPTY_TITLES = {
  week: { all: 'Nothing open this week', open: 'Nothing opens this week', close: 'Nothing closes this week' },
  month: { all: 'Nothing open this month', open: 'Nothing opens this month', close: 'Nothing closes this month' },
} as const;

export interface AllHuntsPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
  readonly onReset: () => void;
  readonly body: ApiSearchBody | null;
  readonly today: string;
  readonly wide: boolean;
  readonly weaponOrder: readonly string[];
  readonly hasLocation: boolean;
  readonly landNames: ReadonlyMap<number, string>;
  readonly on: string;
  readonly period: CalendarPeriod;
  readonly onGo: (on: string | undefined) => void;
  readonly onPeriod: (period: CalendarPeriod) => void;
  readonly plans: CalendarPlans;
  /** Big game: sections that stay open in a busy week, groups listed first in the drawer. */
  readonly primary: ReadonlySet<string>;
  /** Opens a month's day in the drawer (a week's bars open in place). */
  readonly onOpen: (target: DrawerTarget) => void;
  readonly onPlan: (request: PlanRequest) => void;
  /** The hunt year shown (a friend's hunt to join is on it); null until known. */
  readonly season: number | null;
  readonly offSeason: OffSeason | null;
}

/** Whether days with nothing on them show the year's seasons instead: no season is open, and no choice hides hunts. */
function useSeasonsInstead({ offSeason, search }: AllHuntsPaneProps): OffSeason | null {
  const marks = useShowMarks();
  return markedOnlySentence(marks) === null && !narrowsCalendar(search) ? offSeason : null;
}

/**
 * All hunts: the search's hunts by week (bars under a heading per animal, the user's and friends'
 * plans ringed on them) or by month (a cell per day with what opens and closes). The search's
 * filters apply, its dates replaced by the days shown. A bar opens its hunts in place, under it; a
 * month's day opens the drawer.
 */
export function AllHuntsPane(props: AllHuntsPaneProps): JSX.Element {
  const { search, update, period, on, today, onGo, onPeriod } = props;
  return (
    <Stack gap="sm">
      <PeriodNav on={on} today={today} period={period} onGo={onGo} onPeriod={onPeriod}>
        <SegmentedControl
          size="sm"
          aria-label="Show"
          value={search.events ?? 'all'}
          onChange={(value) => {
            update({ events: CALENDAR_EVENTS.find((k) => k === value) }, { replace: true });
          }}
          data={SHOW_CHOICES}
        />
      </PeriodNav>
      {period === 'month' ? <AllMonth {...props} /> : <AllWeek {...props} />}
    </Stack>
  );
}

function Chips(props: AllHuntsPaneProps): JSX.Element {
  return (
    <ActiveChips
      search={props.search}
      datesLabel={null}
      hasLocation={props.hasLocation}
      landNames={props.landNames}
      update={props.update}
      onClearAll={props.onReset}
    />
  );
}

function UndatedNote({ undated }: { readonly undated: number }): JSX.Element | null {
  if (undated === 0) return null;
  return (
    <Text size="xs" c="dimmed">
      {countLabel(undated, 'matching hunt')} without published dates {undated === 1 ? 'is' : 'are'} not on the calendar.
    </Text>
  );
}

function Empty({
  title,
  nextOpen,
  onGo,
  showNext,
}: {
  readonly title: string;
  readonly nextOpen: string | null;
  readonly onGo: (on: string | undefined) => void;
  readonly showNext: boolean;
}): JSX.Element {
  const markedOnly = markedOnlySentence(useShowMarks());
  return (
    <EmptyState
      icon={<IconCalendarOff size={32} opacity={0.5} />}
      title={title}
      action={
        <Group gap="xs" justify="center">
          {nextOpen !== null && showNext && (
            <Button
              variant="light"
              onClick={() => {
                onGo(nextOpen);
              }}
            >
              Next opening: {dayTitle(nextOpen)}
            </Button>
          )}
          <ShowAllHuntsButton />
          <ShowIgnoredButton />
        </Group>
      }
    >
      {markedOnly ?? undefined}
    </EmptyState>
  );
}

function AllWeek(props: AllHuntsPaneProps): JSX.Element {
  const { search, on, today, wide, weaponOrder, plans, primary, onGo } = props;
  const week = useMemo(() => weekOf(on), [on]);
  const body = useMemo(() => (props.body ? toCalendarBody(props.body, week) : null), [props.body, week]);
  const result = useCalendarSpans(body);
  const data = result.data;
  const sections = useMemo(() => spansByAnimal(data?.spans ?? [], search.events), [data, search.events]);
  const legend = useMemo(
    () =>
      legendWeapons(
        sections.flatMap((s) => s.spans),
        weaponOrder,
      ),
    [sections, weaponOrder],
  );
  // Folding waits for big game to be known (the filter options), so it never folds the wrong sections.
  const dense =
    primary.size > 0 && sections.length > 1 && sections.reduce((n, s) => n + s.spans.length, 0) > DENSE_BARS;
  const gridSections = useMemo(
    () =>
      sections.map((s) => ({
        animal: s.animal,
        icon: s.icon,
        items: s.spans,
        ...(dense ? { folded: !primary.has(s.animal), summary: sectionSummary(s.spans) } : {}),
      })),
    [sections, dense, primary],
  );
  const paused = isPausedWithoutData(result);
  const empty = !paused && data !== undefined && !result.isPlaceholderData && sections.length === 0;
  const seasons = useSeasonsInstead(props);
  return (
    <>
      {legend.length > 0 && <WeaponLegend weapons={legend} period="week" />}
      <Chips {...props} />
      {plans.signedIn && <WeekPlans {...props} from={week.from} to={week.to} />}
      {result.error && (
        <QueryErrorAlert
          title="Could not load the calendar"
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      )}
      {props.offSeason === 'ended' && sections.length > 0 && <LastSeasonNote />}
      {!paused && data && !(empty && seasons) && <UndatedNote undated={data.undated} />}
      {!data && result.isLoading && <Skeleton height={360} radius="md" aria-busy />}
      {paused ? (
        <OfflineUnavailableState
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : empty && seasons ? (
        <SeasonBars phase={seasons} today={today} />
      ) : empty ? (
        <Empty
          title={EMPTY_TITLES.week[search.events ?? 'all']}
          nextOpen={data.next_open}
          showNext={search.events !== 'close'}
          onGo={onGo}
        />
      ) : (
        data && (
          <div style={{ opacity: result.isPlaceholderData ? 0.6 : 1, transition: 'opacity 120ms' }}>
            <WeekGrid
              week={week}
              sections={gridSections}
              today={today}
              wide={wide}
              itemKey={spanKey}
              renderItem={(span, todayColumn) => (
                <OpenableBar {...props} span={span} week={week} todayColumn={todayColumn} />
              )}
            />
          </div>
        )
      )}
    </>
  );
}

/** A week's bar and, while it is open, its hunts under it (each closed bar runs no search). */
function OpenableBar({
  span,
  week,
  todayColumn,
  ...props
}: AllHuntsPaneProps & {
  readonly span: CalendarSpanDto;
  readonly week: CalendarRange;
  readonly todayColumn: number | null;
}): JSX.Element {
  const id = useId();
  const key = spanKey(span);
  const expanded = useCalendarOpen((s) => s.open.has(key));
  const toggle = useCalendarOpen((s) => s.toggle);
  const { plans } = props;
  const highlight = plans.signedIn ? spanHighlight(span, plans.marks, plans.friendHunts) : null;
  return (
    <>
      <SpanBar
        span={span}
        week={week}
        todayColumn={todayColumn}
        weaponOrder={props.weaponOrder}
        wide={props.wide}
        highlight={highlight}
        expanded={expanded}
        controls={id}
        onToggle={() => {
          toggle(key);
        }}
      />
      {expanded && (
        <SpanHuntRows
          id={id}
          span={span}
          body={props.body}
          search={props.search}
          wide={props.wide}
          plans={plans}
          highlight={highlight}
          season={props.season}
          onPlan={props.onPlan}
        />
      )}
    </>
  );
}

/**
 * The week's plans, pinned above the bars: the user's Going and shortlisted hunts on these days
 * (⚠ when two Going hunts share a day) and the shown friends' hunts. Each opens the plan sheet: the
 * user's own to change it, a friend's to join.
 */
function WeekPlans({
  from,
  to,
  plans,
  season,
  onPlan,
}: AllHuntsPaneProps & { readonly from: string; readonly to: string }): JSX.Element | null {
  const mine = useMemo(() => plans.marks.filter((m) => plannedWithin(m, from, to)), [plans.marks, from, to]);
  const theirs = useMemo(
    () =>
      plans.friendHunts.filter(
        (t) =>
          t.mark.status === 'going' &&
          plannedWithin(t.mark, from, to) &&
          !plans.marks.some((m) => m.hunt_id === t.mark.hunt_id && m.status === 'going'),
      ),
    [plans.friendHunts, plans.marks, from, to],
  );
  const clashing = useMemo(() => conflicted(conflicts(plans.marks)), [plans.marks]);
  if (season === null || (mine.length === 0 && theirs.length === 0)) return null;
  const range = (m: Parameters<typeof markSpan>[0]): string => daysSummary(markSpan(m) ?? [], 2);
  return (
    <Paper withBorder radius="md" p="xs" component="section" aria-label="Your plans and friends this week">
      <Text size="xs" fw={700} c="dimmed" mb={4}>
        My hunts &amp; friends this week
      </Text>
      <Group gap={6}>
        {mine.map((m) => (
          <UnstyledButton
            key={`m${String(m.hunt_id)}`}
            className={classes.planChip}
            aria-haspopup="dialog"
            onClick={() => {
              onPlan({ hunt: huntOfMark(m, m.season_start_year), mark: m });
            }}
          >
            {clashing.has(m.hunt_id) ? '⚠ ' : ''}
            {m.status === 'going' ? '✓' : '★'} {m.location_name} · {huntTitle(m)} · {range(m)}
          </UnstyledButton>
        ))}
        {theirs.map((t) => (
          <UnstyledButton
            key={`f${t.friend.id}|${String(t.mark.hunt_id)}`}
            className={`${classes.planChip} ${classes.planChipFriend}`}
            aria-haspopup="dialog"
            aria-label={`${t.friend.name}: ${t.mark.location_name} · ${huntTitle(t.mark)} · ${range(t.mark)}; join them`}
            onClick={() => {
              onPlan({
                hunt: huntOfMark(t.mark, season),
                mark: plans.marks.find((m) => m.hunt_id === t.mark.hunt_id) ?? null,
                initialDays: t.mark.days,
                initialStatus: 'going',
              });
            }}
          >
            👥 {t.friend.name}: {t.mark.location_name} · {huntTitle(t.mark)} · {range(t.mark)}
          </UnstyledButton>
        ))}
      </Group>
    </Paper>
  );
}

function AllMonth(props: AllHuntsPaneProps): JSX.Element {
  const { search, update, on, today, wide, plans, onOpen, onGo, hasLocation } = props;
  const range = useMemo(() => monthRange(on), [on]);
  const body = useMemo(() => (props.body ? toCalendarBody(props.body, range) : null), [props.body, range]);
  const result = useCalendarMonth(body);
  const data = result.data;
  const counts = useMemo(() => new Map((data?.days ?? []).map((d) => [d.date, d])), [data]);
  const byDay = useMemo(
    () => (plans.signedIn ? plansByDay(range.days, plans.marks, plans.friendHunts) : new Map()),
    [plans, range.days],
  );
  const inMonth = (data?.days ?? []).filter((d) => d.date.slice(0, 7) === on.slice(0, 7));
  const busiest = Math.max(0, ...inMonth.map((d) => d.open));
  const paused = isPausedWithoutData(result);
  const event = search.events;
  const nothing =
    data !== undefined &&
    !result.isPlaceholderData &&
    inMonth.every((d) => (event === 'open' ? d.opens : event === 'close' ? d.closes : d.open) === 0);
  const seasons = useSeasonsInstead(props);
  return (
    <>
      <Chips {...props} />
      {result.error && (
        <QueryErrorAlert
          title="Could not load the calendar"
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      )}
      {props.offSeason === 'ended' && !paused && busiest > 0 && <LastSeasonNote />}
      {!paused && data && !(nothing && seasons) && <UndatedNote undated={data.undated} />}
      {!paused && busiest > DENSE_DAY && (
        <Group gap="xs" className={classes.narrowBar} role="group" aria-label="Narrow the month">
          <Text size="sm">Lots of hunts open. Narrow it:</Text>
          {hasLocation && (search.radius_miles === undefined || search.radius_miles > 50) && (
            <Button
              size="compact-sm"
              variant="default"
              onClick={() => {
                update({ radius_miles: 50 }, { replace: true });
              }}
            >
              Within 50 mi
            </Button>
          )}
          {!search.animal?.length && !search.animal_group?.length && (
            <Button
              size="compact-sm"
              variant="default"
              onClick={() => {
                update({ animal: ['Deer'] }, { replace: true });
              }}
            >
              Deer
            </Button>
          )}
          {event !== 'open' && (
            <Button
              size="compact-sm"
              variant="default"
              onClick={() => {
                update({ events: 'open' }, { replace: true });
              }}
            >
              Opens only
            </Button>
          )}
          {plans.signedIn && (
            <Button
              size="compact-sm"
              variant="default"
              onClick={() => {
                update({ cal: 'mine', period: undefined }, { replace: true });
              }}
            >
              Switch to My hunts
            </Button>
          )}
        </Group>
      )}
      {!data && result.isLoading && <Skeleton height={360} radius="md" aria-busy />}
      {paused ? (
        <OfflineUnavailableState
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : (
        data && (
          <>
            {nothing && !seasons && (
              <Empty
                title={EMPTY_TITLES.month[event ?? 'all']}
                nextOpen={data.next_open}
                showNext={event !== 'close'}
                onGo={onGo}
              />
            )}
            <div style={{ opacity: result.isPlaceholderData ? 0.6 : 1, transition: 'opacity 120ms' }}>
              <MonthGrid
                range={range}
                month={on}
                counts={counts}
                plans={byDay}
                events={event}
                today={today}
                wide={wide}
                onDay={(day) => {
                  onOpen({ kind: 'day', day });
                }}
              />
            </div>
            {nothing && seasons && <SeasonBars phase={seasons} today={today} />}
          </>
        )
      )}
    </>
  );
}

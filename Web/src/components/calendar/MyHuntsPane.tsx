import { Button, SegmentedControl, Skeleton, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCalendarOff, IconLogin } from '@tabler/icons-react';
import { useRouterState } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { useMe } from '../../auth/session';
import { companions, conflicted, conflicts } from '../../calendar/highlights';
import {
  friendBars,
  mineEmptyTitle,
  myBars,
  myBarsByAnimal,
  myMarks,
  nextPlanned,
  planBarKey,
  undatedCount,
  undatedNote,
  type FriendBar,
  type MyBar,
} from '../../calendar/mine';
import { legendWeapons } from '../../calendar/weapons';
import { dayTitle, holdsMonth, monthOf, weekOf, type CalendarRange } from '../../calendar/window';
import { huntOfMark } from '../../marks/marks';
import { useMyMarks } from '../../marks/useMarks';
import { MINE_CHOICES, type CalendarPeriod, type MineChoice, type SearchState } from '../../search/schema';
import { ButtonLink } from '../ButtonLink';
import { EmptyState } from '../EmptyState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import classes from './Calendar.module.css';
import type { DrawerTarget } from './CalendarDayDrawer';
import { FriendTripBar } from './FriendTripBar';
import { MyHuntBar } from './MyHuntBar';
import { MySeasonPanel } from './MySeasonPanel';
import { PeriodNav } from './PeriodNav';
import type { CalendarPlans } from './useCalendarPlans';
import type { PlanRequest } from './usePlanSheet';
import { WeaponLegend } from './WeaponLegend';
import { WeekGrid, type GridSection } from './WeekGrid';

export interface MyHuntsPaneProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>, options?: { replace?: boolean }) => void;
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
  readonly onOpen: (target: DrawerTarget) => void;
  readonly onPlan: (request: PlanRequest) => void;
}

const SHOW_CHOICES = [
  { value: 'both', label: 'Both' },
  { value: 'going', label: 'Going' },
  { value: 'interested', label: 'Interested' },
];

/** A row in My hunts: one of the user's bars, or a friend's trip to join. */
type Row = { readonly kind: 'mine'; readonly bar: MyBar } | { readonly kind: 'friend'; readonly bar: FriendBar };

const rowKey = (row: Row): string =>
  row.kind === 'mine'
    ? `m${String(row.bar.mark.hunt_id)}|${row.bar.range.from}`
    : `f${row.bar.trip.friend.id}|${String(row.bar.trip.mark.hunt_id)}|${row.bar.range.from}`;

/**
 * My hunts: the user's Interested and Going hunts of the hunt year, by month (the month's weeks
 * stacked; the default) or by week, with the shown friends' Going trips under "Friends' trips" to
 * join, and "My season" beside them (a tab of its own on phones). Only the hunt year and the Both /
 * Going / Interested choice apply, never the search's filters. A day in the header opens that day's
 * plans; a bar opens its small calendar (one at a time), its name the area page.
 */
export function MyHuntsPane(props: MyHuntsPaneProps): JSX.Element {
  const { search, update, today, wide, season, on, period, onGo, onPeriod, plans, onPlan } = props;
  const me = useMe();
  const signedIn = Boolean(me.data?.user);
  const marksQuery = useMyMarks();
  const href = useRouterState({ select: (s) => s.location.href });
  const [tab, setTab] = useState<'calendar' | 'season'>('calendar');
  const show = search.mine;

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

  const panel = season !== null && (
    <MySeasonPanel season={season} marks={plans.marks} trips={plans.trips} onPlan={onPlan} />
  );

  const calendar = (
    <Stack gap="sm" style={{ minWidth: 0 }}>
      <PeriodNav on={on} today={today} period={period} onGo={onGo} onPeriod={onPeriod}>
        <SegmentedControl
          size="sm"
          aria-label="Show"
          value={show ?? 'both'}
          onChange={(value) => {
            update({ mine: MINE_CHOICES.find((c) => c === value) }, { replace: true });
          }}
          data={SHOW_CHOICES}
        />
      </PeriodNav>
      {marksQuery.error && (
        <QueryErrorAlert
          title="Could not load your marks"
          error={marksQuery.error}
          onRetry={() => {
            void marksQuery.refetch();
          }}
        />
      )}
      {marksQuery.isLoading || season === null ? (
        <Skeleton height={360} radius="md" aria-busy />
      ) : (
        <Plans {...props} season={season} show={show} />
      )}
    </Stack>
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
        aria-label="My hunts view"
        value={tab}
        onChange={(value) => {
          setTab(value === 'season' ? 'season' : 'calendar');
        }}
        data={[
          { value: 'calendar', label: 'Calendar' },
          { value: 'season', label: 'My season' },
        ]}
      />
      {tab === 'season' ? panel : calendar}
    </Stack>
  );
}

function Plans({
  season,
  show,
  on,
  period,
  today,
  wide,
  weaponOrder,
  search,
  plans,
  onGo,
  onOpen,
  onPlan,
}: MyHuntsPaneProps & { readonly season: number; readonly show: MineChoice | undefined }): JSX.Element {
  const month = period === 'month';
  const weeks = useMemo(() => (month ? monthOf(on).weeks : [weekOf(on)]), [month, on]);
  const shown = useMemo(() => myMarks(plans.marks, season, show), [plans.marks, season, show]);
  const legend = useMemo(
    () =>
      legendWeapons(
        shown.filter((m) => m.start_date !== null),
        weaponOrder,
      ),
    [shown, weaponOrder],
  );
  const clashing = useMemo(() => conflicted(conflicts(plans.marks)), [plans.marks]);
  const all = useMemo(
    () =>
      weeks.map((week): GridSection<Row>[] => {
        const mine = myBarsByAnimal(myBars(plans.marks, season, show, week)).map((s) => ({
          animal: s.animal,
          icon: s.icon,
          items: s.bars.map((bar): Row => ({ kind: 'mine', bar })),
        }));
        const friends = friendBars(plans.trips, plans.marks, week);
        return friends.length === 0
          ? mine
          : [
              ...mine,
              {
                animal: 'Friends’ trips',
                icon: 'friends' as const,
                items: friends.map((bar): Row => ({ kind: 'friend', bar })),
              },
            ];
      }),
    [weeks, plans.marks, plans.trips, season, show],
  );
  // The bar whose small calendar is open: one at a time, keyed by its week too (a range can cross weeks).
  const [openBar, setOpenBar] = useState<string | null>(null);
  const sheet = useMediaQuery('(max-width: 48em)');
  const nothing = all.every((sections) => sections.length === 0);
  const last = weeks.at(-1);
  const next = last && nothing ? nextPlanned(plans.marks, season, show, last.to) : null;
  const note = undatedNote(undatedCount(plans.marks, season, show));

  if (shown.length === 0 && plans.trips.length === 0) {
    return (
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
    );
  }

  const renderRow = (week: CalendarRange) => (row: Row, todayColumn: number | null) =>
    row.kind === 'mine' ? (
      <MyHuntBar
        bar={row.bar}
        week={week}
        todayColumn={todayColumn}
        weaponOrder={weaponOrder}
        wide={wide}
        search={search}
        companions={companions(row.bar.mark, plans.trips)}
        clash={clashing.has(row.bar.mark.hunt_id)}
        season={season}
        planOpen={openBar === `${week.from}|${planBarKey(row.bar)}`}
        onPlanOpen={(open) => {
          setOpenBar(open ? `${week.from}|${planBarKey(row.bar)}` : null);
        }}
        sheet={sheet}
        onMore={onPlan}
        onSaved={focusPlanBar}
      />
    ) : (
      <FriendTripBar
        bar={row.bar}
        week={week}
        todayColumn={todayColumn}
        weaponOrder={weaponOrder}
        wide={wide}
        season={season}
        onJoin={(bar) => {
          onPlan({
            hunt: huntOfMark(bar.trip.mark, season),
            mark: plans.marks.find((m) => m.hunt_id === bar.trip.mark.hunt_id) ?? null,
            initialDays: bar.trip.mark.days,
            initialStatus: 'going',
          });
        }}
      />
    );

  return (
    <>
      {legend.length > 0 && <WeaponLegend weapons={legend} />}
      {note !== null && (
        <Text size="xs" c="dimmed">
          {note}
        </Text>
      )}
      <Stack gap={month ? 'lg' : 0}>
        {weeks.map((week, i) => (
          <WeekGrid
            key={week.from}
            week={week}
            sections={all[i] ?? []}
            today={today}
            wide={wide}
            itemKey={rowKey}
            dimDay={month ? (day) => !holdsMonth(on, day) : undefined}
            onDay={(day) => {
              onOpen({ kind: 'day', day });
            }}
            empty={
              <Text size="sm" c="dimmed" className={classes.nothingPlanned}>
                Nothing planned
              </Text>
            }
            renderItem={renderRow(week)}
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
    </>
  );
}

/**
 * Focus after a save from the small calendar: the hunt's bar if it is still there (same first day),
 * else its first bar in the period, else the period's heading. Waits a frame for the bars to redraw.
 */
function focusPlanBar(huntId: number, from: string): void {
  requestAnimationFrame(() => {
    const exact = document.querySelector<HTMLElement>(`[data-plan-bar="${String(huntId)}|${from}"]`);
    const any = document.querySelector<HTMLElement>(`[data-plan-bar^="${String(huntId)}|"]`);
    const heading = document.querySelector<HTMLElement>('[data-period-heading]');
    (exact ?? any ?? heading)?.focus();
  });
}

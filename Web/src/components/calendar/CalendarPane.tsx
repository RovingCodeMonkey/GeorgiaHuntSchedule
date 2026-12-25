import type { OffSeason } from '@ga-hunts/api/season-phase';
import { Group, SegmentedControl, Stack } from '@mantine/core';
import { useEffect, useMemo, useState, type JSX } from 'react';
import { useCalendarMonths } from '../../api/queries';
import { bookedDays, freeByMonth, openFreeDays } from '../../calendar/free';
import { firstPlannedDay, monthPlans } from '../../calendar/highlights';
import { toMonthsBody } from '../../calendar/spans';
import { seasonMonths } from '../../calendar/window';
import { useFreeDays } from '../../marks/useFreeDays';
import type { ApiSearchBody } from '../../search/request';
import { calendarOwnPeriod, type CalendarMode, type CalendarPeriod, type SearchState } from '../../search/schema';
import { useCalendarReturn } from '../../state/calendarReturn';
import { AllHuntsPane } from './AllHuntsPane';
import { AvailabilityPane } from './AvailabilityPane';
import { CalendarDayDrawer, type DrawerTarget } from './CalendarDayDrawer';
import { FriendsFilter } from './FriendsFilter';
import { MonthJumpRail } from './MonthJumpRail';
import { MyHuntsPane } from './MyHuntsPane';
import { PlanSheet } from './PlanSheet';
import { useCalendarPlans } from './useCalendarPlans';
import { usePlanSheet } from './usePlanSheet';

/** One of the profile's animal groups (the filter options'): the first is big game. */
interface AnimalGroupOption {
  readonly key: string;
  readonly label: string;
  readonly animals: readonly string[];
}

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
  /** Why nothing is open, while no season is (`ResolvedSearch.offSeason`). */
  readonly offSeason: OffSeason | null;
  /** The profile's animal groups; the first (big game) stays open in a busy week and leads the drawer. */
  readonly animalGroups?: readonly AnimalGroupOption[] | undefined;
  /** The year and side's animals (Availability's animal filter). */
  readonly animals?: readonly string[] | undefined;
}

const MODE_CHOICES = [
  { value: 'all', label: 'All hunts' },
  { value: 'mine', label: 'My hunts' },
  { value: 'availability', label: 'Availability' },
];

const NO_GROUPS: readonly AnimalGroupOption[] = [];
const NO_ANIMALS: readonly string[] = [];

const modeOf = (value: string): CalendarMode | undefined =>
  value === 'mine' || value === 'availability' ? value : undefined;

/**
 * The season calendar, in three modes (signed in; signed out there is only All hunts). All hunts
 * (`cal` absent) opens on a week of bars; My hunts (`cal=mine`) on a month of the user's plans;
 * Availability (`cal=availability`) on a month of the days they can hunt. Each zooms Week / Month
 * (`period`, absent = the mode's own) and shares the hunt year's month rail (August to May); All hunts
 * and My hunts share the Friends choice (in memory only, never the URL), and open days and bars in a
 * drawer and hunts in the plan sheet without leaving the calendar.
 */
export function CalendarPane(props: CalendarPaneProps): JSX.Element {
  const { search, update, today, wide, season } = props;
  const plans = useCalendarPlans(season);
  const planSheet = usePlanSheet();
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const mine = search.cal === 'mine';
  const availability = search.cal === 'availability';
  const ownPeriod = calendarOwnPeriod(search.cal);
  const period = search.period ?? ownPeriod;
  const on = search.on ?? today;
  const groups = props.animalGroups ?? NO_GROUPS;
  const primary = useMemo(() => {
    const [first] = groups;
    return new Set(first ? [first.label, ...first.animals] : []);
  }, [groups]);

  // Back on the calendar: the List's "Back to calendar" has done its job.
  const clearReturn = useCalendarReturn((s) => s.clear);
  useEffect(() => {
    clearReturn();
  }, [clearReturn]);

  const go = (next: string | undefined): void => {
    update({ on: next }, { replace: true });
  };
  const setPeriod = (next: CalendarPeriod): void => {
    update({ period: next === ownPeriod ? undefined : next }, { replace: true });
  };

  // The rail: All hunts counts the search's hunts per month; My hunts reads only the user's plans;
  // Availability their Going hunts and free days.
  const months = useMemo(() => (season === null ? [] : seasonMonths(season)), [season]);
  const allHunts = !mine && !availability;
  const monthsBody = useMemo(() => (props.body && allHunts ? toMonthsBody(props.body) : null), [props.body, allHunts]);
  const monthsResult = useCalendarMonths(monthsBody);
  const railCounts = useMemo(
    () => (!allHunts || !monthsResult.data ? undefined : new Map(monthsResult.data.months.map((m) => [m.month, m]))),
    [allHunts, monthsResult.data],
  );
  const railPlans = useMemo(
    () =>
      plans.signedIn
        ? new Map(
            months.map((first) => {
              const plan = monthPlans(first.slice(0, 7), plans.marks, plans.friendHunts);
              // Availability shows only what books days: no ★ or friends there.
              return [first.slice(0, 7), availability ? { ...plan, interested: 0, friends: 0 } : plan];
            }),
          )
        : undefined,
    [plans.signedIn, plans.marks, plans.friendHunts, months, availability],
  );
  const free = useFreeDays(availability);
  const railFree = useMemo(
    () =>
      availability && season !== null
        ? freeByMonth(openFreeDays(free.days, bookedDays(plans.marks, season), season, today), months)
        : undefined,
    [availability, season, free.days, plans.marks, today, months],
  );
  const pickMonth = (first: string): void => {
    go(period === 'month' || availability ? first : (firstPlannedDay(first.slice(0, 7), plans.marks) ?? first));
  };

  const header = plans.signedIn && (
    <Group gap="xs" justify="space-between">
      <SegmentedControl
        size="sm"
        aria-label="Calendar"
        value={search.cal ?? 'all'}
        onChange={(value) => {
          // Each mode opens on its own zoom: All hunts a week, the others a month.
          update({ cal: modeOf(value), period: undefined }, { replace: true });
        }}
        data={MODE_CHOICES}
      />
      {/* Availability shows no friends. */}
      {!availability && <FriendsFilter friends={plans.friends} shown={plans.shown} onChange={plans.setShown} />}
    </Group>
  );

  const shared = { on, period, onGo: go, onPeriod: setPeriod, plans, onOpen: setDrawer, onPlan: planSheet.open };

  return (
    <Stack gap="sm">
      {header}
      {months.length > 0 && (allHunts || plans.signedIn) && (
        <MonthJumpRail
          months={months}
          on={on}
          counts={railCounts}
          plans={railPlans}
          free={railFree}
          onPick={pickMonth}
        />
      )}
      {availability ? (
        <AvailabilityPane
          search={search}
          update={update}
          body={props.body}
          today={today}
          wide={wide}
          weaponOrder={props.weaponOrder}
          season={season}
          on={on}
          period={period}
          onGo={go}
          onPeriod={setPeriod}
          plans={plans}
          onPlan={planSheet.open}
          animals={props.animals ?? NO_ANIMALS}
          groups={groups}
          hasLocation={props.hasLocation}
          landNames={props.landNames}
        />
      ) : mine ? (
        <MyHuntsPane
          search={search}
          update={update}
          today={today}
          wide={wide}
          weaponOrder={props.weaponOrder}
          season={season}
          {...shared}
        />
      ) : (
        <AllHuntsPane
          search={search}
          update={update}
          onReset={props.onReset}
          body={props.body}
          today={today}
          wide={wide}
          weaponOrder={props.weaponOrder}
          hasLocation={props.hasLocation}
          landNames={props.landNames}
          primary={primary}
          season={season}
          offSeason={props.offSeason}
          {...shared}
        />
      )}
      <CalendarDayDrawer
        target={drawer}
        onClose={() => {
          setDrawer(null);
        }}
        mode={mine ? 'mine' : 'all'}
        body={props.body}
        events={search.events}
        marks={plans.marks}
        friendHunts={plans.friendHunts}
        season={season}
        primary={primary}
        wide={wide}
        search={search}
        onPlan={planSheet.open}
        onBrowseDay={(day) => {
          setDrawer(null);
          update({ cal: undefined, period: undefined, on: day }, { replace: true });
        }}
      />
      <PlanSheet request={planSheet.request} onClose={planSheet.close} />
    </Stack>
  );
}

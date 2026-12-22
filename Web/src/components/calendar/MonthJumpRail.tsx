import { UnstyledButton } from '@mantine/core';
import dayjs from 'dayjs';
import { useId, type JSX } from 'react';
import type { CalendarMonthDto } from '../../api/client';
import type { MonthPlans } from '../../calendar/highlights';
import { countLabel } from '../../search/format';
import classes from './Calendar.module.css';

export interface MonthJumpRailProps {
  /** The hunt year's months, August to May: their first days. */
  readonly months: readonly string[];
  /** The month shown (any day of it). */
  readonly on: string;
  /** All hunts: hunts open and opening in each month (`YYYY-MM`); absent in My hunts or while loading. */
  readonly counts?: ReadonlyMap<string, CalendarMonthDto>;
  /** The user's plans and friends' trips per month (`YYYY-MM`); absent while signed out. */
  readonly plans?: ReadonlyMap<string, MonthPlans>;
  readonly onPick: (month: string) => void;
}

/**
 * The month's spoken name. It starts with the visible text ("Aug"), so voice control finds the button by what it
 * shows, then gives the full month, the year and the marks in words.
 */
function railName(first: string, counts: CalendarMonthDto | undefined, plans: MonthPlans | undefined): string {
  const short = dayjs(first).format('MMM');
  const month = dayjs(first).format('MMMM');
  const year = dayjs(first).format('YYYY');
  // "May" needs no repeat: "May 2026".
  const parts = [short === month ? `${month} ${year}` : `${short}, ${month} ${year}`];
  if (counts) parts.push(counts.open === 0 ? 'no hunts open' : `${countLabel(counts.open, 'hunt')} open`);
  if (plans && plans.going > 0) parts.push(`${String(plans.going)} going`);
  if (plans && plans.interested > 0) parts.push(`${String(plans.interested)} on your shortlist`);
  if (plans && plans.friends > 0) parts.push(countLabel(plans.friends, 'friend’s trip', 'friends’ trips'));
  return parts.join(', ');
}

/**
 * The hunt year's months, August to May, in one scrollable row: a tap opens that month (Month) or
 * its first planned week (Week). Each month shows a dot when hunts matching the filters are open in
 * it (All hunts), "2✓" for Going hunts, "★" for shortlisted ones and "👥" for friends' trips. Its
 * accessible name says all of it in words.
 */
export function MonthJumpRail({ months, on, counts, plans, onPick }: MonthJumpRailProps): JSX.Element {
  const labelId = useId();
  const current = on.slice(0, 7);
  return (
    <div role="group" aria-labelledby={labelId} className={classes.rail}>
      <span id={labelId} className={classes.visuallyHidden}>
        Months
      </span>
      {months.map((first) => {
        const month = first.slice(0, 7);
        const count = counts?.get(month);
        const plan = plans?.get(month);
        const active = month === current;
        return (
          <UnstyledButton
            key={month}
            className={`${classes.railMonth} ${active ? classes.railActive : ''}`}
            aria-pressed={active}
            aria-label={railName(first, count, plan)}
            onClick={() => {
              onPick(first);
            }}
          >
            <span className={classes.railName}>{dayjs(first).format('MMM')}</span>
            <span className={classes.railMarks} aria-hidden>
              {count && count.open > 0 && <span className={classes.railDot}>•</span>}
              {/* Drawn by CSS, so "2✓" stays out of the button's text: its name says "2 going". */}
              {plan && plan.going > 0 && <span className={classes.capWord} data-word={`${String(plan.going)}✓`} />}
              {plan && plan.interested > 0 && <span>★</span>}
              {plan && plan.friends > 0 && <span>👥</span>}
            </span>
          </UnstyledButton>
        );
      })}
    </div>
  );
}

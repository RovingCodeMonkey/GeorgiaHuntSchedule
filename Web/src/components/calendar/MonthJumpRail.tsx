import { UnstyledButton } from '@mantine/core';
import dayjs from 'dayjs';
import { useEffect, useId, useRef, type JSX } from 'react';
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
  /** The user's plans and friends' hunts per month (`YYYY-MM`); absent while signed out. */
  readonly plans?: ReadonlyMap<string, MonthPlans>;
  /** Availability: the user's free days per month (`YYYY-MM`), "8 free". */
  readonly free?: ReadonlyMap<string, number>;
  readonly onPick: (month: string) => void;
}

/**
 * The month's spoken name. It starts with the visible text ("Aug"), so voice control finds the button by what it
 * shows, then gives the full month, the year and the marks in words.
 */
function railName(
  first: string,
  counts: CalendarMonthDto | undefined,
  plans: MonthPlans | undefined,
  free: number | undefined,
): string {
  const short = dayjs(first).format('MMM');
  const month = dayjs(first).format('MMMM');
  const year = dayjs(first).format('YYYY');
  // "May" needs no repeat: "May 2026".
  const parts = [short === month ? `${month} ${year}` : `${short}, ${month} ${year}`];
  if (counts) parts.push(counts.open === 0 ? 'no hunts open' : `${countLabel(counts.open, 'hunt')} open`);
  if (plans && plans.going > 0) parts.push(`${String(plans.going)} going`);
  if (plans && plans.interested > 0) parts.push(`${String(plans.interested)} on your shortlist`);
  if (plans && plans.friends > 0) parts.push(countLabel(plans.friends, 'friend’s hunt', 'friends’ hunts'));
  if (free !== undefined && free > 0) parts.push(`${countLabel(free, 'day')} free`);
  return parts.join(', ');
}

/**
 * The hunt year's months, August to May, in one scrollable row: a tap opens that month (Month) or
 * its first planned week (Week). Each month shows a dot when hunts matching the filters are open in
 * it (All hunts), "2✓" for Going hunts, "★" for shortlisted ones, "👥" for friends' hunts and "8 free"
 * for free days (Availability). Its accessible name says all of it in words. The month shown is
 * scrolled into view (sideways only), so a phone never hides it.
 */
export function MonthJumpRail({ months, on, counts, plans, free, onPick }: MonthJumpRailProps): JSX.Element {
  const labelId = useId();
  const current = on.slice(0, 7);
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = rail.current;
    const active = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !active) return;
    const left = active.offsetLeft - box.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < box.scrollLeft) box.scrollLeft = left;
    else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
  }, [current, free]);
  return (
    <div ref={rail} role="group" aria-labelledby={labelId} className={classes.rail}>
      <span id={labelId} className={classes.visuallyHidden}>
        Months
      </span>
      {months.map((first) => {
        const month = first.slice(0, 7);
        const count = counts?.get(month);
        const plan = plans?.get(month);
        const freeDays = free?.get(month);
        const active = month === current;
        return (
          <UnstyledButton
            key={month}
            className={`${classes.railMonth} ${active ? classes.railActive : ''}`}
            aria-pressed={active}
            aria-label={railName(first, count, plan, freeDays)}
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
              {/* Drawn, not text: the button's name says it in words ("8 days free"). */}
              {freeDays !== undefined && freeDays > 0 && (
                <span className={classes.capWord} data-word={`${String(freeDays)} free`} />
              )}
            </span>
          </UnstyledButton>
        );
      })}
    </div>
  );
}

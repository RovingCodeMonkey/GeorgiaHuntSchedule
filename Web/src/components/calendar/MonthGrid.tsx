import { UnstyledButton } from '@mantine/core';
import dayjs from 'dayjs';
import type { JSX } from 'react';
import type { CalendarDayDto } from '../../api/client';
import { dayFriends, namesLabel, NO_PLANS, type DayPlans } from '../../calendar/highlights';
import { holdsMonth, type CalendarRange } from '../../calendar/window';
import { countLabel } from '../../search/format';
import type { CalendarEventFilter } from '../../search/schema';
import classes from './Calendar.module.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface MonthGridProps {
  /** The grid's days: the month's weeks, Monday first. */
  readonly range: CalendarRange;
  /** A day of the month shown: days outside it are dimmed. */
  readonly month: string;
  /** Hunts open, opening and closing per day (All hunts); undefined in My hunts or while loading. */
  readonly counts?: ReadonlyMap<string, CalendarDayDto>;
  /** The user's plans and friends' trips per day. */
  readonly plans: ReadonlyMap<string, DayPlans>;
  readonly events: CalendarEventFilter | undefined;
  readonly today: string;
  /** Desktop: room for the open count and words. */
  readonly wide: boolean;
  readonly onDay: (day: string) => void;
}

/** What a day's cell says, in words, for screen readers. */
function dayCellName(
  day: string,
  count: CalendarDayDto | undefined,
  plans: DayPlans,
  events: CalendarEventFilter | undefined,
): string {
  const parts: string[] = [];
  if (count) {
    if (events === undefined) parts.push(`${countLabel(count.open, 'hunt')} open`);
    if (events !== 'close' && count.opens > 0) parts.push(`${String(count.opens)} opening`);
    if (events !== 'open' && count.closes > 0) parts.push(`${String(count.closes)} closing`);
  }
  if (plans.going.length > 0) parts.push(`you're going on ${countLabel(plans.going.length, 'hunt')}`);
  if (plans.going.length > 1) parts.push('they overlap');
  if (plans.interested.length > 0) parts.push(`${String(plans.interested.length)} on your shortlist`);
  const friends = dayFriends(plans);
  if (friends.length > 0) parts.push(`friends: ${namesLabel(friends, friends.length)}`);
  return `${dayjs(day).format('dddd, MMM D')}${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`;
}

/**
 * All hunts by month: a cell per day, never listing areas. The top of a cell holds the user's plans
 * (✓ Going, ★ Shortlist, ⚠ two Going hunts the same day, 👥 friends); its foot what changes that day
 * first (▲ opening, ▼ closing), then how many are open, muted (desktop). "Opens" or "Closes" keeps
 * only that change, so steady days are blank. A cell is a button: it opens the day in the drawer.
 */
export function MonthGrid({ range, month, counts, plans, events, today, wide, onDay }: MonthGridProps): JSX.Element {
  return (
    <div className={classes.monthGrid}>
      {WEEKDAYS.map((d) => (
        <span key={d} className={classes.monthWeekday} aria-hidden>
          {d}
        </span>
      ))}
      {range.days.map((day) => {
        const count = counts?.get(day);
        const plan = plans.get(day) ?? NO_PLANS;
        const friends = dayFriends(plan);
        const outside = !holdsMonth(month, day);
        const opens = events !== 'close' && count !== undefined && count.opens > 0;
        const closes = events !== 'open' && count !== undefined && count.closes > 0;
        const names = [classes.dayCell, outside ? classes.outside : '', day === today ? classes.today : ''];
        return (
          <UnstyledButton
            key={day}
            className={names.filter(Boolean).join(' ')}
            aria-label={dayCellName(day, count, plan, events)}
            aria-haspopup="dialog"
            onClick={() => {
              onDay(day);
            }}
          >
            <span className={classes.dayNumber} aria-hidden>
              {dayjs(day).date()}
            </span>
            <span className={classes.dayPlans} aria-hidden>
              {plan.going.length > 0 && (
                <span className={`${classes.pill} ${classes.pillGoing}`}>
                  ✓{plan.going.length > 1 ? String(plan.going.length) : ''}
                </span>
              )}
              {plan.going.length > 1 && <span className={`${classes.pill} ${classes.pillWarn}`}>⚠</span>}
              {plan.interested.length > 0 && <span className={classes.pill}>★</span>}
              {friends.length > 0 && (
                <span className={`${classes.pill} ${classes.pillFriends}`}>
                  👥{wide ? ` ${namesLabel(friends, 1)}` : ''}
                </span>
              )}
            </span>
            <span className={classes.dayCounts} aria-hidden>
              {opens && <strong>▲{count.opens}</strong>}
              {closes && <strong>▼{count.closes}</strong>}
              {wide && events === undefined && count !== undefined && count.open > 0 && (
                <span className={classes.dayOpen}>{count.open.toLocaleString()} open</span>
              )}
            </span>
          </UnstyledButton>
        );
      })}
    </div>
  );
}

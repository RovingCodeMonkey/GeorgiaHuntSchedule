import { UnstyledButton } from '@mantine/core';
import type { JSX } from 'react';
import { friendBarAccessibleName, friendBarLabel, type FriendBar } from '../../calendar/mine';
import { spanColumns } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import classes from './Calendar.module.css';

export interface FriendTripBarProps {
  readonly bar: FriendBar;
  readonly week: CalendarRange;
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  readonly wide: boolean;
  /** Opens the plan sheet on the friend's hunt, with their days picked. */
  readonly onJoin: (bar: FriendBar) => void;
}

/**
 * A friend's Going trip the user hasn't planned: a dotted bar in the weapon's colour under "Friends'
 * trips", its label starting with "👥" and the friend's name. The row is a button: it opens the plan
 * sheet with the friend's days picked, to join in one step.
 */
export function FriendTripBar({ bar, week, todayColumn, weaponOrder, wide, onJoin }: FriendTripBarProps): JSX.Element {
  const { start, end } = spanColumns(bar, week);
  const offset = wide ? 1 : 0;
  const barClass = [classes.bar, classes.friendTrip, bar.opens ? classes.opens : '', bar.closes ? classes.closes : '']
    .filter(Boolean)
    .join(' ');
  return (
    <UnstyledButton
      className={`${classes.track} ${classes.row}`}
      aria-label={friendBarAccessibleName(bar)}
      aria-haspopup="dialog"
      onClick={() => {
        onJoin(bar);
      }}
    >
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label} aria-hidden>
        👥 {friendBarLabel(bar)}
      </span>
      <span
        className={barClass}
        style={{
          ...weaponStyle(weaponColor(bar.trip.mark.weapon_type, weaponOrder)),
          gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}`,
        }}
        aria-hidden
      >
        <span className={bar.opens ? undefined : classes.glyph}>{bar.opens ? '' : '‹'}</span>
        <span className={bar.closes ? undefined : classes.glyph}>{bar.closes ? '' : '›'}</span>
      </span>
    </UnstyledButton>
  );
}

import { Text, UnstyledButton } from '@mantine/core';
import type { JSX } from 'react';
import { areaPageLink } from '../../app/addresses';
import { friendBarAccessibleName, friendBarDetail, type FriendBar } from '../../calendar/mine';
import { spanColumns } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';

export interface FriendHuntBarProps {
  readonly bar: FriendBar;
  readonly week: CalendarRange;
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  readonly wide: boolean;
  /** The hunt year (the area page's). */
  readonly season: number;
  /** Opens the plan sheet on the friend's hunt, with their days picked. */
  readonly onJoin: (bar: FriendBar) => void;
}

/**
 * A friend's Going hunt the user hasn't planned, under "Friends' hunts": two targets, as the user's
 * own bars. The hunt's name links to its area page, with the friend and their days under it; the
 * dotted bar in the weapon's colour reads "Join Sam" and opens the plan sheet with the friend's days
 * picked, to join in one step.
 */
export function FriendHuntBar({
  bar,
  week,
  todayColumn,
  weaponOrder,
  wide,
  season,
  onJoin,
}: FriendHuntBarProps): JSX.Element {
  const { start, end } = spanColumns(bar, week);
  const offset = wide ? 1 : 0;
  const { mark, friend } = bar.friendHunt;
  const barClass = [
    classes.bar,
    classes.planBar,
    classes.friendHunt,
    bar.opens ? classes.opens : '',
    bar.closes ? classes.closes : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={`${classes.track} ${classes.planRow}`}>
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label}>
        <span className={classes.labelMain}>
          👥{' '}
          {mark.public_land_id !== null ? (
            <AnchorLink
              {...areaPageLink(mark.public_land_id, mark.location_name)}
              search={{ season }}
              className={classes.planName}
              fw={600}
              size="sm"
              underline="always"
            >
              {mark.location_name}
            </AnchorLink>
          ) : (
            <Text span fw={600} size="sm">
              {mark.location_name}
            </Text>
          )}
        </span>
        <span className={classes.labelSub}>{friendBarDetail(bar)}</span>
      </span>
      <UnstyledButton
        className={classes.planTarget}
        style={{ gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}` }}
        aria-label={friendBarAccessibleName(bar)}
        aria-haspopup="dialog"
        onClick={() => {
          onJoin(bar);
        }}
      >
        <span className={barClass} style={weaponStyle(weaponColor(mark.weapon_type, weaponOrder))} aria-hidden>
          <span className={bar.opens ? undefined : classes.glyph}>{bar.opens ? '' : '‹'}</span>
          <span className={classes.planWord}>{end > start || wide ? `Join ${friend.name}` : 'Join'}</span>
          <span className={bar.closes ? undefined : classes.glyph}>{bar.closes ? '' : '›'}</span>
        </span>
      </UnstyledButton>
    </div>
  );
}

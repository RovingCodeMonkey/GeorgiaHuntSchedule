import type { JSX } from 'react';
import { myBarAccessibleName, myBarLabel, myBarLink, type MyBar } from '../../calendar/mine';
import { spanColumns } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import { useCalendarReturn } from '../../state/calendarReturn';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';

export interface MyHuntBarProps {
  readonly bar: MyBar;
  readonly week: CalendarRange;
  /** Today's column (1–7) when today is in the week, for its tint. */
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  readonly wide: boolean;
  /** The calendar's search, remembered for the List's "Back to My hunts". */
  readonly search: SearchState;
}

/**
 * One of My hunts' bars: a hunt's days in the week, coloured by weapon, solid for Going and outlined
 * for Interested (the label says which too). Rounded where the range starts or ends this week, flat
 * with ‹ or › where it runs on. The row links to the hunt's area page, or to the List for a hunt
 * without a public land.
 */
export function MyHuntBar({ bar, week, todayColumn, weaponOrder, wide, search }: MyHuntBarProps): JSX.Element {
  const remember = useCalendarReturn((s) => s.set);
  const { start, end } = spanColumns(bar, week);
  const offset = wide ? 1 : 0;
  const barClass = [
    classes.bar,
    bar.opens ? classes.opens : '',
    bar.closes ? classes.closes : '',
    bar.mark.status === 'interested' ? classes.interested : '',
  ]
    .filter(Boolean)
    .join(' ');
  const link = myBarLink(bar);
  const content = (
    <>
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label} aria-hidden>
        {myBarLabel(bar)}
      </span>
      <span
        className={barClass}
        style={{
          ...weaponStyle(weaponColor(bar.mark.weapon_type, weaponOrder)),
          gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}`,
        }}
        aria-hidden
      >
        <span className={bar.opens ? undefined : classes.glyph}>{bar.opens ? '' : '‹'}</span>
        <span className={bar.closes ? undefined : classes.glyph}>{bar.closes ? '' : '›'}</span>
      </span>
    </>
  );
  const shared = {
    className: `${classes.track} ${classes.row}`,
    underline: 'never' as const,
    'aria-label': myBarAccessibleName(bar),
    onClick: () => {
      remember(search);
    },
  };
  return link.kind === 'area' ? (
    <AnchorLink
      to="/area/$publicLandId"
      params={{ publicLandId: String(link.publicLandId) }}
      search={{ season: link.season }}
      {...shared}
    >
      {content}
    </AnchorLink>
  ) : (
    <AnchorLink to="/" search={link.search} {...shared}>
      {content}
    </AnchorLink>
  );
}

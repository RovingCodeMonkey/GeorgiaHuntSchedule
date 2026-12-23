import type { JSX } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { freeSetLabel, huntsLabel, type FreeBar } from '../../calendar/free';
import { spanColumns } from '../../calendar/spans';
import type { CalendarRange } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';

export interface FreeDaysBarProps {
  readonly bar: FreeBar;
  readonly week: CalendarRange;
  /** Today's column (1–7) when today is in the week, for its tint. */
  readonly todayColumn: number | null;
  readonly wide: boolean;
  /** How many hunts the List shows for the set; undefined until it arrives (or when it failed). */
  readonly count: number | undefined;
  /** The List for the set (`freeListSearch`). */
  readonly list: SearchState;
  /** Before leaving: remember the calendar for the List's "Back to Availability". */
  readonly onOpen: () => void;
}

/** The bar's ends: rounded where the set starts or ends this week, ‹ › where it runs on. */
function barClass(bar: Pick<FreeBar, 'opens' | 'closes'>, pending = false): string {
  return [
    classes.bar,
    classes.freeBar,
    bar.opens ? classes.opens : '',
    bar.closes ? classes.closes : '',
    pending ? classes.freePending : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * One set of free days in a week: its days and length beside (or above) a bar in the accent tint with
 * the number of hunts open on them. The whole row links to the List on those dates. A one-day bar on a
 * phone shows the number alone; the row's name still says it all.
 */
export function FreeDaysBar({ bar, week, todayColumn, wide, count, list, onOpen }: FreeDaysBarProps): JSX.Element {
  const { start, end } = spanColumns(bar, week);
  const offset = wide ? 1 : 0;
  const hunts = huntsLabel(count);
  const short = !wide && start === end;
  return (
    <AnchorLink
      {...SEARCH_LINK}
      search={list}
      underline="never"
      c="inherit"
      className={`${classes.track} ${classes.row} ${classes.freeRow}`}
      onClick={onOpen}
    >
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label}>
        <span className={classes.visuallyHidden}>Free: </span>
        {freeSetLabel(bar.range)}
        <span className={classes.visuallyHidden}>, show the hunts</span>
      </span>
      <span className={barClass(bar)} style={{ gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}` }}>
        {!bar.opens && (
          <span className={`${classes.glyph} ${classes.glyphStart}`} aria-hidden>
            ‹
          </span>
        )}
        {hunts !== null && <span>{short && count !== undefined ? String(count) : hunts}</span>}
        {!bar.closes && (
          <span className={`${classes.glyph} ${classes.glyphEnd}`} aria-hidden>
            ›
          </span>
        )}
      </span>
    </AnchorLink>
  );
}

/** The first day picked, waiting for its last: an outlined one-day bar, "From Dec 24 · now pick your last day". */
export function FirstDayBar({
  day,
  week,
  todayColumn,
  wide,
  text,
}: {
  readonly day: string;
  readonly week: CalendarRange;
  readonly todayColumn: number | null;
  readonly wide: boolean;
  readonly text: string;
}): JSX.Element {
  const { start } = spanColumns({ from: day, to: day }, week);
  const offset = wide ? 1 : 0;
  return (
    <div className={`${classes.track} ${classes.planRow}`}>
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label}>{text}</span>
      <span
        className={barClass({ opens: true, closes: true }, true)}
        style={{ gridColumn: `${String(start + offset)} / ${String(start + offset + 1)}` }}
        aria-hidden
      />
    </div>
  );
}

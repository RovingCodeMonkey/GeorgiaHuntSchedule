import type { JSX } from 'react';
import type { CalendarSpanDto } from '../../api/client';
import { spanAccessibleName, spanColumns, spanLabel, spanSearch } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import { withPatch } from '../../search/url';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';

export interface SpanBarProps {
  readonly span: CalendarSpanDto;
  readonly week: CalendarRange;
  /** Today's column (1–7) when today is in the week, for its tint. */
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  /** Desktop: the label in its own column and the cap words inside the bar. */
  readonly wide: boolean;
  /** The current search: the bar links to it in the List view, narrowed to its hunts and days. */
  readonly search: SearchState;
}

/**
 * One bar: from its first to its last day this week, rounded where it opens or closes, flat with
 * ‹ or › where its hunts were already open or keep going. The whole row links to those hunts.
 */
export function SpanBar({ span, week, todayColumn, weaponOrder, wide, search }: SpanBarProps): JSX.Element {
  const { start, end } = spanColumns(span, week);
  const offset = wide ? 1 : 0;
  // Cap words fit inside a bar of two days or more, or one day with a single word.
  const words = wide && (end > start || !(span.opens && span.closes));
  const barClass = [classes.bar, span.opens ? classes.opens : '', span.closes ? classes.closes : '']
    .filter(Boolean)
    .join(' ');
  return (
    <AnchorLink
      to="/"
      search={withPatch<SearchState>(search, spanSearch(span))}
      className={`${classes.track} ${classes.row}`}
      underline="never"
      aria-label={spanAccessibleName(span, week)}
    >
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label} aria-hidden>
        {spanLabel(span)}
      </span>
      <span
        className={barClass}
        style={{
          ...weaponStyle(weaponColor(span.weapon_type, weaponOrder)),
          gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}`,
        }}
        aria-hidden
      >
        <span className={span.opens ? undefined : classes.glyph}>{span.opens ? (words ? 'Opens' : '') : '‹'}</span>
        <span className={span.closes ? undefined : classes.glyph}>{span.closes ? (words ? 'Closes' : '') : '›'}</span>
      </span>
    </AnchorLink>
  );
}

import { Button } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import type { CalendarSpanDto } from '../../api/client';
import {
  AREA_LINES,
  spanAccessibleName,
  spanAreaLines,
  spanAreaSearch,
  spanColumns,
  spanLabel,
  spanSearch,
  spanTitle,
} from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import { countLabel } from '../../search/format';
import type { SearchState } from '../../search/schema';
import { withPatch } from '../../search/url';
import { useCalendarReturn } from '../../state/calendarReturn';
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
 * ‹ or › where its hunts were already open or keep going. The bar's row links to all its hunts; under
 * it, its areas one per line (the first `AREA_LINES`, then "▸ N more areas"), each linking to that
 * area's hunts on the bar's days. Every link remembers the calendar, for the List's "Back to calendar".
 */
export function SpanBar({ span, week, todayColumn, weaponOrder, wide, search }: SpanBarProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const remember = useCalendarReturn((s) => s.set);
  const { start, end } = spanColumns(span, week);
  const offset = wide ? 1 : 0;
  // Cap words fit inside a bar of two days or more, or one day with a single word.
  const words = wide && (end > start || !(span.opens && span.closes));
  const barClass = [classes.bar, span.opens ? classes.opens : '', span.closes ? classes.closes : '']
    .filter(Boolean)
    .join(' ');
  const areas = spanAreaLines(span);
  const shown = expanded ? areas : areas.slice(0, AREA_LINES);
  const hidden = areas.length - AREA_LINES;
  const onFollow = (): void => {
    remember(search);
  };
  return (
    <>
      <AnchorLink
        to="/"
        search={withPatch<SearchState>(search, spanSearch(span))}
        className={`${classes.track} ${classes.row}`}
        underline="never"
        aria-label={spanAccessibleName(span, week)}
        onClick={onFollow}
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
      {areas.length > 0 && (
        <div className={classes.areas}>
          <ul className={classes.areaList} aria-label={`${spanTitle(span)} areas`}>
            {shown.map((name) => (
              <li key={name}>
                <AnchorLink
                  to="/"
                  search={withPatch<SearchState>(search, spanAreaSearch(span, name))}
                  className={classes.areaLink}
                  size="sm"
                  onClick={onFollow}
                >
                  {name}
                </AnchorLink>
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <Button
              variant="subtle"
              size="compact-sm"
              className={classes.areaToggle}
              aria-expanded={expanded}
              leftSection={expanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              onClick={() => {
                setExpanded((e) => !e);
              }}
            >
              {expanded ? 'Fewer areas' : countLabel(hidden, 'more area')}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

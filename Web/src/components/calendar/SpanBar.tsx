import { UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { CalendarSpanDto } from '../../api/client';
import { highlightSentence, namesLabel, type SpanHighlight } from '../../calendar/highlights';
import { capWordsFit, spanAccessibleName, spanColumns, spanLabel } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import classes from './Calendar.module.css';

export interface SpanBarProps {
  readonly span: CalendarSpanDto;
  readonly week: CalendarRange;
  /** Today's column (1–7) when today is in the week, for its tint. */
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  /** Desktop: the label in its own column and the cap words inside the bar. */
  readonly wide: boolean;
  /** The user's and their friends' plans among the bar's hunts; null for none (or signed out). */
  readonly highlight: SpanHighlight | null;
  /** Whether the bar's hunts are open under it. */
  readonly expanded: boolean;
  /** The id of the region its hunts open in (set while open). */
  readonly controls: string;
  /** Opens or closes the bar's hunts under it. */
  readonly onToggle: (span: CalendarSpanDto) => void;
}

/** The pills a highlighted bar's label starts with: "✓ Going", "★ Shortlist", "👥 Sam, Lee". */
function pillTexts(highlight: SpanHighlight): { readonly mine: string | null; readonly friends: string | null } {
  return {
    mine: highlight.going ? '✓ Going' : highlight.interested ? '★ Shortlist' : null,
    friends: highlight.friends.length > 0 ? `👥 ${namesLabel(highlight.friends)}` : null,
  };
}

export function PlanPills({ highlight }: { readonly highlight: SpanHighlight }): JSX.Element {
  const { mine, friends } = pillTexts(highlight);
  return (
    <span className={classes.pills}>
      {mine && <span className={`${classes.pill} ${highlight.going ? classes.pillGoing : ''}`}>{mine}</span>}
      {/* Spaces between the pills and before the label, so the row's text reads as its spoken name does. */}
      {mine && friends && ' '}
      {friends && <span className={`${classes.pill} ${classes.pillFriends}`}>{friends}</span>}
    </span>
  );
}

/**
 * One bar: from its first to its last day this week, rounded where it opens or closes, flat with
 * ‹ or › where its hunts were already open or keep going. The whole row is a button that opens and
 * closes the bar's hunts in place, under it (`aria-expanded`); its label says the weapon and place,
 * then what happens this week and the real ends. A bar holding a hunt the user marked, or one a
 * friend plans, is ringed and its label starts with pills saying so.
 */
export function SpanBar({
  span,
  week,
  todayColumn,
  weaponOrder,
  wide,
  highlight,
  expanded,
  controls,
  onToggle,
}: SpanBarProps): JSX.Element {
  const { start, end } = spanColumns(span, week);
  const offset = wide ? 1 : 0;
  const words = capWordsFit(end - start + 1, span.opens && span.closes, wide);
  const barClass = [classes.bar, span.opens ? classes.opens : '', span.closes ? classes.closes : '']
    .filter(Boolean)
    .join(' ');
  const label = spanLabel(span);
  // The name starts with what the row shows (pills, then the label), so voice control finds it by its words.
  const pills = highlight ? Object.values(pillTexts(highlight)).filter((t) => t !== null) : [];
  const name = [
    [...pills, spanAccessibleName(span, week)].join(' '),
    ...(highlight ? [highlightSentence(highlight)] : []),
  ].join('; ');
  return (
    <UnstyledButton
      className={[classes.track, classes.row, highlight ? classes.highlighted : ''].filter(Boolean).join(' ')}
      aria-label={name}
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      onClick={() => {
        onToggle(span);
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
        <span className={classes.labelText}>
          {expanded ? (
            <IconChevronDown size={16} className={classes.chevron} />
          ) : (
            <IconChevronRight size={16} className={classes.chevron} />
          )}
          <span>
            <span className={classes.labelMain}>
              {highlight && (
                <>
                  <PlanPills highlight={highlight} />{' '}
                </>
              )}
              {label.main}
            </span>{' '}
            <span className={classes.labelSub}>{label.sub}</span>
          </span>
        </span>
      </span>
      <span
        className={barClass}
        style={{
          ...weaponStyle(weaponColor(span.weapon_type, weaponOrder)),
          gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}`,
        }}
        aria-hidden
      >
        {/* The cap words are drawn by CSS (`data-word`): the label already says "Opens Sat", so they stay out
            of the row's text and its spoken name can start with all of what the row shows. */}
        <span
          className={span.opens ? classes.capWord : classes.glyph}
          data-word={span.opens && words ? 'Opens' : undefined}
        >
          {span.opens ? '' : '‹'}
        </span>
        <span
          className={span.closes ? classes.capWord : classes.glyph}
          data-word={span.closes && words ? 'Closes' : undefined}
        >
          {span.closes ? '' : '›'}
        </span>
      </span>
    </UnstyledButton>
  );
}

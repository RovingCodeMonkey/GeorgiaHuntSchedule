import { UnstyledButton } from '@mantine/core';
import { IconCalendarCheck, IconChevronDown, IconChevronRight, IconUsers } from '@tabler/icons-react';
import { useId, useState, type JSX, type ReactNode } from 'react';
import type { AnimalIconKey } from '../../api/client';
import { dayButtonName, dayHeading, type CalendarRange } from '../../calendar/window';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import classes from './Calendar.module.css';

/** One heading's rows: an animal's bars, friends' hunts (`icon: 'friends'`) or free days (`icon: 'free'`). */
export interface GridSection<T> {
  readonly animal: string;
  readonly icon: AnimalIconKey | 'friends' | 'free';
  readonly items: readonly T[];
  /** Starts folded to its heading and `summary` (a busy week's background seasons). */
  readonly folded?: boolean;
  /** What a folded heading says after its name: "12 bars · 340 hunts". */
  readonly summary?: string;
}

export interface WeekGridProps<T> {
  readonly week: CalendarRange;
  readonly sections: readonly GridSection<T>[];
  readonly today: string;
  /** Desktop: a label column beside the days. Phones and tablets: each label on a line above its bar. */
  readonly wide: boolean;
  readonly itemKey: (item: T) => string;
  /** One row (a list item's content); `todayColumn` is today's column (1–7) when today is in the week. */
  readonly renderItem: (item: T, todayColumn: number | null) => ReactNode;
  /** Days drawn dimmed in the header (a stacked month's days of the month before or after). */
  readonly dimDay?: (day: string) => boolean;
  /** Shown under the header when there are no sections (a stacked month's empty week). */
  readonly empty?: ReactNode;
  /** Makes each day in the header a button that opens that day (My hunts' day drawer). */
  readonly onDay?: (day: string) => void;
  /**
   * With `onDay`, each day as a toggle (Availability): its spoken name, whether it is on (free), the
   * first day waiting for its last, and whether it can't be picked (before today, another hunt year).
   */
  readonly dayToggle?: (day: string) => DayToggle;
}

/** One day of the header as a toggle button. */
export interface DayToggle {
  readonly label: string;
  readonly pressed: boolean;
  readonly first?: boolean;
  readonly disabled?: boolean;
}

/**
 * Seven day columns, Monday first, today tinted; then a section per animal (its icon and name) with
 * a row per bar. A section can start folded to a heading button with a summary. The day header is
 * hidden from screen readers unless its days open something (`onDay`): every bar's name says its days.
 */
export function WeekGrid<T>({
  week,
  sections,
  today,
  wide,
  itemKey,
  renderItem,
  dimDay,
  empty,
  onDay,
  dayToggle,
}: WeekGridProps<T>): JSX.Element {
  const todayIndex = week.days.indexOf(today);
  const todayColumn = todayIndex === -1 ? null : todayIndex + 1;
  return (
    <div className={wide ? classes.wide : classes.narrow}>
      <div className={`${classes.track} ${classes.header}`} aria-hidden={onDay ? undefined : true}>
        {wide && <span />}
        {week.days.map((day) => {
          const { weekday, date } = dayHeading(day);
          const names = [classes.weekday, day === today ? classes.today : '', dimDay?.(day) ? classes.outside : ''];
          const className = names.filter(Boolean).join(' ');
          const toggle = onDay ? dayToggle?.(day) : undefined;
          if (onDay && toggle) {
            const toggleClass = [className, classes.dayButton, toggle.pressed ? classes.dayFree : '']
              .concat(toggle.first ? classes.dayFirst : '')
              .filter(Boolean)
              .join(' ');
            return (
              <UnstyledButton
                key={day}
                className={toggleClass}
                aria-label={toggle.label}
                aria-pressed={toggle.pressed}
                disabled={toggle.disabled}
                onClick={() => {
                  onDay(day);
                }}
              >
                {weekday} <strong>{date}</strong>
              </UnstyledButton>
            );
          }
          return onDay ? (
            <UnstyledButton
              key={day}
              className={`${className} ${classes.dayButton}`}
              aria-label={dayButtonName(day)}
              onClick={() => {
                onDay(day);
              }}
            >
              {weekday} <strong>{date}</strong>
            </UnstyledButton>
          ) : (
            <span key={day} className={className}>
              {weekday}
              <strong>{date}</strong>
            </span>
          );
        })}
      </div>
      {sections.length === 0 && empty}
      {sections.map((section) => (
        <AnimalRows
          // A new week (or big game becoming known) starts each section afresh, folded or not.
          key={`${week.from}|${section.animal}|${String(section.folded ?? false)}`}
          section={section}
          itemKey={itemKey}
          renderItem={(item) => renderItem(item, todayColumn)}
        />
      ))}
    </div>
  );
}

function AnimalRows<T>({
  section,
  itemKey,
  renderItem,
}: {
  readonly section: GridSection<T>;
  readonly itemKey: (item: T) => string;
  readonly renderItem: (item: T) => ReactNode;
}): JSX.Element {
  const listId = useId();
  const [open, setOpen] = useState(!section.folded);
  const Icon =
    section.icon === 'friends' ? IconUsers : section.icon === 'free' ? IconCalendarCheck : ANIMAL_ICONS[section.icon];
  const icon = (
    <span aria-hidden style={{ display: 'inline-flex' }}>
      <Icon size={18} stroke={1.75} />
    </span>
  );
  const foldable = section.summary !== undefined;
  return (
    <section className={classes.section} aria-label={section.animal}>
      <h3 className={classes.sectionTitle}>
        {foldable ? (
          <UnstyledButton
            className={classes.foldButton}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => {
              setOpen((o) => !o);
            }}
          >
            {open ? <IconChevronDown size={16} aria-hidden /> : <IconChevronRight size={16} aria-hidden />}
            {icon}
            {section.animal}
            {!open && <span className={classes.foldSummary}>{section.summary}</span>}
          </UnstyledButton>
        ) : (
          <>
            {icon}
            {section.animal}
          </>
        )}
      </h3>
      <ul id={listId} className={classes.list} hidden={!open}>
        {open && section.items.map((item) => <li key={itemKey(item)}>{renderItem(item)}</li>)}
      </ul>
    </section>
  );
}

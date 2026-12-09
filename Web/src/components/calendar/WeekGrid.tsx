import { useId, type JSX, type ReactNode } from 'react';
import type { AnimalIconKey } from '../../api/client';
import { dayHeading, type CalendarRange } from '../../calendar/window';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import classes from './Calendar.module.css';

/** One animal's rows, under its heading: the season calendar's bars, or My hunts' bars. */
export interface GridSection<T> {
  readonly animal: string;
  readonly icon: AnimalIconKey;
  readonly items: readonly T[];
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
}

/**
 * Seven day columns, Monday first, today tinted; then a section per animal (its icon and name) with
 * a row per bar. The day header is hidden from screen readers: every bar's name says its days.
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
}: WeekGridProps<T>): JSX.Element {
  const todayIndex = week.days.indexOf(today);
  const todayColumn = todayIndex === -1 ? null : todayIndex + 1;
  return (
    <div className={wide ? classes.wide : classes.narrow}>
      <div className={`${classes.track} ${classes.header}`} aria-hidden>
        {wide && <span />}
        {week.days.map((day) => {
          const { weekday, date } = dayHeading(day);
          const names = [classes.weekday, day === today ? classes.today : '', dimDay?.(day) ? classes.outside : ''];
          return (
            <span key={day} className={names.filter(Boolean).join(' ')}>
              {weekday}
              <strong>{date}</strong>
            </span>
          );
        })}
      </div>
      {sections.length === 0 && empty}
      {sections.map((section) => (
        <AnimalRows
          key={section.animal}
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
  const headingId = useId();
  const Icon = ANIMAL_ICONS[section.icon];
  return (
    <section className={classes.section} aria-labelledby={headingId}>
      <h3 id={headingId} className={classes.sectionTitle}>
        <span aria-hidden style={{ display: 'inline-flex' }}>
          <Icon size={18} stroke={1.75} />
        </span>
        {section.animal}
      </h3>
      <ul className={classes.list}>
        {section.items.map((item) => (
          <li key={itemKey(item)}>{renderItem(item)}</li>
        ))}
      </ul>
    </section>
  );
}

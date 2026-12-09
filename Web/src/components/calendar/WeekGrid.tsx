import { useId, type JSX } from 'react';
import type { AnimalSection } from '../../calendar/spans';
import { dayHeading, type CalendarRange } from '../../calendar/window';
import type { SearchState } from '../../search/schema';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import classes from './Calendar.module.css';
import { SpanBar } from './SpanBar';

export interface WeekGridProps {
  readonly week: CalendarRange;
  readonly sections: readonly AnimalSection[];
  readonly today: string;
  readonly weaponOrder: readonly string[];
  /** Desktop: a label column beside the days. Phones and tablets: each label on a line above its bar. */
  readonly wide: boolean;
  readonly search: SearchState;
}

/**
 * Seven day columns, Monday first, today tinted; then a section per animal (its icon and name) with
 * a bar per group of hunts. The day header is hidden from screen readers: every bar's name says its days.
 */
export function WeekGrid({ week, sections, today, weaponOrder, wide, search }: WeekGridProps): JSX.Element {
  const todayIndex = week.days.indexOf(today);
  const todayColumn = todayIndex === -1 ? null : todayIndex + 1;
  return (
    <div className={wide ? classes.wide : classes.narrow}>
      <div className={`${classes.track} ${classes.header}`} aria-hidden>
        {wide && <span />}
        {week.days.map((day) => {
          const { weekday, date } = dayHeading(day);
          return (
            <span key={day} className={day === today ? `${classes.weekday} ${classes.today}` : classes.weekday}>
              {weekday}
              <strong>{date}</strong>
            </span>
          );
        })}
      </div>
      {sections.map((section) => (
        <AnimalBars
          key={section.animal}
          section={section}
          week={week}
          todayColumn={todayColumn}
          weaponOrder={weaponOrder}
          wide={wide}
          search={search}
        />
      ))}
    </div>
  );
}

function AnimalBars({
  section,
  ...bar
}: Omit<WeekGridProps, 'sections' | 'today'> & {
  readonly section: AnimalSection;
  readonly todayColumn: number | null;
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
        {section.spans.map((span) => (
          <li key={[span.weapon_type, span.from, span.to, String(span.opens), String(span.closes)].join('|')}>
            <SpanBar span={span} {...bar} />
          </li>
        ))}
      </ul>
    </section>
  );
}

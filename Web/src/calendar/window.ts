import dayjs from 'dayjs';

/** Phones show a week (a list of days), desktops a month (a grid). */
export type CalendarSpan = 'week' | 'month';

/** The days a calendar view shows, Sunday first (inclusive ISO dates). */
export interface CalendarRange {
  readonly from: string;
  readonly to: string;
  readonly days: readonly string[];
}

const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');

/** Every day from `start`, `count` of them. */
function daysFrom(start: dayjs.Dayjs, count: number): CalendarRange {
  const days = Array.from({ length: count }, (_, i) => iso(start.add(i, 'day')));
  return { from: days[0] ?? iso(start), to: days[days.length - 1] ?? iso(start), days };
}

/** The Sunday-to-Saturday week holding `on`. */
export function weekOf(on: string): CalendarRange {
  const day = dayjs(on);
  return daysFrom(day.subtract(day.day(), 'day'), 7);
}

/**
 * The month grid holding `on`: six whole weeks, Sunday first, starting on the week of the 1st.
 * Always 42 days, so the grid keeps its height from month to month.
 */
export function monthGridOf(on: string): CalendarRange {
  const first = dayjs(on).startOf('month');
  return daysFrom(first.subtract(first.day(), 'day'), 42);
}

export function rangeOf(on: string, span: CalendarSpan): CalendarRange {
  return span === 'week' ? weekOf(on) : monthGridOf(on);
}

/** The day one week or month earlier (-1) or later (1). Months step to their 1st. */
export function step(on: string, direction: 1 | -1, span: CalendarSpan): string {
  const day = dayjs(on);
  return span === 'week' ? iso(day.add(direction * 7, 'day')) : iso(day.startOf('month').add(direction, 'month'));
}

/** Whether `day` (e.g. today) is in the week or month shown for `on`. */
export function holdsDay(on: string, day: string, span: CalendarSpan): boolean {
  return span === 'week' ? weekOf(on).days.includes(day) : dayjs(on).isSame(dayjs(day), 'month');
}

/** "September 2026", or a week: "Sep 6 – 12, 2026", "Sep 27 – Oct 3, 2026", "Dec 27, 2026 – Jan 2, 2027". */
export function rangeTitle(on: string, span: CalendarSpan): string {
  if (span === 'month') return dayjs(on).format('MMMM YYYY');
  const { from, to } = weekOf(on);
  const start = dayjs(from);
  const end = dayjs(to);
  if (start.year() !== end.year()) return `${start.format('MMM D, YYYY')} – ${end.format('MMM D, YYYY')}`;
  if (start.month() !== end.month()) return `${start.format('MMM D')} – ${end.format('MMM D, YYYY')}`;
  return `${start.format('MMM D')} – ${end.format('D, YYYY')}`;
}

/** "Sat, Sep 12" */
export function dayTitle(day: string): string {
  return dayjs(day).format('ddd, MMM D');
}

/** Whether `day` is in the month of `on` (days of other months are dimmed on the grid). */
export function inMonth(day: string, on: string): boolean {
  return dayjs(day).isSame(dayjs(on), 'month');
}

/** Day of the month, "12". */
export function dayNumber(day: string): string {
  return String(dayjs(day).date());
}

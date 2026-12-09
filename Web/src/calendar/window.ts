import dayjs from 'dayjs';

/** The days the calendar shows: a Monday-to-Sunday week (inclusive ISO dates). */
export interface CalendarRange {
  readonly from: string;
  readonly to: string;
  readonly days: readonly string[];
}

const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');

/** The Monday-to-Sunday week holding `on` (any day: an old link's `on` opens that day's week). */
export function weekOf(on: string): CalendarRange {
  const day = dayjs(on);
  const start = day.subtract((day.day() + 6) % 7, 'day');
  const days = Array.from({ length: 7 }, (_, i) => iso(start.add(i, 'day')));
  return { from: days[0] ?? iso(start), to: days[6] ?? iso(start), days };
}

/** The day one week earlier (-1) or later (1). */
export function step(on: string, direction: 1 | -1): string {
  return iso(dayjs(on).add(direction * 7, 'day'));
}

/** Whether `day` (e.g. today) is in the week shown for `on`. */
export function holdsDay(on: string, day: string): boolean {
  return weekOf(on).days.includes(day);
}

/** The week: "Sep 7 – 13, 2026", "Sep 28 – Oct 4, 2026", "Dec 28, 2026 – Jan 3, 2027". */
export function rangeTitle(on: string): string {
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

/** A day column's heading: "Sat" and "12". */
export function dayHeading(day: string): { readonly weekday: string; readonly date: string } {
  const d = dayjs(day);
  return { weekday: d.format('ddd'), date: String(d.date()) };
}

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

/** A day button's spoken name, starting with what it shows ("Sat 12"): "Sat 12 September: plans that day". */
export function dayButtonName(day: string): string {
  return `${dayjs(day).format('ddd D MMMM')}: plans that day`;
}

/** A day column's heading: "Sat" and "12". */
export function dayHeading(day: string): { readonly weekday: string; readonly date: string } {
  const d = dayjs(day);
  return { weekday: d.format('ddd'), date: String(d.date()) };
}

/** A month as the calendar stacks it: its first day (YYYY-MM-01) and its Monday-to-Sunday weeks (4 to 6). */
export interface CalendarMonth {
  readonly month: string;
  readonly weeks: readonly CalendarRange[];
}

/** The month holding `on`, as Monday-first weeks: the first holds the 1st, the last the month's last day. */
export function monthOf(on: string): CalendarMonth {
  const first = dayjs(on).startOf('month');
  const last = first.endOf('month');
  const weeks: CalendarRange[] = [];
  for (let week = weekOf(iso(first)); week.from <= iso(last); week = weekOf(step(week.from, 1))) weeks.push(week);
  return { month: iso(first), weeks };
}

/** The first day of the month before (-1) or after (1) the one holding `on`. */
export function stepMonth(on: string, direction: 1 | -1): string {
  return iso(dayjs(on).startOf('month').add(direction, 'month'));
}

/** "September 2026" */
export function monthTitle(on: string): string {
  return dayjs(on).format('MMMM YYYY');
}

/** The days a month's grid shows: Monday of its first week to Sunday of its last (28 to 42 days). */
export function monthRange(on: string): CalendarRange {
  const { weeks } = monthOf(on);
  return { from: weeks[0]?.from ?? on, to: weeks.at(-1)?.to ?? on, days: weeks.flatMap((w) => w.days) };
}

/** The hunt year's months on the rail, August to May: their first days ("2026-08-01" … "2027-05-01"). */
export function seasonMonths(season: number): string[] {
  const august = dayjs(`${String(season)}-08-01`);
  return Array.from({ length: 10 }, (_, i) => iso(august.add(i, 'month')));
}

/** Whether `day` (e.g. today, or a day of a stacked week) is in the month holding `on`. */
export function holdsMonth(on: string, day: string): boolean {
  return on.slice(0, 7) === day.slice(0, 7);
}

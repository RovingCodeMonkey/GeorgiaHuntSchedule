/** Days in short words, as the app writes them (`Web/src/search/format.ts`). Pure. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-09-12" → "Sep 12". */
export const monthDay = (iso: string): string =>
  `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''} ${String(Number(iso.slice(8, 10)))}`;

/** "Sep 12 – Oct 16, 2026", "Dec 19, 2026 – Jan 31, 2027". */
export function dateRange(start: string, end: string): string {
  const [startYear, endYear] = [start.slice(0, 4), end.slice(0, 4)];
  if (start === end) return `${monthDay(start)}, ${startYear}`;
  return `${monthDay(start)}${startYear === endYear ? '' : `, ${startYear}`} – ${monthDay(end)}, ${endYear}`;
}

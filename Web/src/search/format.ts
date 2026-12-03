import dayjs from 'dayjs';

/** 2026 → "2026–2027". */
export function seasonLabel(seasonStartYear: number): string {
  return `${seasonStartYear}–${seasonStartYear + 1}`;
}

/** 2026 → "2026–27" (compact, for the year picker on small screens). */
export function seasonLabelShort(seasonStartYear: number): string {
  return `${seasonStartYear}–${String(seasonStartYear + 1).slice(-2)}`;
}

/** "Sep 12 – Oct 16, 2026", "Sep 5, 2026", "Dec 19, 2026 – Jan 31, 2027", or null when undated. */
export function dateRangeLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const s = dayjs(start);
  const e = dayjs(end);
  if (start === end) return s.format('MMM D, YYYY');
  if (s.year() === e.year()) return `${s.format('MMM D')} – ${e.format('MMM D, YYYY')}`;
  return `${s.format('MMM D, YYYY')} – ${e.format('MMM D, YYYY')}`;
}

/** "Sep 12, 2026", or null when undated. */
export function dateLabel(iso: string | null): string | null {
  return iso ? dayjs(iso).format('MMM D, YYYY') : null;
}

export function milesLabel(miles: number | null): string | null {
  if (miles === null) return null;
  return miles < 10 ? `${miles.toFixed(1)} mi` : `${Math.round(miles)} mi`;
}

export function countLabel(n: number, singular: string, plural = `${singular}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? singular : plural}`;
}

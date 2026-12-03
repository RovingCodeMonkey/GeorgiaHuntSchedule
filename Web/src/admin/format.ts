import { notifications } from '@mantine/notifications';

/** A short success toast. */
export function saved(message: string): void {
  notifications.show({ color: 'green', message });
}

/** "Sep 12, 2026 – Oct 16, 2026", or "Dates not published". */
export function datesLabel(start: string | null, end: string | null): string {
  if (start === null || end === null) return 'Dates not published';
  const fmt = (iso: string): string =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return start === end ? fmt(start) : `${fmt(start)} – ${fmt(end)}`;
}

export function whenLabel(iso: string | null): string {
  return iso === null ? '' : new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

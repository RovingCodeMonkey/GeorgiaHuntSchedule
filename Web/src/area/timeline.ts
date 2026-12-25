/**
 * The area page's season timeline: one row per animal · weapon, a bar per date range, from August
 * to May (widened to fit any hunt outside it). Positions are fractions of the window (0–1). Pure.
 */
import dayjs from 'dayjs';
import type { HuntDto } from '../api/client';
import { huntTitle } from '../search/format';

export interface TimelineWindow {
  /** First day shown (ISO). */
  readonly start: string;
  /** Last day shown (ISO). */
  readonly end: string;
  /** Days shown, both ends included. */
  readonly days: number;
}

export interface TimelineBar {
  readonly hunt: HuntDto;
  readonly left: number;
  readonly width: number;
}

export interface TimelineRow {
  readonly label: string;
  readonly bars: TimelineBar[];
}

export interface Timeline {
  readonly window: TimelineWindow;
  readonly rows: TimelineRow[];
  /** Month labels and where each month starts. */
  readonly months: { readonly label: string; readonly at: number }[];
  /** Today's position, or null when today is outside the window. */
  readonly today: number | null;
  /** Hunts without dates (listed, not drawn). */
  readonly undated: number;
}

const DAY_MS = 86_400_000;

function dayNumber(iso: string): number {
  // UTC midnight: no daylight-saving hour can shift a day.
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS;
}

/** Aug 1 of the hunt year to May 31 after it, widened to whole months around any hunt outside that. */
export function timelineWindow(
  season: number,
  hunts: readonly Pick<HuntDto, 'start_date' | 'end_date'>[],
): TimelineWindow {
  let start = `${String(season)}-08-01`;
  let end = `${String(season + 1)}-05-31`;
  for (const h of hunts) {
    if (h.start_date !== null && h.start_date < start)
      start = dayjs(h.start_date).startOf('month').format('YYYY-MM-DD');
    if (h.end_date !== null && h.end_date > end) end = dayjs(h.end_date).endOf('month').format('YYYY-MM-DD');
  }
  return { start, end, days: dayNumber(end) - dayNumber(start) + 1 };
}

/** Where a day starts, as a fraction of the window (clamped to 0–1). */
export function positionOf(window: TimelineWindow, iso: string): number {
  return Math.min(1, Math.max(0, (dayNumber(iso) - dayNumber(window.start)) / window.days));
}

/** The window from the first day of `from`'s month to the last day of `to`'s. */
export function monthsWindow(from: string, to: string): TimelineWindow {
  const start = dayjs(from).startOf('month').format('YYYY-MM-DD');
  const end = dayjs(to).endOf('month').format('YYYY-MM-DD');
  return { start, end, days: dayNumber(end) - dayNumber(start) + 1 };
}

/** Month labels and where each month starts. */
export function monthTicks(window: TimelineWindow): { label: string; at: number }[] {
  const months: { label: string; at: number }[] = [];
  for (let m = dayjs(window.start); !m.isAfter(dayjs(window.end)); m = m.add(1, 'month')) {
    months.push({ label: m.format('MMM'), at: positionOf(window, m.format('YYYY-MM-DD')) });
  }
  return months;
}

/** Today's position, or null outside the window. */
export function todayAt(window: TimelineWindow, today: string): number | null {
  return today < window.start || today > window.end ? null : positionOf(window, today);
}

export function buildTimeline(season: number, hunts: readonly HuntDto[], today: string): Timeline {
  const window = timelineWindow(season, hunts);
  const rows = new Map<string, TimelineBar[]>();
  let undated = 0;
  for (const h of hunts) {
    if (h.start_date === null || h.end_date === null) {
      undated++;
      continue;
    }
    const left = positionOf(window, h.start_date);
    // The bar covers its last day too.
    const right = positionOf(window, dayjs(h.end_date).add(1, 'day').format('YYYY-MM-DD'));
    const bars = rows.get(huntTitle(h)) ?? [];
    bars.push({ hunt: h, left, width: Math.max(right - left, 1 / window.days) });
    rows.set(huntTitle(h), bars);
  }
  return {
    window,
    // Rows in order of their first opening, like the booklet reads.
    rows: [...rows]
      .map(([label, bars]) => ({ label, bars: bars.sort((a, b) => a.left - b.left) }))
      .sort((a, b) => (a.bars[0]?.left ?? 0) - (b.bars[0]?.left ?? 0) || a.label.localeCompare(b.label)),
    months: monthTicks(window),
    today: todayAt(window, today),
    undated,
  };
}

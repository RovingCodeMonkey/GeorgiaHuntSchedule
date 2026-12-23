import { http, HttpResponse } from 'msw';
import type {
  CalendarMonthResponse,
  CalendarMonthsResponse,
  CalendarRangesResponse,
  CalendarResponse,
  CalendarSpanDto,
} from '../../src/api/client';

/** `count` made-up area names, sorted as the API sends them: "Area 001 WMA", "Area 002 WMA", … */
export function areaNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `Area ${String(i + 1).padStart(3, '0')} WMA`);
}

/**
 * Deer · Archery at 138 areas, opening on Sat Sep 12, 2026 and running past the week (until Oct 16);
 * override any field. Without `names`, the areas get made-up names (`areaNames`).
 */
export function calendarSpan(overrides: Partial<CalendarSpanDto> = {}): CalendarSpanDto {
  return {
    names: areaNames(overrides.areas ?? 138),
    animal: overrides.animal ?? 'Deer',
    group: null,
    animals: [overrides.animal ?? 'Deer'],
    weapon_type: 'Archery',
    icon: 'deer',
    from: '2026-09-12',
    to: '2026-09-12',
    opens: true,
    closes: false,
    first_open: '2026-09-12',
    last_close: '2026-10-16',
    first_close: '2026-10-16',
    areas: 138,
    hunts: 140,
    ...overrides,
  };
}

/**
 * POST /api/hunts/calendar/search over fixed spans: returns those inside the body's week (the
 * fixtures are already clipped to their week). Records each request body in `asked`.
 */
export function calendarHandler(
  spans: readonly CalendarSpanDto[],
  rest: Partial<Omit<CalendarResponse, 'spans'>> = {},
  asked: Record<string, unknown>[] = [],
) {
  return http.post('*/api/hunts/calendar/search', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown> & { from: string; to: string };
    asked.push(body);
    const response: CalendarResponse = {
      spans: spans.filter((s) => s.from >= body.from && s.to <= body.to),
      undated: rest.undated ?? 0,
      next_open: rest.next_open ?? null,
    };
    return HttpResponse.json(response);
  });
}

/**
 * POST /api/hunts/calendar/month/search: every day of the body's window, with `open` from `openOn`
 * (0 when absent). Records each request body in `asked`.
 */
export function calendarMonthHandler(
  openOn: Readonly<Record<string, number>> = {},
  rest: Partial<Omit<CalendarMonthResponse, 'days'>> = {},
  asked: Record<string, unknown>[] = [],
) {
  return http.post('*/api/hunts/calendar/month/search', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown> & { from: string; to: string };
    asked.push(body);
    const days: CalendarMonthResponse['days'][number][] = [];
    for (
      let d = new Date(`${body.from}T00:00:00Z`);
      d <= new Date(`${body.to}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      const date = d.toISOString().slice(0, 10);
      days.push({ date, open: openOn[date] ?? 0, opens: 0, closes: 0 });
    }
    const response: CalendarMonthResponse = { days, undated: rest.undated ?? 0, next_open: rest.next_open ?? null };
    return HttpResponse.json(response);
  });
}

/** POST /api/hunts/calendar/months/search over fixed months. Records each request body in `asked`. */
export function calendarMonthsHandler(months: CalendarMonthsResponse['months'], asked: Record<string, unknown>[] = []) {
  return http.post('*/api/hunts/calendar/months/search', async ({ request }) => {
    asked.push((await request.json()) as Record<string, unknown>);
    const response: CalendarMonthsResponse = { months };
    return HttpResponse.json(response);
  });
}

/**
 * POST /api/hunts/calendar/ranges/search: each range's count from `count` (the range's day count by
 * default). Records each request body in `asked`.
 */
export function calendarRangesHandler(
  count: (range: { from: string; to: string }) => number = (r) =>
    Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1,
  asked: Record<string, unknown>[] = [],
) {
  return http.post('*/api/hunts/calendar/ranges/search', async ({ request }) => {
    const body = (await request.json()) as { ranges: { from: string; to: string }[] };
    asked.push(body);
    const response: CalendarRangesResponse = { ranges: body.ranges.map((r) => ({ ...r, hunts: count(r) })) };
    return HttpResponse.json(response);
  });
}

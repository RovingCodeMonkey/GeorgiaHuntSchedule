import { http, HttpResponse } from 'msw';
import type { CalendarResponse, CalendarSpanDto } from '../../src/api/client';

/**
 * Deer · Archery at 138 areas, opening on Sat Sep 12, 2026 and running past the week (until Oct 16);
 * override any field.
 */
export function calendarSpan(overrides: Partial<CalendarSpanDto> = {}): CalendarSpanDto {
  return {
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
    names: null,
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

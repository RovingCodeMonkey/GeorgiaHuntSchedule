import { http, HttpResponse } from 'msw';
import type { CalendarEventDto, CalendarResponse } from '../../src/api/client';

/** Deer · Archery opening at 138 areas on Sat Sep 12, 2026; override any field. */
export function calendarEvent(overrides: Partial<CalendarEventDto> = {}): CalendarEventDto {
  return {
    date: '2026-09-12',
    kind: 'open',
    animal: overrides.animal ?? 'Deer',
    group: null,
    animals: [overrides.animal ?? 'Deer'],
    weapon_type: 'Archery',
    areas: 138,
    hunts: 140,
    names: null,
    ...overrides,
  };
}

/**
 * POST /api/hunts/calendar/search over fixed events: returns those within the body's window.
 * Records each request body in `asked`.
 */
export function calendarHandler(
  events: readonly CalendarEventDto[],
  rest: Partial<Omit<CalendarResponse, 'events'>> = {},
  asked: Record<string, unknown>[] = [],
) {
  return http.post('*/api/hunts/calendar/search', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown> & { from: string; to: string };
    asked.push(body);
    const response: CalendarResponse = {
      events: events.filter((e) => e.date >= body.from && e.date <= body.to),
      undated: rest.undated ?? 0,
      next_open: rest.next_open ?? null,
    };
    return HttpResponse.json(response);
  });
}

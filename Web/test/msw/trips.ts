/** Trips for tests: a trip builder like the API's answer, and handlers that record what the page sent. */
import type { TripDto, TripPersonDto, TripPlanDto, TripsResponse, TripSummaryDto } from '@ga-hunts/api/rpc';
import { http, HttpResponse } from 'msw';

export const SAM = { id: 'u1', name: 'Sam Hunter', image: null };
export const DALE = { id: 'u2', name: 'Dale Hughes', image: null };
export const MARCUS = { id: 'u3', name: 'Marcus Reed', image: null };
export const KAYLA = { id: 'u4', name: 'Kayla Moss', image: null };

export function person(user: typeof SAM, over: Partial<TripPersonDto> = {}): TripPersonDto {
  return {
    user,
    role: 'member',
    status: 'going',
    from: null,
    to: null,
    stay: 'camp',
    note: '',
    invited_by: null,
    invited_at: null,
    joined_at: '2026-12-01T10:00:00.000Z',
    ...over,
  };
}

const huntBase = {
  season_start_year: 2026,
  animal: 'Deer',
  weapon_type: 'Firearms',
  location_type: 'WMA',
};

/** A hunt plan for everyone: Sam's days on it are `days`. */
export function huntPlan(
  id: number,
  place: string,
  landId: number,
  days: { from: string; to: string },
  over: Partial<TripPlanDto> = {},
): TripPlanDto {
  return {
    id,
    rev: 1,
    kind: 'hunt',
    audience: 'everyone',
    seen_by: 'trip',
    added_by: SAM.id,
    hunt: {
      ...huntBase,
      id: 100 + id,
      public_land_id: landId,
      location_name: place,
      start_date: '2026-12-01',
      end_date: '2027-01-15',
    },
    spot: null,
    name: '',
    note: '',
    public_land: null,
    county: null,
    days: null,
    people: [SAM.id],
    unanswered: [],
    hunt_days: [{ user_id: SAM.id, days: [days] }],
    ...over,
  };
}

/** A pin (for everyone unless `over` says otherwise). */
export function pinPlan(id: number, over: Partial<TripPlanDto> = {}): TripPlanDto {
  return {
    id,
    rev: 1,
    kind: 'tent',
    audience: 'everyone',
    seen_by: 'trip',
    added_by: SAM.id,
    hunt: null,
    spot: { lat: 30.75, lon: -84.85, radius_m: null },
    name: 'Camp, site 14',
    note: '',
    public_land: { id: 7, name: 'Lake Seminole WMA' },
    county: 'Decatur',
    days: null,
    people: [SAM.id],
    unanswered: [],
    hunt_days: [],
    ...over,
  };
}

/** Sam's trip, Dec 26–30: Seminole Dec 26–28, Silver Lake Dec 29, then an open day. */
export function samTrip(over: Partial<TripDto> = {}): TripDto {
  const me = person(SAM, { role: 'maker' });
  return {
    id: 5,
    name: 'Seminole and Silver Lake',
    from: '2026-12-26',
    to: '2026-12-30',
    ended_at: null,
    rev: 3,
    me,
    people: [me],
    plans: [
      huntPlan(1, 'Lake Seminole WMA', 7, { from: '2026-12-26', to: '2026-12-28' }),
      huntPlan(2, 'Silver Lake WMA', 8, { from: '2026-12-29', to: '2026-12-29' }),
    ],
    private_spots: [],
    ...over,
  };
}

/** Sam's trip as the list has it. */
export function tripSummary(over: Partial<TripSummaryDto> = {}): TripSummaryDto {
  return {
    id: 5,
    name: 'Seminole and Silver Lake',
    from: '2026-12-26',
    to: '2026-12-30',
    role: 'maker',
    status: 'going',
    invited_by: null,
    areas: ['Lake Seminole WMA', 'Silver Lake WMA'],
    people: [SAM],
    waiting: [],
    hunt_ids: [101, 102],
    ...over,
  };
}

export const NO_TRIPS: TripsResponse = { now: [], invites: [], coming: [], past: [] };

/** Bodies the page sent, by "METHOD path". */
export interface Sent {
  readonly route: string;
  readonly body: unknown;
}

/** Handlers for one trip and the list; every write records its body in `sent` and answers `answer(body)`. */
export function tripHandlers(
  trip: () => TripDto,
  sent: Sent[],
  options: {
    readonly list?: TripsResponse;
    readonly answer?: (route: string, body: unknown) => Response | undefined;
  } = {},
) {
  const reply = (route: string, body: unknown): Response => {
    sent.push({ route, body });
    return options.answer?.(route, body) ?? HttpResponse.json({ trip: trip() });
  };
  return [
    http.get('*/api/trips', () => HttpResponse.json(options.list ?? NO_TRIPS)),
    http.post('*/api/trips', async ({ request }) => reply('POST /', await request.json())),
    http.get('*/api/trips/:id', () => HttpResponse.json({ trip: trip() })),
    http.patch('*/api/trips/:id', async ({ request }) => reply('PATCH /:id', await request.json())),
    http.delete('*/api/trips/:id', () => reply('DELETE /:id', null)),
    http.post('*/api/trips/:id/items', async ({ request }) => reply('POST items', await request.json())),
    http.patch('*/api/trips/:id/items/:item', async ({ request }) => reply('PATCH item', await request.json())),
    http.delete('*/api/trips/:id/items/:item', async ({ request }) => reply('DELETE item', await request.json())),
    http.put('*/api/trips/:id/items/:item/me', async ({ request }) => reply('PUT item me', await request.json())),
    http.put('*/api/trips/:id/me', async ({ request }) => reply('PUT me', await request.json())),
    http.post('*/api/trips/:id/invites', async ({ request }) => reply('POST invites', await request.json())),
    http.patch('*/api/trips/:id/people/:user', async ({ request, params }) =>
      reply(`PATCH ${String(params.user)}`, await request.json()),
    ),
    http.delete('*/api/trips/:id/people/:user', ({ params }) => reply(`DELETE ${String(params.user)}`, null)),
  ];
}

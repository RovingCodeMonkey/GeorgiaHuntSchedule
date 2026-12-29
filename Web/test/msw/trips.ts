/** Trips for tests: a trip builder like the API's answer, and handlers that record what the page sent. */
import type {
  FollowDto,
  FollowPlanDto,
  TripDto,
  TripEventDto,
  TripFollowerDto,
  TripLateDto,
  TripPersonDto,
  TripPlaceDto,
  TripPlanDto,
  TripQuestionDto,
  TripsResponse,
  TripStatusDto,
  TripSummaryDto,
} from '@ga-hunts/api/rpc';
import { TRIP_USER_HEADER } from '@ga-hunts/api/trip-user';
import { http, HttpResponse, ws } from 'msw';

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
    seen_rev: 0,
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

/** A place someone named: a pin of the trip unless `over` says otherwise. */
export function place(name: string, itemId: number | null, over: Partial<TripPlaceDto> = {}): TripPlaceDto {
  return { kind: 'plan', item_id: itemId, name, area: 'Lake Seminole WMA', ...over };
}

export const HOME_PLACE: TripPlaceDto = { kind: 'home', item_id: null, name: 'Home', area: null };

/** Where someone is. */
export function status(user: typeof SAM, over: Partial<TripStatusDto> = {}): TripStatusDto {
  return {
    user_id: user.id,
    state: 'arrived',
    place: null,
    since: '2026-12-27T19:48:00.000Z',
    back_by: null,
    heard: null,
    received_at: null,
    by_phone: false,
    vehicle: null,
    late: null,
    ...over,
  };
}

/** Someone who said back at camp by 6:30 PM on Dec 27 and is overdue; with `search`, the others are told (9:30 PM). */
export function late(search: TripLateDto['search'] = null, over: Partial<TripLateDto> = {}): TripLateDto {
  return {
    what: 'back',
    at: '2026-12-27T23:30:00.000Z',
    place: place('Camp, site 14', 10),
    asked_at: '2026-12-27T23:30:00.000Z',
    overdue_at: '2026-12-28T00:30:00.000Z',
    told_at: search ? '2026-12-28T02:30:00.000Z' : null,
    search,
    ...over,
  };
}

/** What the others get about someone 3 hours overdue. */
export const SEARCH: NonNullable<TripLateDto['search']> = {
  phone: { lat: 30.7612, lon: -84.8701, accuracy_m: 12, at: '2026-12-27T19:48:00.000Z' },
  counties: ['Seminole'],
  last_online_at: null,
  contact: { phone: '+14045550142', vehicle: 'White Ford F-150', tag: 'ABC 1234' },
  nearby_ask: null,
  sightings: [],
  can_ask_nearby: false,
};

/** "Are you back?", asked at 6:30 PM on Dec 27. */
export function question(over: Partial<TripQuestionDto> = {}): TripQuestionDto {
  return {
    what: 'back',
    at: '2026-12-27T23:30:00.000Z',
    place: place('Camp, site 14', 10),
    step: 1,
    next_at: '2026-12-28T00:30:00.000Z',
    tells_at: '2026-12-28T02:30:00.000Z',
    can_say_not_going: false,
    ...over,
  };
}

/** A line of the log. */
export function logLine(id: number, text: string, over: Partial<TripEventDto> = {}): TripEventDto {
  const at = '2026-12-27T19:48:00.000Z';
  return {
    id,
    kind: 'arrived',
    about: SAM,
    by: SAM,
    text,
    note: '',
    at,
    received_at: null,
    rev: id,
    removed: false,
    photos: [],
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
    now: [],
    home_by: null,
    contact: { phone: '', vehicle: '', tag: '' },
    question: null,
    phone_said_home: null,
    followers: [],
    muted: false,
    unread: 0,
    photo_count: 0,
    allow_nearby_asks: false,
    nearby_asks_enabled: true,
    ...over,
  };
}

/** The key of Mom's link. */
export const MOM_KEY = '21.c2lnbmF0dXJl';

/** Mom follows Sam by a private link, with an email address unless `over` says otherwise. */
export function follower(over: Partial<TripFollowerDto> = {}): TripFollowerDto {
  return {
    id: 21,
    name: 'Mom',
    friend: null,
    email: 'mom@example.org',
    emails_stopped: false,
    opened_at: null,
    key: MOM_KEY,
    ...over,
  };
}

/** Sam's part of the trip as Mom gets it: at the food plot stand since 2:48 PM on Dec 27, back by 6:30 PM. */
export function followed(over: Partial<FollowDto> = {}): FollowDto {
  const plan = (p: TripPlanDto): FollowPlanDto => ({
    id: p.id,
    kind: p.kind,
    hunt: p.hunt,
    spot: p.spot,
    name: p.name,
    public_land: p.public_land,
    county: p.county,
    days: p.days,
    hunt_days: p.hunt_days.flatMap((d) => d.days),
  });
  const line = (id: number, kind: TripEventDto['kind'], text: string, at: string): FollowDto['events'][number] => ({
    id,
    kind,
    text,
    at,
    received_at: null,
  });
  const { user_id: _, ...now } = status(SAM, {
    place: place('Food plot stand', 12),
    back_by: '2026-12-27T23:30:00.000Z',
    vehicle: {
      place: place('Gate 4', 11),
      spot: { lat: 30.7765, lon: -84.8965 },
      note: '',
      since: '2026-12-27T19:48:00.000Z',
    },
  });
  return {
    id: 21,
    person: SAM.name,
    you: 'Mom',
    from: '2026-12-26',
    to: '2026-12-30',
    ended_at: null,
    status: now,
    home_by: '2026-12-31T01:00:00.000Z',
    tells_at: null,
    contact: SEARCH.contact,
    counties: ['Seminole'],
    plans: [
      plan(huntPlan(1, 'Lake Seminole WMA', 7, { from: '2026-12-26', to: '2026-12-28' })),
      plan(pinPlan(10, { days: [{ from: '2026-12-26', to: '2026-12-28' }] })),
      plan(
        pinPlan(12, {
          kind: 'spot',
          name: 'Food plot stand',
          spot: { lat: 30.778, lon: -84.909, radius_m: null },
          days: [{ from: '2026-12-26', to: '2026-12-28' }],
        }),
      ),
    ],
    private_areas: [],
    events: [
      line(1, 'arrived', 'Sam has arrived at Camp, site 14.', '2026-12-26T16:40:00.000Z'),
      line(2, 'leaving', 'Sam is leaving Camp, site 14.', '2026-12-27T19:10:00.000Z'),
      line(3, 'arrived', 'Sam has arrived at Food plot stand.', '2026-12-27T19:48:00.000Z'),
    ],
    can_say_heard: false,
    gets_notices: true,
    nearby_asks_enabled: true,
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

export const NO_TRIPS: TripsResponse = { now: [], invites: [], coming: [], past: [], following: [] };

/** Bodies the page sent, by "METHOD path". */
export interface Sent {
  readonly route: string;
  readonly body: unknown;
}

/** As the site does: what changes something on a trip names its user, or goes no further. */
const namesItsUser = http.all(/[/]api[/]trips([/?]|$)/, ({ request }) =>
  request.method === 'GET' || request.headers.has(TRIP_USER_HEADER)
    ? undefined
    : HttpResponse.json({ error: { code: 'VALIDATION', message: 'This page names no user' } }, { status: 400 }),
);

/** Handlers for one trip and the list; every write records its body in `sent` and answers `answer(body)`. */
export function tripHandlers(
  trip: () => TripDto,
  sent: Sent[],
  options: {
    readonly list?: TripsResponse;
    readonly answer?: (route: string, body: unknown) => Response | undefined;
    /** The log, as `changes?after=0` gives it. */
    readonly log?: () => readonly TripEventDto[];
  } = {},
) {
  const reply = (route: string, body: unknown): Response => {
    sent.push({ route, body });
    return options.answer?.(route, body) ?? HttpResponse.json({ trip: trip() });
  };
  const said = (route: string, body: unknown): Response => {
    sent.push({ route, body });
    return options.answer?.(route, body) ?? HttpResponse.json({ trip: trip(), check_in: { id: 31 } });
  };
  return [
    namesItsUser,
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
    http.get('*/api/trips/:id/changes', ({ request }) =>
      HttpResponse.json({
        rev: trip().rev,
        plan_changed: false,
        events: new URL(request.url).searchParams.get('after') === '0' ? (options.log?.() ?? []) : [],
        removed: [],
        has_more: false,
      }),
    ),
    http.post('*/api/trips/:id/messages', async ({ request }) => {
      const body = await request.json();
      sent.push({ route: 'POST message', body });
      return (
        options.answer?.('POST message', body) ??
        HttpResponse.json({ trip: trip(), message: { id: 41, rev: trip().rev, photos: [] } })
      );
    }),
    http.get('*/api/trips/:id/photos', () => HttpResponse.json({ photos: [] })),
    http.put('*/api/trips/:id/photos/:photoId', ({ params }) =>
      HttpResponse.json({
        photo: { id: Number(params.photoId), width: 800, height: 600, alt: '', ready: true },
      }),
    ),
    http.delete('*/api/trips/:id/messages/:event', ({ params }) =>
      reply(`DELETE message ${String(params.event)}`, null),
    ),
    http.put('*/api/trips/:id/seen', async ({ request }) => {
      const body = (await request.json()) as { rev: number };
      sent.push({ route: 'PUT seen', body });
      return options.answer?.('PUT seen', body) ?? HttpResponse.json({ seen_rev: body.rev });
    }),
    http.post('*/api/trips/:id/check-ins', async ({ request }) => said('POST check-in', await request.json())),
    http.delete('*/api/trips/:id/check-ins/:event', ({ params }) =>
      reply(`DELETE check-in ${String(params.event)}`, null),
    ),
    http.put('*/api/trips/:id/check-ins/:event/place', async ({ request }) => {
      sent.push({ route: 'PUT phone place', body: await request.json() });
      return HttpResponse.json({ saved: true });
    }),
    http.post('*/api/trips/:id/people/:user/heard', async ({ request, params }) =>
      said(`POST heard ${String(params.user)}`, await request.json()),
    ),
    http.post('*/api/trips/:id/due', async ({ request }) => said('POST due', await request.json())),
    http.put('*/api/trips/:id/me/vehicle', async ({ request }) => reply('PUT vehicle', await request.json())),
    http.delete('*/api/trips/:id/people/:user', ({ params }) => reply(`DELETE ${String(params.user)}`, null)),
    http.post('*/api/trips/:id/followers', async ({ request }) => {
      const body = await request.json();
      sent.push({ route: 'POST follower', body });
      return (
        options.answer?.('POST follower', body) ??
        HttpResponse.json({ trip: trip(), follower: { id: trip().followers.at(-1)?.id ?? 0 } })
      );
    }),
    http.delete('*/api/trips/:id/followers/:follower', ({ params }) =>
      reply(`DELETE follower ${String(params.follower)}`, null),
    ),
    // Nobody lets this user follow them on a trip they aren't on, unless a test says so.
    http.get('*/api/trips/:id/following', () =>
      HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'No such trip' } }, { status: 404 }),
    ),
    // Unit tests exercise HTTP fallback unless a test adds its own live WebSocket handler.
    ws.link('*/api/trips/:id/live').addEventListener('connection', ({ client }) => {
      client.close();
    }),
  ];
}

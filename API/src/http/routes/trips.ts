import { zValidator } from '@hono/zod-validator';
import { Hono, type Context, type TypedResponse } from 'hono';
import type { z } from 'zod';
import { NotFoundError, StaleChangeError } from '../../domain/errors.js';
import { linkKeys } from '../../domain/link-keys.js';
import type { DayRange } from '../../domain/mark-days.js';
import type { PhonePlace, TripSpot, TripSummary } from '../../domain/stores.js';
import {
  CheckInBodySchema,
  DueAnswerBodySchema,
  HeardBodySchema,
  MAX_MESSAGES_PER_MIN,
  MessageBodySchema,
  PhonePlaceBodySchema,
  TripSeenBodySchema,
} from '../../domain/trip-events.js';
import {
  nameTellsPlace,
  TripChangesQuerySchema,
  TripCreateBodySchema,
  TripEventParamSchema,
  TripIdParamSchema,
  TripInviteBodySchema,
  TripItemBodySchema,
  TripItemDeleteBodySchema,
  TripItemMeBodySchema,
  TripItemParamSchema,
  TripItemPatchBodySchema,
  TripMeBodySchema,
  TripPatchBodySchema,
  TripPersonBodySchema,
  TripPersonParamSchema,
  TripVehicleBodySchema,
  visibleLog,
  visibleTrip,
  type TripAudience,
  type TripFollowerState,
  type TripItemKind,
  type TripRole,
  type TripSeenBy,
  type TripStay,
  type VisiblePerson,
  type VisiblePlan,
  type VisibleTrip,
} from '../../domain/trips.js';
import { cachedCountyShapes } from '../../infra/data/zone-map-files.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { placeOf, type PinPlace } from '../../services/trips/place.js';
import type { ErrorBody } from '../middleware/error-handler.js';
import { authOrNotFound, requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { onceADay } from '../once-a-day.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import type { FriendDto } from './friends.js';
import { dueAnswerInput } from './answers.js';
import { heardInput } from './follow-dto.js';
import { MARK_WRITE_LIMIT } from './me.js';
import {
  contactDto,
  eventDto,
  huntDto,
  questionDto,
  statusDto,
  type TripContactDto,
  type TripEventDto,
  type TripHuntDto,
  type TripQuestionDto,
  type TripStatusDto,
} from './trip-now-dto.js';

export interface TripPersonDto {
  readonly user: FriendDto;
  readonly role: TripRole;
  readonly status: 'invited' | 'going';
  /** Own dates; null = the trip's. */
  readonly from: string | null;
  readonly to: string | null;
  readonly stay: TripStay;
  /** Someone invited: the note that came with the invite, for them and whoever wrote it (else empty). */
  readonly note: string;
  /** Who asked them, and when, while they haven't answered. */
  readonly invited_by: FriendDto | null;
  readonly invited_at: string | null;
  readonly joined_at: string | null;
  readonly seen_rev: number;
}

/** One plan of a trip: a hunt from the site, or a pin. */
export interface TripPlanDto {
  readonly id: number;
  /** Send it back with a change: a later change by someone else answers 409. */
  readonly rev: number;
  readonly kind: TripItemKind;
  readonly audience: TripAudience;
  readonly seen_by: TripSeenBy;
  /** The user id of whoever owns it now. */
  readonly added_by: string;
  readonly hunt: TripHuntDto | null;
  /** A pin's place; `radius_m` for a general area. */
  readonly spot: { readonly lat: number; readonly lon: number; readonly radius_m: number | null } | null;
  readonly name: string;
  readonly note: string;
  readonly public_land: { readonly id: number; readonly name: string } | null;
  /** A pin's Georgia county (null outside Georgia: show its coordinates). */
  readonly county: string | null;
  /** A pin's days; null = all of the trip (or its people's own dates). */
  readonly days: readonly DayRange[] | null;
  /** User ids of the people in for it. */
  readonly people: readonly string[];
  /** For a hunt for everyone: who hasn't said whether they are in. */
  readonly unanswered: readonly string[];
  /** For a hunt: each person's days on it, inside their own dates. */
  readonly hunt_days: readonly { readonly user_id: string; readonly days: readonly DayRange[] }[];
}

/** A trip as the signed-in user may see it (`visibleTrip`): what they may not see is not in it. */
export interface TripDto {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly ended_at: string | null;
  /** Ask `GET /:id/changes?after=<rev>`; send it back with a change to the name or dates. */
  readonly rev: number;
  readonly me: TripPersonDto;
  readonly people: readonly TripPersonDto[];
  readonly plans: readonly TripPlanDto[];
  /** Others' plans this user may not see: only their area's name (null when in no area). */
  readonly private_spots: readonly { readonly area: string | null }[];
  /** Where each member who checked in is; empty for someone invited. */
  readonly now: readonly TripStatusDto[];
  /** When this user expects to be home from the trip (ISO timestamp). */
  readonly home_by: string | null;
  /** This user's own, for the others if they are 3 hours overdue. */
  readonly contact: TripContactDto;
  readonly question: TripQuestionDto | null;
  /**
   * This user's own phone said that they are home, and nothing was said since. For `PHONE_HOME_UNDO_MS` they can say it isn't
   * so: `DELETE /:id/check-ins/:check_in_id`, and those who were told hear it.
   */
  readonly phone_said_home: { readonly check_in_id: number; readonly at: string } | null;
  /** Those who follow this user from home, and nobody else's. */
  readonly followers: readonly TripFollowerDto[];
  readonly muted: boolean;
  readonly unread: number;
}

/** Someone who follows the signed-in user on a trip (`routes/trip-followers.ts`). */
export interface TripFollowerDto {
  readonly id: number;
  readonly name: string;
  /** A friend on the site; null for someone with a link. */
  readonly friend: FriendDto | null;
  readonly email: string | null;
  /** They stopped the emails. */
  readonly emails_stopped: boolean;
  /** When they last opened the page (to the hour); null: not yet. */
  readonly opened_at: string | null;
  /** For their link, `/t#<key>`; null for a friend. */
  readonly key: string | null;
}

/** Someone the signed-in user follows from home. */
export interface TripFollowingDto {
  readonly trip_id: number;
  readonly person: FriendDto;
  readonly from: string;
  readonly to: string;
  readonly home: boolean;
  readonly overdue: boolean;
}

/** A check-in's answer: the trip as it is now, and the line's id, to take it back or add the phone's place. */
export interface TripCheckInResponse extends TripResponse {
  readonly check_in: { readonly id: number };
}

/** A chat message's answer: the trip as it is now, and the message's id and `rev`. */
export interface TripMessageResponse extends TripResponse {
  readonly message: { readonly id: number; readonly rev: number };
}

/** `PUT /api/trips/:id/seen` answer. */
export interface TripSeenResponse {
  readonly seen_rev: number;
}

/** A change's answer: the trip as it is now, or null once the user is no longer on it. */
export interface TripResponse {
  readonly trip: TripDto | null;
}

/** 409 for a change made on an older `rev`: the current trip comes with it. */
export interface TripStaleBody extends ErrorBody {
  readonly trip: TripDto | null;
}

export interface TripSummaryDto {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly role: TripRole;
  readonly status: 'invited' | 'going';
  readonly invited_by: FriendDto | null;
  readonly areas: readonly string[];
  readonly people: readonly FriendDto[];
  /** Invited, and haven't answered. */
  readonly waiting: readonly FriendDto[];
  /** The hunts on it: those for everyone, and this user's own. */
  readonly hunt_ids: readonly number[];
}

export interface TripsResponse {
  readonly now: readonly TripSummaryDto[];
  readonly invites: readonly TripSummaryDto[];
  readonly coming: readonly TripSummaryDto[];
  readonly past: readonly TripSummaryDto[];
  /** People this user follows from home, on trips they aren't on. */
  readonly following: readonly TripFollowingDto[];
}

export interface TripChangesResponse {
  readonly rev: number;
  /** The plan, people, name or dates changed: fetch the trip again. */
  readonly plan_changed: boolean;
  /** Lines of the log added or changed since, oldest first by when they were tapped. */
  readonly events: readonly TripEventDto[];
  /** Lines taken back since (non-message check-ins). */
  readonly removed: readonly number[];
  /** Whether earlier lines exist before the returned page when `limit` / `before` are passed. */
  readonly has_more: boolean;
}

/** Trip invites send email, so they are fewer than other writes (as hunt invites). */
export const TRIP_INVITE_LIMIT = { name: 'trip-invite-send', max: 30, windowMs: 60 * 60_000 } as const;
/** Chat messages share one 30/min limit per person (HTTP now, WebSocket in PR 2). */
export const TRIP_MESSAGE_LIMIT = { name: 'trip-message-send', max: MAX_MESSAGES_PER_MIN, windowMs: 60_000 } as const;

export const messageLimit = rateLimit({
  ...TRIP_MESSAGE_LIMIT,
  message: 'You are sending messages too fast. Wait a moment.',
});

export const sendLimit = rateLimit({
  ...TRIP_INVITE_LIMIT,
  message: 'You have sent many invites lately. Try again later.',
});
export const writeLimit = rateLimit({
  ...MARK_WRITE_LIMIT,
  message: 'Too many changes in a short time. Wait a moment.',
});

const personDto = (p: VisiblePerson): TripPersonDto => ({
  user: { id: p.user.id, name: p.user.name, image: p.user.image },
  role: p.role,
  status: p.status,
  from: p.from,
  to: p.to,
  stay: p.stay,
  note: p.note,
  invited_by: p.invitedBy && { id: p.invitedBy.id, name: p.invitedBy.name, image: p.invitedBy.image },
  invited_at: p.invitedAt,
  joined_at: p.joinedAt,
  seen_rev: p.seenRev,
});

const planDto = (p: VisiblePlan): TripPlanDto => ({
  id: p.id,
  rev: p.rev,
  kind: p.kind,
  audience: p.audience,
  seen_by: p.seenBy,
  added_by: p.addedBy,
  hunt: p.hunt && huntDto(p.hunt),
  spot: p.spot && { lat: p.spot.lat, lon: p.spot.lon, radius_m: p.spot.radiusM },
  name: p.name,
  note: p.note,
  public_land: p.publicLandId !== null && p.landName !== null ? { id: p.publicLandId, name: p.landName } : null,
  county: p.county,
  days: p.days,
  people: p.people,
  unanswered: p.unanswered,
  hunt_days: p.huntDays.map((d) => ({ user_id: d.userId, days: d.days })),
});

/** `sign` makes the key in a follower's link. */
const tripDto = (t: VisibleTrip, sign: (f: TripFollowerState) => string | null): TripDto => ({
  id: t.id,
  name: t.name,
  from: t.from,
  to: t.to,
  ended_at: t.endedAt,
  rev: t.rev,
  me: personDto(t.me),
  people: t.people.map(personDto),
  plans: t.plans.map(planDto),
  private_spots: t.privateSpots,
  now: t.now.map(statusDto),
  home_by: t.homeBy,
  contact: contactDto(t.contact),
  question: t.question && questionDto(t.question),
  phone_said_home: t.phoneSaidHome && { check_in_id: t.phoneSaidHome.eventId, at: t.phoneSaidHome.at },
  followers: t.followers.map((f) => ({
    id: f.id,
    name: f.name,
    friend: f.friend && { id: f.friend.id, name: f.friend.name, image: f.friend.image },
    email: f.email,
    emails_stopped: f.emailsStopped,
    opened_at: f.lastOpenedAt,
    key: f.friend === null ? sign(f) : null,
  })),
  muted: t.muted,
  unread: t.unread,
});

const summaryDto = (s: TripSummary): TripSummaryDto => ({
  id: s.id,
  name: s.name,
  from: s.from,
  to: s.to,
  role: s.role,
  status: s.status,
  invited_by: s.invitedBy,
  areas: s.areas,
  people: s.people,
  waiting: s.waiting,
  hunt_ids: s.huntIds,
});

/** The trip as the signed-in user sees it now; null once they aren't on it. */
export async function viewOf(c: Context<AppEnv>, tripId: number): Promise<TripDto | null> {
  const userId = c.var.session.user.id;
  const { config, stores } = c.var.deps;
  const state = await stores.trips.get(tripId, userId);
  const view = state && visibleTrip(state, { userId });
  if (!view) return null;
  const keys = config.auth && linkKeys(config.auth);
  return tripDto(view, (f) => keys?.sign('follow', f.id, f.nonce) ?? null);
}

/** A change's answer, typed for the RPC client: the trip, or 409 with the current trip. */
type ChangeResponse =
  (Response & TypedResponse<TripResponse, 200, 'json'>) | (Response & TypedResponse<TripStaleBody, 409, 'json'>);

/**
 * Runs a change and answers with the trip as it is then. A change made on an older `rev` answers 409 with the
 * current trip, so the page can show what the other person did ("Dale changed this a moment ago").
 */
async function change(c: Context<AppEnv>, tripId: number, work: () => Promise<unknown>): Promise<ChangeResponse> {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof StaleChangeError)) throw error;
    const body: TripStaleBody = {
      error: { code: 'STALE', message: error.message, requestId: c.get('requestId') },
      trip: await viewOf(c, tripId),
    };
    return c.json(body, 409);
  }
  return c.json<TripResponse>({ trip: await viewOf(c, tripId) }) as unknown as ChangeResponse;
}

async function placeAt(c: Context<AppEnv>, spot: { lat: number; lon: number }): Promise<PinPlace> {
  const counties = await cachedCountyShapes(c.var.deps.config.seedDir);
  return placeOf(c.var.deps.stores, counties, spot.lat, spot.lon);
}

/** Where a phone was, with its Georgia county. */
async function phonePlace(c: Context<AppEnv>, body: z.output<typeof PhonePlaceBodySchema>): Promise<PhonePlace> {
  return {
    lat: body.lat,
    lon: body.lon,
    accuracyM: body.accuracy_m === undefined ? null : Math.round(body.accuracy_m),
    at: body.at ?? null,
    county: (await placeAt(c, body)).county,
  };
}

/** A pin's spot with the land and county under it, worked out here so the store stays free of map files. */
async function spotOf(
  c: Context<AppEnv>,
  spot: { lat: number; lon: number; radius_m?: number | undefined },
): Promise<TripSpot> {
  const place = await placeAt(c, spot);
  return {
    lat: spot.lat,
    lon: spot.lon,
    radiusM: spot.radius_m ?? null,
    publicLandId: place.publicLandId,
    county: place.county,
  };
}

/**
 * Emails each friend newly invited (once a day per sender, trip and friend), unless they turned emails off. The
 * email says the trip's dates, never its places, and its name only when that doesn't say where it is. Failures are
 * logged by the sender, never thrown.
 */
async function emailInvites(c: Context<AppEnv>, tripId: number, invited: readonly string[]): Promise<void> {
  if (invited.length === 0) return;
  const me = c.var.session.user;
  const auth = authOrNotFound(c);
  const trip = await c.var.deps.stores.trips.get(tripId, me.id);
  if (!trip) return;
  const places = trip.items.flatMap((i) => [i.landName, i.hunt?.locationName, i.county, i.name]);
  const name = nameTellsPlace(
    trip.name,
    places.filter((p) => p !== null && p !== undefined),
  )
    ? null
    : trip.name;
  await Promise.all(
    invited.map(async (toId) => {
      if (!(await onceADay(c.var.deps.stores, `trip-invite:${me.id}:${String(tripId)}:${toId}`))) return;
      const to = await c.var.deps.stores.friends.noticeEmail(toId);
      if (!to) return;
      await auth.sendTripInviteNotice(to, tripId, { sender: me.name, trip: name, from: trip.from, to: trip.to });
    }),
  );
}

/**
 * Trips of the signed-in user, under /api/trips (404 with sign-in off, 401 signed out). Personal: never cached,
 * never audited. Someone not on a trip gets a 404 for it, never a 403, so an id says nothing. A pin's place
 * travels only in a request body. Every answer goes through `visibleTrip`.
 *
 * Followers from home have their own file (`trip-followers.ts`).
 *
 * GET    /                         { now, invites, coming, past, following }
 * POST   /                         { name, from, to, hunts: [{ hunt_id, days? }], invite?, note? } → { trip }
 * GET    /:tripId                  { trip }
 * GET    /:tripId/changes?after=n  { rev, plan_changed, events, removed }: the log's lines since that `rev`
 * POST   /:tripId/check-ins        { client_id, what, where?, at, sent_at?, back_by?, vehicle?, note?, phone? } → { trip, check_in }
 * DELETE /:tripId/check-ins/:id    takes one's own line back, within 10 seconds; "home safe" from one's phone, within a day
 * PUT    /:tripId/check-ins/:id/place { lat, lon, accuracy_m?, at? }: the phone's place, once; only in `search`
 * POST   /:tripId/people/:userId/heard { client_id, how: out | home, back_by? } → { trip, check_in }
 * POST   /:tripId/due              { client_id, answer: back | later | not_going, at, sent_at? } → { trip, check_in }
 * PUT    /:tripId/me/vehicle       { spot, seen_by?, note? }
 * PATCH  /:tripId                  { rev, name?, from?, to? } (editors)
 * DELETE /:tripId                  (the maker)
 * POST   /:tripId/items            a hunt { kind: 'hunt', hunt_id, audience, … } or a pin { kind, spot, … }
 * PATCH  /:tripId/items/:itemId    { rev, … }
 * DELETE /:tripId/items/:itemId    { rev }
 * PUT    /:tripId/items/:itemId/me { on }
 * PUT    /:tripId/me               { status: going | declined | left, from?, to?, stay?, hunts?, note?, home_by?,
 *                                    phone?, vehicle?, tag? }
 * POST  /:tripId/invites          { user_ids, note? } (editors; friends only)
 * PATCH  /:tripId/people/:userId   { can_edit } (the maker)
 * DELETE /:tripId/people/:userId   (the maker)
 */
export const tripRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/', async (c) => {
    const { trips, followers } = c.var.deps.stores;
    const userId = c.var.session.user.id;
    const lists = await trips.list(userId, georgiaToday());
    const following = await followers.following(userId, new Date());
    return c.json<TripsResponse>({
      following: following.map((f) => ({
        trip_id: f.tripId,
        person: { id: f.person.id, name: f.person.name, image: f.person.image },
        from: f.from,
        to: f.to,
        home: f.home,
        overdue: f.overdue,
      })),
      now: lists.now.map(summaryDto),
      invites: lists.invites.map(summaryDto),
      coming: lists.coming.map(summaryDto),
      past: lists.past.map(summaryDto),
    });
  })
  .post('/', sendLimit, writeLimit, zValidator('json', TripCreateBodySchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const { id, invited } = await c.var.deps.stores.trips.create(
      c.var.session.user.id,
      {
        name: body.name,
        from: body.from,
        to: body.to,
        hunts: body.hunts.map((h) => ({ huntId: h.hunt_id, days: h.days })),
        invite: body.invite ?? [],
        note: body.note ?? '',
      },
      georgiaToday(),
    );
    await emailInvites(c, id, invited);
    return c.json<TripResponse>({ trip: await viewOf(c, id) });
  })
  .get('/:tripId', zValidator('param', TripIdParamSchema, rejectInvalid), async (c) => {
    const trip = await viewOf(c, c.req.valid('param').tripId);
    if (!trip) throw new NotFoundError('No such trip');
    return c.json<TripResponse>({ trip });
  })
  .get(
    '/:tripId/changes',
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('query', TripChangesQuerySchema, rejectInvalid),
    async (c) => {
      const { after, limit, before } = c.req.valid('query');
      const found = await c.var.deps.stores.trips.changes(c.req.valid('param').tripId, c.var.session.user.id, after, {
        limit,
        before,
      });
      if (!found) throw new NotFoundError('No such trip');
      const viewer = { userId: c.var.session.user.id };
      const log = found.log && visibleLog(found.log.trip, found.log.events, viewer, after);
      let events = log?.events ?? [];
      let hasMore = false;
      if (before !== undefined) {
        const pivot = events.find((e) => e.id === before);
        events = pivot
          ? events.filter((e) => e.at < pivot.at || (e.at === pivot.at && e.id < pivot.id))
          : events.filter((e) => e.id < before);
      }
      if (limit !== undefined && events.length > limit) {
        hasMore = true;
        events = events.slice(-limit);
      }
      return c.json<TripChangesResponse>({
        rev: found.rev,
        plan_changed: found.planChanged,
        events: events.map(eventDto),
        removed: log?.removed ?? [],
        has_more: hasMore,
      });
    },
  )
  .post(
    '/:tripId/messages',
    messageLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', MessageBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const message = await c.var.deps.stores.trips.say(tripId, c.var.session.user.id, {
        clientId: body.client_id,
        text: body.text,
        at: body.at,
        sentAt: body.sent_at ?? null,
      });
      return c.json<TripMessageResponse>({ trip: await viewOf(c, tripId), message });
    },
  )
  .delete(
    '/:tripId/messages/:eventId',
    writeLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      await c.var.deps.stores.trips.removeMessage(tripId, eventId, c.var.session.user.id);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .put(
    '/:tripId/seen',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripSeenBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const { seenRev } = await c.var.deps.stores.trips.markSeen(
        tripId,
        c.var.session.user.id,
        c.req.valid('json').rev,
      );
      return c.json<TripSeenResponse>({ seen_rev: seenRev });
    },
  )
  .post(
    '/:tripId/check-ins',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', CheckInBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const { where, vehicle, phone, ...body } = c.req.valid('json');
      const id = await c.var.deps.stores.trips.checkIn(tripId, c.var.session.user.id, {
        clientId: body.client_id,
        what: body.what,
        where: where && 'item_id' in where ? { itemId: where.item_id } : (where ?? null),
        at: body.at,
        sentAt: body.sent_at ?? null,
        backBy: body.back_by ?? null,
        vehicle: vehicle && 'item_id' in vehicle ? { itemId: vehicle.item_id } : (vehicle ?? null),
        note: body.note ?? '',
        phone: phone ? await phonePlace(c, phone) : null,
      });
      return c.json<TripCheckInResponse>({ trip: await viewOf(c, tripId), check_in: { id } });
    },
  )
  .delete(
    '/:tripId/check-ins/:eventId',
    writeLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      await c.var.deps.stores.trips.undoCheckIn(tripId, eventId, c.var.session.user.id);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .put(
    '/:tripId/check-ins/:eventId/place',
    writeLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    zValidator('json', PhonePlaceBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      const place = await phonePlace(c, c.req.valid('json'));
      await c.var.deps.stores.trips.savePhonePlace(tripId, eventId, c.var.session.user.id, place);
      return c.json({ saved: true as const });
    },
  )
  .post(
    '/:tripId/due',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', DueAnswerBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const id = await c.var.deps.stores.trips.answerDue(
        tripId,
        c.var.session.user.id,
        dueAnswerInput(c.req.valid('json')),
      );
      return c.json<TripCheckInResponse>({ trip: await viewOf(c, tripId), check_in: { id } });
    },
  )
  .post(
    '/:tripId/people/:userId/heard',
    writeLimit,
    zValidator('param', TripPersonParamSchema, rejectInvalid),
    zValidator('json', HeardBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, userId } = c.req.valid('param');
      const body = c.req.valid('json');
      const id = await c.var.deps.stores.trips.heard(tripId, c.var.session.user.id, userId, heardInput(body));
      return c.json<TripCheckInResponse>({ trip: await viewOf(c, tripId), check_in: { id } });
    },
  )
  .put(
    '/:tripId/me/vehicle',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripVehicleBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const { spot, seen_by, note } = c.req.valid('json');
      const place = await placeAt(c, spot);
      await c.var.deps.stores.trips.setVehicle(tripId, c.var.session.user.id, {
        spot,
        area: place.landName ?? (place.county === null ? null : `${place.county} County`),
        seenBy: seen_by ?? 'trip',
        note: note ?? '',
      });
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .patch(
    '/:tripId',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripPatchBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      return change(c, tripId, () =>
        c.var.deps.stores.trips.update(tripId, c.var.session.user.id, {
          rev: body.rev,
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.from !== undefined ? { from: body.from } : {}),
          ...(body.to !== undefined ? { to: body.to } : {}),
        }),
      );
    },
  )
  .delete('/:tripId', writeLimit, zValidator('param', TripIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.trips.remove(c.req.valid('param').tripId, c.var.session.user.id);
    return c.json<TripResponse>({ trip: null });
  })
  .post(
    '/:tripId/items',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripItemBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const shared = {
        audience: body.audience,
        people: body.people ?? [],
        seenBy: body.seen_by ?? 'trip',
        note: body.note ?? '',
      };
      const userId = c.var.session.user.id;
      if (body.kind === 'hunt') {
        await c.var.deps.stores.trips.addItem(tripId, userId, { ...shared, kind: 'hunt', huntId: body.hunt_id });
      } else {
        await c.var.deps.stores.trips.addItem(tripId, userId, {
          ...shared,
          kind: body.kind,
          spot: await spotOf(c, body.spot),
          name: body.name ?? '',
          days: body.days ?? null,
        });
      }
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .patch(
    '/:tripId/items/:itemId',
    writeLimit,
    zValidator('param', TripItemParamSchema, rejectInvalid),
    zValidator('json', TripItemPatchBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, itemId } = c.req.valid('param');
      const body = c.req.valid('json');
      const spot = body.spot && (await spotOf(c, body.spot));
      return change(c, tripId, () =>
        c.var.deps.stores.trips.updateItem(tripId, itemId, c.var.session.user.id, {
          rev: body.rev,
          kind: body.kind,
          spot,
          name: body.name,
          note: body.note,
          days: body.days,
          audience: body.audience,
          people: body.people,
          seenBy: body.seen_by,
        }),
      );
    },
  )
  .delete(
    '/:tripId/items/:itemId',
    writeLimit,
    zValidator('param', TripItemParamSchema, rejectInvalid),
    zValidator('json', TripItemDeleteBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, itemId } = c.req.valid('param');
      const { rev } = c.req.valid('json');
      return change(c, tripId, () => c.var.deps.stores.trips.removeItem(tripId, itemId, c.var.session.user.id, rev));
    },
  )
  .put(
    '/:tripId/items/:itemId/me',
    writeLimit,
    zValidator('param', TripItemParamSchema, rejectInvalid),
    zValidator('json', TripItemMeBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, itemId } = c.req.valid('param');
      await c.var.deps.stores.trips.setItemMe(tripId, itemId, c.var.session.user.id, c.req.valid('json').on);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .put(
    '/:tripId/me',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripMeBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const { home_by: homeBy, ...body } = c.req.valid('json');
      await c.var.deps.stores.trips.setMe(tripId, c.var.session.user.id, { ...body, homeBy });
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .post(
    '/:tripId/invites',
    sendLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripInviteBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const { invited } = await c.var.deps.stores.trips.invite(
        tripId,
        c.var.session.user.id,
        body.user_ids,
        body.note ?? '',
      );
      await emailInvites(c, tripId, invited);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .patch(
    '/:tripId/people/:userId',
    writeLimit,
    zValidator('param', TripPersonParamSchema, rejectInvalid),
    zValidator('json', TripPersonBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, userId } = c.req.valid('param');
      await c.var.deps.stores.trips.setPerson(tripId, c.var.session.user.id, userId, c.req.valid('json').can_edit);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  )
  .delete(
    '/:tripId/people/:userId',
    writeLimit,
    zValidator('param', TripPersonParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, userId } = c.req.valid('param');
      await c.var.deps.stores.trips.removePerson(tripId, c.var.session.user.id, userId);
      return c.json<TripResponse>({ trip: await viewOf(c, tripId) });
    },
  );

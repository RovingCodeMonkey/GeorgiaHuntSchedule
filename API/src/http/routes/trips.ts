import { upgradeWebSocket } from '@hono/node-server';
import { zValidator } from '@hono/zod-validator';
import { Hono, type Context, type MiddlewareHandler, type TypedResponse } from 'hono';
import { z } from 'zod';
import { NotFoundError, RateLimitedError, StaleChangeError, ValidationError } from '../../domain/errors.js';
import { linkKeys } from '../../domain/link-keys.js';
import type { DayRange } from '../../domain/mark-days.js';
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTO_UPLOADS_PER_HOUR,
  MAX_THUMB_BYTES,
  PHOTO_CACHE_SECONDS,
  thumbKey,
} from '../../domain/photos.js';
import type { PhonePlace, TripSpot, TripSummary } from '../../domain/stores.js';
import {
  CheckInBodySchema,
  DueAnswerBodySchema,
  HeardBodySchema,
  MAX_MESSAGES_PER_MIN,
  MAX_REPORTS_PER_HOUR,
  MessageBodySchema,
  PhonePlaceBodySchema,
  ReportMessageBodySchema,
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
import { createPhotoStore, sanitizeUploadToTempFile, uploadTempDir } from '../../infra/photos/index.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { placeOf, type PinPlace } from '../../services/trips/place.js';
import { createMessageRateLimiter } from '../../services/trips/message-limit.js';
import type { ErrorBody } from '../middleware/error-handler.js';
import { authOrNotFound, requireSession } from '../middleware/auth.js';
import { ownPages } from '../middleware/own-pages.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { onceADay } from '../once-a-day.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import type { FriendDto } from './friends.js';
import { dueAnswerInput } from './answers.js';
import { heardInput } from './follow-dto.js';
import { MARK_WRITE_LIMIT } from './me.js';
import { previewDto, type NearbyAskCreateResponse, type NearbyAskPreviewDto } from './nearby.js';
import {
  contactDto,
  eventDto,
  huntDto,
  questionDto,
  statusDto,
  type TripContactDto,
  type TripEventDto,
  type TripHuntDto,
  type TripPhotoDto,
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
  readonly photo_count: number;
  readonly allow_nearby_asks: boolean;
  readonly nearby_asks_enabled: boolean;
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

/** A chat message's answer: the trip as it is now, and the message's id, `rev`, and pending photo slots. */
export interface TripMessageResponse extends TripResponse {
  readonly message: { readonly id: number; readonly rev: number; readonly photos: readonly TripPhotoDto[] };
}

export interface TripPhotoUploadResponse {
  readonly photo: TripPhotoDto;
}

export interface TripPhotoListItemDto {
  readonly id: number;
  readonly event_id: number;
  readonly at: string;
  readonly by_name: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

export interface TripPhotosResponse {
  readonly photos: readonly TripPhotoListItemDto[];
}

/** `PUT /api/trips/:id/seen` answer. */
export interface TripSeenResponse {
  readonly seen_rev: number;
}

/** `POST /api/trips/:id/messages/:eventId/report` answer. */
export interface TripReportResponse {
  readonly report_id: number;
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
/** Chat messages share one 30/min limit per person across HTTP and WebSocket paths. */
export const TRIP_MESSAGE_LIMIT = { name: 'trip-message-send', max: MAX_MESSAGES_PER_MIN, windowMs: 60_000 } as const;
/** Photo uploads are capped at 60 full uploads per hour per person. */
export const TRIP_PHOTO_UPLOAD_LIMIT = {
  name: 'trip-photo-upload',
  max: MAX_PHOTO_UPLOADS_PER_HOUR,
  windowMs: 60 * 60_000,
} as const;
/** Message reports are capped at 10 per hour per person. */
export const TRIP_REPORT_LIMIT = {
  name: 'trip-message-report',
  max: MAX_REPORTS_PER_HOUR,
  windowMs: 60 * 60_000,
} as const;
const reportLimit = rateLimit({
  ...TRIP_REPORT_LIMIT,
  message: 'You have sent many reports lately. Try again later.',
});

const TripPhotoParamSchema = TripIdParamSchema.extend({ photoId: z.coerce.number().int().positive() });
const TripPhotoQuerySchema = z.object({
  size: z.enum(['full', 'thumb']).default('full'),
  download: z.enum(['1']).optional(),
});

const photoFullLimit = rateLimit({
  ...TRIP_PHOTO_UPLOAD_LIMIT,
  message: 'You have uploaded many photos lately. Try again later.',
});
const photoThumbLimit = rateLimit({
  name: 'trip-photo-thumb-upload',
  max: MAX_PHOTO_UPLOADS_PER_HOUR * 2,
  windowMs: 60 * 60_000,
  message: 'You have uploaded many photos lately. Try again later.',
});
/** The pictures being stored right now, per set of stores (one server, so its memory is enough). */
const uploading = new WeakMap<object, Set<string>>();

/**
 * Runs `store` unless the same picture is on its way already: both would pass the "not there yet" check, and write one key.
 * The phone tries again after the wait, and then hears that the picture is there.
 */
async function onePhotoAtATime<T>(stores: object, key: string, store: () => Promise<T>): Promise<T> {
  const busy = uploading.get(stores) ?? new Set();
  uploading.set(stores, busy);
  if (busy.has(key)) throw new RateLimitedError('This photo is still being uploaded', 5);
  busy.add(key);
  try {
    return await store();
  } finally {
    busy.delete(key);
  }
}

const photoUploadLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const isThumb = c.req.query('size') === 'thumb';
  return (isThumb ? photoThumbLimit : photoFullLimit)(c, next);
};

const fallbackMessageLimiter = createMessageRateLimiter();

export const messageLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const userId = c.var.session.user.id;
  const limiter = c.var.deps.messageLimiter ?? c.var.deps.tripLive?.messageLimiter ?? fallbackMessageLimiter;
  if (!limiter.allow(userId)) {
    throw new RateLimitedError('You are sending messages too fast. Wait a moment.', limiter.retryAfterSeconds(userId));
  }
  await next();
};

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
  photo_count: t.photoCount,
  allow_nearby_asks: t.allowNearbyAsks,
  nearby_asks_enabled: true,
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
  const dto = tripDto(view, (f) => keys?.sign('follow', f.id, f.nonce) ?? null);
  return { ...dto, nearby_asks_enabled: config.nearbyAsks };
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
  const trip = await viewOf(c, tripId);
  if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
  return c.json<TripResponse>({ trip }) as unknown as ChangeResponse;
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
    await next();
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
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
    '/:tripId/live',
    ownPages,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    async (c, next) => {
      const { tripId } = c.req.valid('param');
      const userId = c.var.session.user.id;
      const state = await c.var.deps.stores.trips.get(tripId, userId);
      if (!state) throw new NotFoundError('No such trip');
      const member = state.members.find((m) => m.user.id === userId);
      if (member?.status !== 'going') {
        return c.json({ error: { code: 'FORBIDDEN', message: 'Join the trip first' } }, 403);
      }
      const hub = c.var.deps.tripLive;
      if (!hub?.canAccept(userId)) {
        return c.json({ error: { code: 'UNAVAILABLE', message: 'Live connection unavailable' } }, 503);
      }
      await next();
    },
    upgradeWebSocket((rawContext) => {
      const c = rawContext as Context<AppEnv>;
      const tripId = Number(c.req.param('tripId'));
      const userId = c.var.session.user.id;
      const hub = c.var.deps.tripLive;
      const headers = new Headers(c.req.raw.headers);
      let handlers: ReturnType<NonNullable<typeof hub>['attach']> | null = null;
      return {
        onOpen(_evt, ws) {
          if (!hub || !ws.raw) {
            ws.close(1012, 'Unavailable');
            return;
          }
          handlers = hub.attach(tripId, userId, headers, ws.raw);
        },
        onMessage(evt) {
          if (typeof evt.data === 'string' || evt.data instanceof ArrayBuffer || evt.data instanceof Uint8Array) {
            handlers?.onMessage(evt.data);
          }
        },
        onClose() {
          handlers?.onClose();
        },
        onError() {
          handlers?.onError();
        },
      };
    }),
  )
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
        photos: (body.photos ?? []).map((p) => ({ width: p.width, height: p.height, alt: p.alt ?? '' })),
        at: body.at,
        sentAt: body.sent_at ?? null,
      });
      const photos: TripPhotoDto[] = message.photos.map((p) => ({
        id: p.id,
        width: p.width,
        height: p.height,
        alt: p.alt,
        ready: p.ready,
      }));
      const trip = await viewOf(c, tripId);
      const hub = c.var.deps.tripLive;
      if (hub && trip) {
        const me = trip.me.user;
        hub.broadcastMessage(
          tripId,
          {
            id: message.id,
            kind: 'message',
            about: me,
            by: me,
            text: body.text,
            note: '',
            at: body.at,
            received_at: null,
            rev: message.rev,
            removed: false,
            photos,
          },
          message.rev,
        );
      }
      return c.json<TripMessageResponse>({ trip, message: { id: message.id, rev: message.rev, photos } });
    },
  )
  .get('/:tripId/photos', zValidator('param', TripIdParamSchema, rejectInvalid), async (c) => {
    const { tripId } = c.req.valid('param');
    const items = await c.var.deps.stores.trips.listUploadedPhotos(tripId, c.var.session.user.id);
    if (!items) throw new NotFoundError('No such trip');
    return c.json<TripPhotosResponse>({
      photos: items.map((p) => ({
        id: p.id,
        event_id: p.eventId,
        at: p.at,
        by_name: p.byName,
        alt: p.alt,
        width: p.width,
        height: p.height,
        bytes: p.bytes,
      })),
    });
  })
  .put(
    '/:tripId/photos/:photoId',
    photoUploadLimit,
    zValidator('param', TripPhotoParamSchema, rejectInvalid),
    zValidator('query', TripPhotoQuerySchema, rejectInvalid),
    async (c) => {
      const { tripId, photoId } = c.req.valid('param');
      const { size } = c.req.valid('query');
      const userId = c.var.session.user.id;
      const contentType = (c.req.header('content-type') ?? '').toLowerCase();
      if (!contentType.startsWith('image/jpeg')) {
        throw new ValidationError('Only JPEG photos can be uploaded');
      }
      const { config, stores } = c.var.deps;
      const completed = await onePhotoAtATime(stores, `${String(photoId)}:${size}`, async () => {
        const slot = await stores.trips.preparePhotoUpload(tripId, photoId, userId, size);
        const photoStore = c.var.deps.photoStore ?? createPhotoStore(config);
        const maxBytes = size === 'thumb' ? MAX_THUMB_BYTES : MAX_PHOTO_BYTES;
        const sanitized = await sanitizeUploadToTempFile(c.req.raw.body, maxBytes, uploadTempDir(config.tripPhotosDir));
        const objectKey = size === 'thumb' ? thumbKey(slot.storageKey) : slot.storageKey;
        try {
          await photoStore.putFromFile(objectKey, sanitized.filePath, sanitized.bytes, sanitized.sha256);
        } finally {
          await sanitized.cleanup();
        }
        const done = await stores.trips.completePhotoUpload(tripId, photoId, userId, size, sanitized.bytes);
        if (!done) {
          // The message went while the picture was on its way. Never reached for a picture others can see.
          await photoStore.deleteObject(objectKey).catch(() => undefined);
          throw new NotFoundError('No such photo');
        }
        return done;
      });
      if (size === 'full') {
        const hub = c.var.deps.tripLive;
        if (hub) {
          const e = completed.event;
          hub.broadcastMessage(
            tripId,
            {
              id: e.id,
              kind: 'message',
              about: e.about,
              by: e.by,
              text: e.note,
              note: '',
              at: e.at,
              received_at: null,
              rev: e.rev,
              removed: e.removed,
              photos: (e.photos ?? []).map((p) => ({
                id: p.id,
                width: p.width,
                height: p.height,
                alt: p.alt,
                ready: p.ready,
              })),
            },
            completed.rev,
          );
        }
      }
      const p = completed.photo;
      return c.json<TripPhotoUploadResponse>({
        photo: { id: p.id, width: p.width, height: p.height, alt: p.alt, ready: p.ready },
      });
    },
  )
  .get(
    '/:tripId/photos/:photoId',
    zValidator('param', TripPhotoParamSchema, rejectInvalid),
    zValidator('query', TripPhotoQuerySchema, rejectInvalid),
    async (c) => {
      const { tripId, photoId } = c.req.valid('param');
      const { size, download } = c.req.valid('query');
      const found = await c.var.deps.stores.trips.getPhotoForRead(tripId, photoId, c.var.session.user.id);
      if (!found) throw new NotFoundError('No such photo');
      const photoStore = c.var.deps.photoStore ?? createPhotoStore(c.var.deps.config);
      const objectKey = size === 'thumb' && found.hasThumb ? thumbKey(found.storageKey) : found.storageKey;
      const stored = await photoStore.getStream(objectKey);
      if (!stored) throw new NotFoundError('No such photo');
      const headers = new Headers({
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': `private, max-age=${String(PHOTO_CACHE_SECONDS)}`,
        'Content-Disposition': `${download === '1' ? 'attachment' : 'inline'}; filename="trip-photo-${String(photoId)}.jpg"`,
      });
      if (stored.size > 0) headers.set('Content-Length', String(stored.size));
      return new Response(stored.stream, { status: 200, headers });
    },
  )
  .delete(
    '/:tripId/messages/:eventId',
    writeLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      await c.var.deps.stores.trips.removeMessage(tripId, eventId, c.var.session.user.id);
      void c.var.deps.photoDeleter?.flush();
      const trip = await viewOf(c, tripId);
      const hub = c.var.deps.tripLive;
      if (hub && trip) {
        const found = await c.var.deps.stores.trips.changes(tripId, c.var.session.user.id, 0);
        const raw = found?.log?.events.find((e) => e.id === eventId);
        if (raw) {
          hub.broadcastMessage(
            tripId,
            {
              id: raw.id,
              kind: 'message',
              about: raw.about,
              by: raw.by,
              text: '',
              note: '',
              at: raw.at,
              received_at: null,
              rev: raw.rev,
              removed: true,
            },
            trip.rev,
          );
        } else {
          hub.broadcastNews(tripId, trip.rev);
        }
      }
      return c.json<TripResponse>({ trip });
    },
  )
  .post(
    '/:tripId/messages/:eventId/report',
    reportLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    zValidator('json', ReportMessageBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      const { reason } = c.req.valid('json');
      const created = await c.var.deps.stores.reports.create(tripId, eventId, c.var.session.user.id, reason);
      await authOrNotFound(c).sendMessageReportNotice(
        { reportId: created.id, hasPhotos: created.hasPhotos },
        c.var.deps.config.contactEmail,
      );
      return c.json<TripReportResponse>({ report_id: created.id }, 201);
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
      c.var.deps.tripLive?.broadcastSeen(tripId, c.var.session.user.id, seenRev);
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripCheckInResponse>({ trip, check_in: { id } });
    },
  )
  .delete(
    '/:tripId/check-ins/:eventId',
    writeLimit,
    zValidator('param', TripEventParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, eventId } = c.req.valid('param');
      await c.var.deps.stores.trips.undoCheckIn(tripId, eventId, c.var.session.user.id);
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripCheckInResponse>({ trip, check_in: { id } });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripCheckInResponse>({ trip, check_in: { id } });
    },
  )
  .get('/:tripId/people/:userId/ask', zValidator('param', TripPersonParamSchema, rejectInvalid), async (c) => {
    const { tripId, userId } = c.req.valid('param');
    const preview = await c.var.deps.stores.nearby.preview(
      tripId,
      userId,
      { kind: 'member', userId: c.var.session.user.id },
      { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
    );
    return c.json<NearbyAskPreviewDto>(previewDto(preview));
  })
  .post(
    '/:tripId/people/:userId/ask',
    sendLimit,
    writeLimit,
    zValidator('param', TripPersonParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, userId } = c.req.valid('param');
      const created = await c.var.deps.stores.nearby.create(
        tripId,
        userId,
        { kind: 'member', userId: c.var.session.user.id },
        { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
      );
      if (created.ownerEmail && c.var.deps.auth) {
        await c.var.deps.auth.sendOwnerNearbyAskNotice(created.ownerEmail);
      }
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<NearbyAskCreateResponse>({
        ask_id: created.id,
        recipient_count: created.recipientCount,
        other_groups: created.otherGroups,
        hunters: created.hunters,
      });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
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
    const { tripId } = c.req.valid('param');
    await c.var.deps.stores.trips.remove(tripId, c.var.session.user.id);
    void c.var.deps.photoDeleter?.flush();
    c.var.deps.tripLive?.kickTrip(tripId);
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
    },
  )
  .put(
    '/:tripId/me',
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', TripMeBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const { home_by: homeBy, allow_nearby_asks: allowNearbyAsks, ...body } = c.req.valid('json');
      const before = await c.var.deps.stores.trips.get(tripId, c.var.session.user.id);
      await c.var.deps.stores.trips.setMe(tripId, c.var.session.user.id, { ...body, homeBy, allowNearbyAsks });
      if (body.status === 'left' || body.status === 'declined') {
        c.var.deps.tripLive?.kickFromTrip(tripId, c.var.session.user.id);
      }
      const trip = await viewOf(c, tripId);
      if (trip && before && trip.rev > before.rev) {
        c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      }
      return c.json<TripResponse>({ trip });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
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
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
    },
  )
  .delete(
    '/:tripId/people/:userId',
    writeLimit,
    zValidator('param', TripPersonParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, userId } = c.req.valid('param');
      await c.var.deps.stores.trips.removePerson(tripId, c.var.session.user.id, userId);
      c.var.deps.tripLive?.kickFromTrip(tripId, userId);
      const trip = await viewOf(c, tripId);
      if (trip) c.var.deps.tripLive?.broadcastNews(tripId, trip.rev);
      return c.json<TripResponse>({ trip });
    },
  );

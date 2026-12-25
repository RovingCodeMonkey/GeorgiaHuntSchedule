import { zValidator } from '@hono/zod-validator';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { every } from 'hono/combine';
import { ForbiddenError, RateLimitedError, ValidationError } from '../../domain/errors.js';
import {
  classifyQuery,
  FriendInviteBodySchema,
  FriendRequestBodySchema,
  FriendSearchBodySchema,
  MAX_NAME_RESULTS,
  MAX_PHONE_RESULTS,
  UserIdParamSchema,
  type FriendQuery,
  type FriendRelation,
} from '../../domain/friends.js';
import { animalIcon, type AnimalIconKey } from '../../domain/calendar.js';
import type { DayRange } from '../../domain/mark-days.js';
import type { PlanMark } from '../../domain/marks.js';
import { DEFAULT_ROLE } from '../../domain/permissions.js';
import type { FriendLink, FriendLists, FriendUser } from '../../domain/stores.js';
import { fittingUserName } from '../../domain/user-names.js';
import { actorOf, allow, authOrNotFound, requireSession } from '../middleware/auth.js';
import { onceADay } from '../once-a-day.js';
import { rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** Another user as friends see them: name and photo, never email or phone. */
export interface FriendDto {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

export interface FriendLinkDto {
  readonly user: FriendDto;
  /** ISO timestamp: when the friendship or request began. */
  readonly since: string;
}

export interface FriendsResponse {
  readonly friends: readonly FriendLinkDto[];
  readonly incoming: readonly FriendLinkDto[];
  readonly outgoing: readonly FriendLinkDto[];
}

export interface FriendCandidateDto extends FriendDto {
  readonly relation: FriendRelation;
}

export interface FriendSearchResponse {
  /** What the text was read as (null: too short to search). An empty email search may offer a site invite. */
  readonly query_kind: FriendQuery['kind'] | null;
  readonly results: readonly FriendCandidateDto[];
}

export interface FriendRequestResponse {
  /** `sent`: waiting for them; `accepted`: they had asked first; `unchanged`: already friends or waiting. */
  readonly outcome: 'sent' | 'accepted' | 'unchanged';
}

/** A friend's mark on a hunt, with the hunt fields `HuntMarkDto` carries so a calendar can draw it. */
export interface FriendMarkDto {
  readonly hunt_id: number;
  readonly user_id: string;
  readonly status: PlanMark;
  /** The ranges of days it covers (ISO, inclusive, merged); null = the whole hunt. */
  readonly days: readonly DayRange[] | null;
  readonly public_land_id: number | null;
  /** The hunt's location type: which side of the search it is on (`STATEWIDE_LOCATION_TYPES`). */
  readonly location_type: string;
  readonly location_name: string;
  readonly animal: string;
  /** The animal's icon (the profile's `animalIcons`, default `paw`). */
  readonly icon: AnimalIconKey;
  readonly weapon_type: string;
  /** The hunt's own dates (null when unpublished). */
  readonly start_date: string | null;
  readonly end_date: string | null;
}

export interface FriendMarksResponse {
  /** The friends who have marks in the hunt year. */
  readonly friends: readonly FriendDto[];
  readonly marks: readonly FriendMarkDto[];
}

const SeasonQuerySchema = z.object({ season: z.coerce.number().int().min(2000).max(2100) });

export interface FriendInviteResponse {
  /** Always `sent`, whether or not the address had an account (the reply doesn't say). */
  readonly status: 'sent';
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Searching finds people by email or phone, so it is kept slow enough that nobody can sweep the user list. */
export const FRIEND_SEARCH_LIMITS = [
  { name: 'friend-search-minute', max: 20, windowMs: MINUTE },
  { name: 'friend-search-day', max: 200, windowMs: DAY },
] as const;
export const FRIEND_WRITE_LIMIT = { max: 60, windowMs: MINUTE } as const;
/** Site invites send email to addresses nobody has confirmed, so they are few. */
export const FRIEND_INVITE_LIMITS = [
  { name: 'friend-invite-day', max: 5, windowMs: DAY },
  { name: 'friend-invite-30-days', max: 20, windowMs: 30 * DAY },
] as const;

/** An account this new sends no invitation to the site, so one made only to send them is of no use for a day. */
export const FRIEND_INVITE_MIN_AGE_MS = DAY;

/**
 * The same answer whether or not the address has an account. Asking someone who has one (`POST /requests`) needs neither.
 */
const settledAccount: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { user, accountCreatedAt } = c.var.session;
  if (!user.emailVerified) {
    throw new ForbiddenError('Confirm your own email address first, with the link we sent you.');
  }
  const wait = accountCreatedAt.getTime() + FRIEND_INVITE_MIN_AGE_MS - Date.now();
  if (wait > 0) {
    throw new RateLimitedError(
      'You can invite people by email once your account is a day old. Try again tomorrow.',
      Math.ceil(wait / 1000),
    );
  }
  await next();
};

const searchLimits = every(
  ...FRIEND_SEARCH_LIMITS.map((rule) =>
    rateLimit({ ...rule, message: 'Too many searches. Wait a while and try again.' }),
  ),
);
const writeLimit = rateLimit({ ...FRIEND_WRITE_LIMIT, message: 'Too many changes in a short time. Wait a moment.' });
const inviteLimits = every(
  ...FRIEND_INVITE_LIMITS.map((rule) =>
    rateLimit({ ...rule, message: 'You have sent as many invitations as you can for now. Try again later.' }),
  ),
);

const toDto = (u: FriendUser): FriendDto => ({ id: u.id, name: u.name, image: u.image });
const linkDto = (l: FriendLink): FriendLinkDto => ({ user: toDto(l.user), since: l.since });
const listsDto = (lists: FriendLists): FriendsResponse => ({
  friends: lists.friends.map(linkDto),
  incoming: lists.incoming.map(linkDto),
  outgoing: lists.outgoing.map(linkDto),
});

/** Emails the request's recipient, unless they turned emails off or were emailed by this sender today. */
async function noticeRequest(c: Context<AppEnv>, toId: string): Promise<void> {
  const me = c.var.session.user;
  if (!(await onceADay(c.var.deps.stores, `request:${me.id}:${toId}`))) return;
  const to = await c.var.deps.stores.friends.noticeEmail(toId);
  if (to) await authOrNotFound(c).sendFriendRequestNotice(to, me.name);
}

async function listsOf(c: Context<AppEnv>): Promise<FriendsResponse> {
  return listsDto(await c.var.deps.stores.friends.list(c.var.session.user.id));
}

/**
 * Friends of the signed-in user, under /api/me/friends (404 with sign-in off, 401 signed out).
 * Never cached, never audited (except accounts a site invite creates). Nothing here returns
 * another user's email or phone.
 *
 * GET    /                              { friends, incoming, outgoing }
 * GET    /marks?season=                 friends' marks on that hunt year's hunts (those who share them)
 * POST   /search                        { query } → people by exact email or phone, or opted-in name
 * POST   /requests                      { user_id } → asks them (accepts at once if they asked first)
 * POST   /requests/:userId/accept|decline
 * DELETE /requests/:userId              withdraws a request
 * DELETE /:userId                       ends a friendship
 * POST   /invite                        { email, name? } → invites someone to the site (`friendInvite:send`, a day-old account)
 */
export const friendRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/', async (c) => c.json(await listsOf(c)))
  .get('/marks', zValidator('query', SeasonQuerySchema, rejectInvalid), async (c) => {
    const { users, marks } = await c.var.deps.stores.friends.friendMarks(
      c.var.session.user.id,
      c.req.valid('query').season,
    );
    const body: FriendMarksResponse = {
      friends: users.map(toDto),
      marks: marks.map((m): FriendMarkDto => ({
        hunt_id: m.huntId,
        user_id: m.userId,
        status: m.status,
        days: m.days,
        public_land_id: m.publicLandId,
        location_type: m.locationType,
        location_name: m.locationName,
        animal: m.animal,
        icon: animalIcon(m.animal, c.var.deps.profile.animalIcons),
        weapon_type: m.weaponType,
        start_date: m.startDate,
        end_date: m.endDate,
      })),
    };
    return c.json(body);
  })
  .post('/search', searchLimits, zValidator('json', FriendSearchBodySchema, rejectInvalid), async (c) => {
    const me = c.var.session.user.id;
    const friends = c.var.deps.stores.friends;
    const query = classifyQuery(c.req.valid('json').query);
    let found: FriendUser[] = [];
    if (query?.kind === 'email') {
      const one = await friends.findByEmail(query.email);
      found = one ? [one] : [];
    } else if (query?.kind === 'phone') {
      found = await friends.findByPhone(query.phone, MAX_PHONE_RESULTS + 1);
    } else if (query?.kind === 'name') {
      found = await friends.findByName(query.name, MAX_NAME_RESULTS + 1);
    }
    found = found.filter((u) => u.id !== me).slice(0, query?.kind === 'phone' ? MAX_PHONE_RESULTS : MAX_NAME_RESULTS);
    const relations = await friends.relations(
      me,
      found.map((u) => u.id),
    );
    const body: FriendSearchResponse = {
      query_kind: query?.kind ?? null,
      results: found.map((u) => ({ ...toDto(u), relation: relations.get(u.id) ?? 'none' })),
    };
    return c.json(body);
  })
  .post('/requests', writeLimit, zValidator('json', FriendRequestBodySchema, rejectInvalid), async (c) => {
    const toId = c.req.valid('json').user_id;
    const outcome = await c.var.deps.stores.friends.request(c.var.session.user.id, toId);
    if (outcome === 'sent') await noticeRequest(c, toId);
    // A request to someone who declined lately looks sent; they are never told.
    const body: FriendRequestResponse = { outcome: outcome === 'suppressed' ? 'sent' : outcome };
    return c.json(body);
  })
  .post('/requests/:userId/accept', writeLimit, zValidator('param', UserIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.friends.accept(c.var.session.user.id, c.req.valid('param').userId);
    return c.json(await listsOf(c));
  })
  .post('/requests/:userId/decline', writeLimit, zValidator('param', UserIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.friends.decline(c.var.session.user.id, c.req.valid('param').userId);
    return c.json(await listsOf(c));
  })
  .delete('/requests/:userId', writeLimit, zValidator('param', UserIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.friends.cancel(c.var.session.user.id, c.req.valid('param').userId);
    return c.json(await listsOf(c));
  })
  .post(
    '/invite',
    allow({ friendInvite: ['send'] }),
    settledAccount,
    inviteLimits,
    zValidator('json', FriendInviteBodySchema, rejectInvalid),
    async (c) => {
      const auth = authOrNotFound(c);
      const me = c.var.session.user;
      const friends = c.var.deps.stores.friends;
      const { email, name } = c.req.valid('json');
      const address = email.trim().toLowerCase();
      if (address === me.email.toLowerCase()) throw new ValidationError('That is your own email address');
      const by = { actor: actorOf(c), inviterName: me.name };
      const existing = await friends.accountByEmail(address);
      if (!existing) {
        // Better Auth needs a name; the address's local part stands in until they set their own.
        const display = fittingUserName(name ?? '', address);
        await auth.inviteFriend(
          { email: address, name: display },
          {
            ...by,
            beforeSend: async (createdId) => {
              await friends.request(me.id, createdId);
              await onceADay(c.var.deps.stores, `invite:${createdId}`);
            },
          },
        );
      } else if (!existing.blocked) {
        const outcome = await friends.request(me.id, existing.id);
        if (existing.invited && existing.role === DEFAULT_ROLE && outcome !== 'suppressed') {
          // Never signed in: a fresh link, at most once a day per address.
          if (await onceADay(c.var.deps.stores, `invite:${existing.id}`)) {
            await auth.inviteFriend({ email: address, name: existing.name, userId: existing.id }, by);
          }
        } else if (outcome === 'sent') {
          await noticeRequest(c, existing.id);
        }
      }
      const body: FriendInviteResponse = { status: 'sent' };
      return c.json(body);
    },
  )
  .delete('/:userId', writeLimit, zValidator('param', UserIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.friends.remove(c.var.session.user.id, c.req.valid('param').userId);
    return c.json(await listsOf(c));
  });

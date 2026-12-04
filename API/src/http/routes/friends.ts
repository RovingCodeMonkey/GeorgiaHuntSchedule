import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { every } from 'hono/combine';
import { ValidationError } from '../../domain/errors.js';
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
import type { HuntMark } from '../../domain/marks.js';
import type { FriendLink, FriendLists, FriendUser } from '../../domain/stores.js';
import { actorOf, allow, authOrNotFound, requireSession } from '../middleware/auth.js';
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

/** A friend's mark on a hunt. */
export interface FriendMarkDto {
  readonly hunt_id: number;
  readonly user_id: string;
  readonly status: HuntMark;
  /** The days it covers (ISO, inclusive); null = the whole hunt. */
  readonly from: string | null;
  readonly to: string | null;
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
  { max: 20, windowMs: MINUTE },
  { max: 200, windowMs: DAY },
] as const;
export const FRIEND_WRITE_LIMIT = { max: 60, windowMs: MINUTE } as const;
/** Site invites send email to addresses nobody has confirmed, so they are few. */
export const FRIEND_INVITE_LIMITS = [
  { max: 5, windowMs: DAY },
  { max: 20, windowMs: 30 * DAY },
] as const;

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

/**
 * Notices sent per app instance, so a request cancelled and sent again (or an invite repeated)
 * emails the same person at most once a day.
 */
const lastSent = new WeakMap<object, Map<string, number>>();
function onceADay(deps: object, key: string, now = Date.now()): boolean {
  let sent = lastSent.get(deps);
  if (!sent) {
    sent = new Map();
    lastSent.set(deps, sent);
  }
  const last = sent.get(key);
  if (last !== undefined && now - last < DAY) return false;
  if (sent.size > 10_000) for (const [k, at] of sent) if (now - at >= DAY) sent.delete(k);
  sent.set(key, now);
  return true;
}

/** Emails the request's recipient, unless they turned emails off or were emailed by this sender today. */
async function noticeRequest(c: Context<AppEnv>, toId: string): Promise<void> {
  const me = c.var.session.user;
  if (!onceADay(c.var.deps, `request:${me.id}:${toId}`)) return;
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
 * POST   /invite                        { email, name? } → invites someone to the site (`friendInvite:send`)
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
      marks: marks.map((m) => ({ hunt_id: m.huntId, user_id: m.userId, status: m.status, from: m.from, to: m.to })),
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
        const display = name !== undefined && name !== '' ? name : (address.split('@')[0] ?? address);
        const { userId } = await auth.inviteFriend({ email: address, name: display }, by);
        onceADay(c.var.deps, `invite:${userId}`);
        await friends.request(me.id, userId);
      } else if (!existing.blocked) {
        const outcome = await friends.request(me.id, existing.id);
        if (existing.invited) {
          // Never signed in: a fresh link, at most once a day per address.
          if (onceADay(c.var.deps, `invite:${existing.id}`)) {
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

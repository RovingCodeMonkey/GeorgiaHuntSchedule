import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { NotFoundError, RateLimitedError } from '../../domain/errors.js';
import type { FollowerView } from '../../domain/stores.js';
import { FOLLOWER_EMAILS_A_DAY, FollowerBodySchema, HeardBodySchema } from '../../domain/trip-events.js';
import { TripFollowerEventParamSchema, TripFollowerParamSchema, TripIdParamSchema } from '../../domain/trips.js';
import { requireNamedUser, requireSession } from '../middleware/auth.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import { followDto, heardInput, type FollowDto, type FollowHeardResponse, type FollowResponse } from './follow-dto.js';
import { previewDto, type NearbyAskCreateResponse, type NearbyAskPreviewDto } from './nearby.js';
import { sendLimit, viewOf, writeLimit, type TripDto } from './trips.js';

/** The trip with its new follower in it, and which one that is. */
export interface TripFollowerAddedResponse {
  readonly trip: TripDto | null;
  readonly follower: { readonly id: number };
}

/** Whom the signed-in user follows on a trip, as a friend: nearly always one person. */
export interface TripFollowingResponse {
  readonly following: readonly FollowDto[];
}

const DAY_MS = 24 * 60 * 60_000;

/** Those of a trip this user follows and may still look at. */
async function following(c: Context<AppEnv>, tripId: number): Promise<{ view: FollowerView; follow: FollowDto }[]> {
  const views = await c.var.deps.stores.followers.asFriend(tripId, c.var.session.user.id);
  const now = new Date();
  return views.flatMap((view) => {
    const follow = followDto(view, now, c.var.deps.config.nearbyAsks);
    return follow ? [{ view, follow }] : [];
  });
}

async function followed(c: Context<AppEnv>, tripId: number, followerId: number): Promise<FollowDto> {
  const found = (await following(c, tripId)).find((f) => f.follow.id === followerId);
  if (!found) throw new NotFoundError('No such trip');
  return found.follow;
}

/**
 * Who follows the signed-in user from home, and whom they follow as a friend, under /api/trips. A trip's other members
 * never hear of a follower. Someone who follows nobody on a trip gets the 404 of a trip that doesn't exist. As on the trips'
 * own routes, a request that changes something names its user.
 *
 * POST   /:tripId/followers                       { name, email? } or { user_id } → { trip, follower }
 * DELETE /:tripId/followers/:followerId           → { trip }
 * GET    /:tripId/following                       { following }
 * POST   /:tripId/following/:followerId/heard     { client_id, how: out | home, back_by? } → { follow, check_in }
 * DELETE /:tripId/following/:followerId/heard/:id → { follow }: takes that back, within 10 seconds
 * DELETE /:tripId/following/:followerId           stops following
 */
export const tripFollowerRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .use(requireNamedUser)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .post(
    '/:tripId/followers',
    sendLimit,
    writeLimit,
    zValidator('param', TripIdParamSchema, rejectInvalid),
    zValidator('json', FollowerBodySchema, rejectInvalid),
    async (c) => {
      const { tripId } = c.req.valid('param');
      const body = c.req.valid('json');
      const { limits, followers } = c.var.deps.stores;
      const userId = c.var.session.user.id;
      const email = 'name' in body ? (body.email ?? null) : null;
      if (email !== null) {
        const wait = await limits.hit(`trip-follower-email:${userId}`, FOLLOWER_EMAILS_A_DAY, DAY_MS, Date.now());
        if (wait > 0) {
          throw new RateLimitedError(
            `You can add ${String(FOLLOWER_EMAILS_A_DAY)} email addresses a day. Make a link without one and send it yourself.`,
            Math.ceil(wait / 1000),
          );
        }
      }
      const id = await followers.add(
        tripId,
        userId,
        'name' in body ? { label: body.name, email } : { friendId: body.user_id },
      );
      return c.json<TripFollowerAddedResponse>({ trip: await viewOf(c, tripId), follower: { id } });
    },
  )
  .delete(
    '/:tripId/followers/:followerId',
    writeLimit,
    zValidator('param', TripFollowerParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, followerId } = c.req.valid('param');
      await c.var.deps.stores.followers.remove(tripId, c.var.session.user.id, followerId);
      return c.json<{ trip: TripDto | null }>({ trip: await viewOf(c, tripId) });
    },
  )
  .get('/:tripId/following', zValidator('param', TripIdParamSchema, rejectInvalid), async (c) => {
    const found = await following(c, c.req.valid('param').tripId);
    if (found.length === 0) throw new NotFoundError('No such trip');
    const now = new Date();
    for (const { follow } of found) await c.var.deps.stores.followers.opened(follow.id, now);
    return c.json<TripFollowingResponse>({ following: found.map((f) => f.follow) });
  })
  .post(
    '/:tripId/following/:followerId/heard',
    writeLimit,
    zValidator('param', TripFollowerParamSchema, rejectInvalid),
    zValidator('json', HeardBodySchema, rejectInvalid),
    async (c) => {
      const { tripId, followerId } = c.req.valid('param');
      await followed(c, tripId, followerId);
      const id = await c.var.deps.stores.followers.heard(followerId, heardInput(c.req.valid('json')));
      const found = (await following(c, tripId)).find((f) => f.follow.id === followerId);
      if (found) {
        // Read after the change, so its `rev` is the new one.
        c.var.deps.tripLive?.broadcastNews(tripId, found.view.trip.rev);
        return c.json<FollowHeardResponse>({ follow: found.follow, check_in: { id } });
      }
      throw new NotFoundError('No such trip');
    },
  )
  .delete(
    '/:tripId/following/:followerId/heard/:eventId',
    writeLimit,
    zValidator('param', TripFollowerEventParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, followerId, eventId } = c.req.valid('param');
      await followed(c, tripId, followerId);
      await c.var.deps.stores.followers.undoHeard(followerId, eventId);
      const found = (await following(c, tripId)).find((f) => f.follow.id === followerId);
      if (found) {
        c.var.deps.tripLive?.broadcastNews(tripId, found.view.trip.rev);
        return c.json<FollowResponse>({ follow: found.follow });
      }
      throw new NotFoundError('No such trip');
    },
  )
  .get('/:tripId/following/:followerId/ask', zValidator('param', TripFollowerParamSchema, rejectInvalid), async (c) => {
    const { tripId, followerId } = c.req.valid('param');
    const found = (await following(c, tripId)).find((f) => f.follow.id === followerId);
    if (!found) throw new NotFoundError('No such trip');
    const preview = await c.var.deps.stores.nearby.preview(
      tripId,
      found.view.follower.userId,
      { kind: 'follower', followerId },
      { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
    );
    return c.json<NearbyAskPreviewDto>(previewDto(preview));
  })
  .post(
    '/:tripId/following/:followerId/ask',
    sendLimit,
    writeLimit,
    zValidator('param', TripFollowerParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, followerId } = c.req.valid('param');
      const found = (await following(c, tripId)).find((f) => f.follow.id === followerId);
      if (!found) throw new NotFoundError('No such trip');
      const created = await c.var.deps.stores.nearby.create(
        tripId,
        found.view.follower.userId,
        { kind: 'follower', followerId },
        { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
      );
      if (created.ownerEmail && c.var.deps.auth) {
        await c.var.deps.auth.sendOwnerNearbyAskNotice(created.ownerEmail);
      }
      c.var.deps.tripLive?.broadcastNews(tripId, found.view.trip.rev + 1);
      return c.json<NearbyAskCreateResponse>({
        ask_id: created.id,
        recipient_count: created.recipientCount,
        other_groups: created.otherGroups,
        hunters: created.hunters,
      });
    },
  )
  .delete(
    '/:tripId/following/:followerId',
    writeLimit,
    zValidator('param', TripFollowerParamSchema, rejectInvalid),
    async (c) => {
      const { tripId, followerId } = c.req.valid('param');
      await c.var.deps.stores.followers.leave(tripId, c.var.session.user.id, followerId);
      return c.json({ stopped: true as const });
    },
  );

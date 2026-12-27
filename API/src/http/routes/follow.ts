import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { NotFoundError } from '../../domain/errors.js';
import { linkKeys, type LinkPurpose } from '../../domain/link-keys.js';
import type { FollowerView } from '../../domain/stores.js';
import { LinkHeardBodySchema, LinkKeyBodySchema, LinkUndoBodySchema } from '../../domain/trip-events.js';
import { opensAnew } from '../../domain/trip-followers.js';
import { optionalSessionUser } from '../middleware/auth.js';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import { followDto, heardInput, type FollowDto, type FollowHeardResponse, type FollowResponse } from './follow-dto.js';
import { previewDto, type NearbyAskCreateResponse, type NearbyAskPreviewDto } from './nearby.js';

/** An open page looks every minute, and a family shares an address. */
const linkLimit = rateLimit({
  max: 300,
  windowMs: 10 * 60_000,
  key: byAddress,
  message: 'Too many tries in a short time. Wait a few minutes.',
});

/** One answer for a link that is wrong, turned off or over, so a guess learns nothing. */
const stopped = (): NotFoundError => new NotFoundError('This link has stopped working');

/** The follower a key names, once it is checked for this purpose. */
async function followerOf(c: Context<AppEnv>, purpose: LinkPurpose, key: string): Promise<FollowerView> {
  const { config, stores } = c.var.deps;
  if (!config.auth) throw stopped();
  const keys = linkKeys(config.auth);
  const id = keys.idOf(key);
  const view = id === null ? null : await stores.followers.linked(id);
  // A friend's page is behind their sign-in: their emails open it by a key all the same, so they needn't sign in.
  if (!view || !keys.verify(purpose, key, view.follower.nonce)) throw stopped();
  return view;
}

/** What the holder of a link sees now. */
function pageOf(c: Context<AppEnv>, view: FollowerView): FollowDto {
  const follow = followDto(view, new Date(), c.var.deps.config.nearbyAsks);
  if (!follow) throw stopped();
  return follow;
}

async function stopEmails(c: Context<AppEnv>, key: string): Promise<void> {
  const { follower } = await followerOf(c, 'stop', key);
  if (!follower.emailsStopped) await c.var.deps.stores.followers.stopEmails(follower.id, new Date());
}

/**
 * Following someone's trip from home by a private link, without signing in, under /api/follow (`domain/trip-followers.ts`).
 * The key travels only in a body, never in an address or a log, but for `/unsubscribe`: that one is a mail program's, works
 * for nothing but the emails, and the log leaves queries out.
 *
 * POST /             { key } → { follow }
 * POST /heard        { key, client_id, how: out | home, back_by? } → { follow, check_in }: once they are 3 hours overdue
 * POST /undo         { key, check_in_id } → { follow }: takes that back, within 10 seconds
 * POST /stop         { key } → { stopped }: no more emails (a key of its own)
 * GET  /unsubscribe  ?key= → the page with that button. Opening a link changes nothing: mail programs do it by themselves
 * POST /unsubscribe  ?key= → { stopped }: one tap in a mail program (RFC 8058)
 */
export const followRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .use(linkLimit)
  .post('/', zValidator('json', LinkKeyBodySchema, rejectInvalid), async (c) => {
    const view = await followerOf(c, 'follow', c.req.valid('json').key);
    const follow = pageOf(c, view);
    const now = new Date();
    // The person who made the link looks at what it shows: that isn't its reader opening it.
    if (opensAnew(view.follower.lastOpenedAt, now) && (await optionalSessionUser(c)) !== view.follower.userId) {
      await c.var.deps.stores.followers.opened(view.follower.id, now);
    }
    return c.json<FollowResponse>({ follow });
  })
  .post('/heard', zValidator('json', LinkHeardBodySchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const view = await followerOf(c, 'follow', body.key);
    pageOf(c, view);
    const id = await c.var.deps.stores.followers.heard(view.follower.id, heardInput(body));
    const after = await followerOf(c, 'follow', body.key);
    c.var.deps.tripLive?.broadcastNews(after.trip.id, after.trip.rev);
    return c.json<FollowHeardResponse>({
      follow: pageOf(c, after),
      check_in: { id },
    });
  })
  .post('/undo', zValidator('json', LinkUndoBodySchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const view = await followerOf(c, 'follow', body.key);
    pageOf(c, view);
    await c.var.deps.stores.followers.undoHeard(view.follower.id, body.check_in_id);
    const after = await followerOf(c, 'follow', body.key);
    c.var.deps.tripLive?.broadcastNews(after.trip.id, after.trip.rev);
    return c.json<FollowResponse>({ follow: pageOf(c, after) });
  })
  .post('/ask-preview', zValidator('json', LinkKeyBodySchema, rejectInvalid), async (c) => {
    const view = await followerOf(c, 'follow', c.req.valid('json').key);
    pageOf(c, view);
    const preview = await c.var.deps.stores.nearby.preview(
      view.trip.id,
      view.follower.userId,
      { kind: 'follower', followerId: view.follower.id },
      { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
    );
    return c.json<NearbyAskPreviewDto>(previewDto(preview));
  })
  .post('/ask', zValidator('json', LinkKeyBodySchema, rejectInvalid), async (c) => {
    const view = await followerOf(c, 'follow', c.req.valid('json').key);
    pageOf(c, view);
    const created = await c.var.deps.stores.nearby.create(
      view.trip.id,
      view.follower.userId,
      { kind: 'follower', followerId: view.follower.id },
      { enabled: c.var.deps.config.nearbyAsks, now: new Date() },
    );
    if (created.ownerEmail && c.var.deps.auth) {
      await c.var.deps.auth.sendOwnerNearbyAskNotice(created.ownerEmail);
    }
    c.var.deps.tripLive?.broadcastNews(view.trip.id, view.trip.rev + 1);
    return c.json<NearbyAskCreateResponse>({
      ask_id: created.id,
      recipient_count: created.recipientCount,
      other_groups: created.otherGroups,
      hunters: created.hunters,
    });
  })
  .post('/stop', zValidator('json', LinkKeyBodySchema, rejectInvalid), async (c) => {
    await stopEmails(c, c.req.valid('json').key);
    return c.json({ stopped: true as const });
  })
  .get('/unsubscribe', zValidator('query', LinkKeyBodySchema, rejectInvalid), (c) =>
    c.redirect(`/t/stop#${encodeURIComponent(c.req.valid('query').key)}`, 302),
  )
  .post('/unsubscribe', zValidator('query', LinkKeyBodySchema, rejectInvalid), async (c) => {
    await stopEmails(c, c.req.valid('query').key);
    return c.json({ stopped: true as const });
  });

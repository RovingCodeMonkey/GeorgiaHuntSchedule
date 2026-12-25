import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { ConflictError, NotFoundError, UpstreamError } from '../../domain/errors.js';
import { DeviceBodySchema, PushChoicesBodySchema, type Pusher } from '../../domain/push.js';
import { errorCodes } from '../../services/notices/outbox.js';
import { requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** The user's notifications, as the browser that asks sees them. */
export interface NotificationsResponse {
  /** Since when this browser gets them (ISO timestamp); null while it doesn't. */
  readonly on_since: string | null;
  /** Others' check-ins, on trips with this user and on those they follow. Someone overdue always comes. */
  readonly check_ins: boolean;
}

/** Turning on and off, and choices. Per user. */
const changes = rateLimit({
  max: 30,
  windowMs: 10 * 60_000,
  message: 'Too many changes in a short time. Wait a few minutes and try again.',
});
const tests = rateLimit({
  max: 5,
  windowMs: 10 * 60_000,
  message: 'You just sent yourself a few tests. Wait a few minutes and try again.',
});

function pusherOf(c: Context<AppEnv>): Pusher {
  const { pusher } = c.var.deps;
  if (!pusher) throw new NotFoundError('This site sends no notifications');
  return pusher;
}

async function current(c: Context<AppEnv>): Promise<NotificationsResponse> {
  const { devices } = c.var.deps.stores;
  const { user, sessionId } = c.var.session;
  const [device, choices] = await Promise.all([devices.ofSession(sessionId), devices.choices(user.id)]);
  return { on_since: device?.createdAt ?? null, check_ins: choices.checkIns };
}

/**
 * Notifications on phones and computers (404 while the server has no keys for them, 401 signed out). A browser belongs to its
 * sign-in: signing out, or being signed out from elsewhere, turns it off. Its address and keys never come back out.
 *
 * GET    /api/me/notifications          → { on_since, check_ins }
 * PUT    /api/me/notifications/device   { endpoint, keys: { p256dh, auth } } turns this browser on
 * DELETE /api/me/notifications/device   turns it off
 * PUT    /api/me/notifications/choices  { check_ins }
 * POST   /api/me/notifications/test     sends one to this browser; 409 when it doesn't take them any more
 */
export const pushRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    pusherOf(c);
    await next();
  })
  .use(requireSession)
  .get('/', async (c) => c.json<NotificationsResponse>(await current(c)))
  .put('/device', changes, zValidator('json', DeviceBodySchema, rejectInvalid), async (c) => {
    const { endpoint, keys } = c.req.valid('json');
    const { user, sessionId } = c.var.session;
    await c.var.deps.stores.devices.add(user.id, sessionId, { endpoint, ...keys });
    return c.json<NotificationsResponse>(await current(c));
  })
  .delete('/device', changes, async (c) => {
    await c.var.deps.stores.devices.removeOfSession(c.var.session.sessionId);
    return c.json<NotificationsResponse>(await current(c));
  })
  .put('/choices', changes, zValidator('json', PushChoicesBodySchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.devices.setChoices(c.var.session.user.id, { checkIns: c.req.valid('json').check_ins });
    return c.json<NotificationsResponse>(await current(c));
  })
  .post('/test', tests, async (c) => {
    const { devices } = c.var.deps.stores;
    const device = await devices.ofSession(c.var.session.sessionId);
    if (!device) throw new ConflictError('Notifications are off on this phone');
    let outcome;
    try {
      outcome = await pusherOf(c).send(device, {
        title: 'Notifications work',
        body: 'This is how you’ll hear about your trips.',
        tag: 'test',
        path: '/account',
        question: null,
        urgent: true,
        keepSeconds: 60,
      });
    } catch (error) {
      c.var.log.warn('a test notification was not sent', errorCodes(error));
      throw new UpstreamError('The notification couldn’t be sent. Try again in a few minutes.');
    }
    if (outcome === 'gone') {
      await devices.remove(device.id);
      throw new ConflictError('This phone doesn’t take notifications from this site any more. Turn them on again.');
    }
    return c.json({ sent: true });
  });

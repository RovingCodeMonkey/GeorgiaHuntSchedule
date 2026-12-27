import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { DisableUserSchema, InviteSchema, SetRoleSchema, UserIdParamSchema } from '../../../domain/admin.js';
import type { ManagedSession, ManagedUser } from '../../../domain/auth.js';
import { MAX_LISTED_USERS } from '../../../infra/auth/users.js';
import { actingAdmin, allow, authOrNotFound } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

export interface UserListResponse {
  readonly users: readonly ManagedUser[];
  readonly total: number;
  /** At most this many are listed (newest first). */
  readonly limit: number;
}

export interface UserSessionsResponse {
  readonly sessions: readonly ManagedSession[];
}

/**
 * Staff accounts. Each call also passes through Better Auth's admin API, which re-checks the
 * permission and refuses to remove the last admin. Nobody changes, disables or deletes their own
 * account here (their account page does that).
 *
 * GET    /api/admin/users                       every account, newest first
 * POST   /api/admin/users/invite                { email, name, role }: emails a single-use link
 * POST   /api/admin/users/:id/resend-invite     a new link; the old one stops working
 * PUT    /api/admin/users/:id/role              { role }
 * POST   /api/admin/users/:id/disable           { reason? }: also signs them out everywhere
 * POST   /api/admin/users/:id/enable            re-enable, or approve a pending registration
 * GET    /api/admin/users/:id/sessions          signed-in devices (no tokens)
 * DELETE /api/admin/users/:id/sessions          sign out everywhere
 * DELETE /api/admin/users/:id
 */
export const adminUserRoutes = new Hono<AppEnv>()
  .get('/', allow({ user: ['list'] }), async (c) => {
    const { users, total } = await authOrNotFound(c).users.list(actingAdmin(c));
    const body: UserListResponse = { users, total, limit: MAX_LISTED_USERS };
    return c.json(body);
  })
  .post(
    '/invite',
    allow({ user: ['create', 'set-role'] }),
    zValidator('json', InviteSchema, rejectInvalid),
    async (c) => {
      const auth = authOrNotFound(c);
      const by = actingAdmin(c);
      // The link goes by email only: it is a credential for the new account.
      const { userId } = await auth.invite(c.req.valid('json'), by);
      return c.json(await auth.users.get(userId), 201);
    },
  )
  .post(
    '/:id/resend-invite',
    allow({ user: ['create'] }),
    zValidator('param', UserIdParamSchema, rejectInvalid),
    async (c) => {
      await authOrNotFound(c).users.resendInvite(c.req.valid('param').id, actingAdmin(c));
      return c.json({ sent: true });
    },
  )
  .put(
    '/:id/role',
    allow({ user: ['set-role'] }),
    zValidator('param', UserIdParamSchema, rejectInvalid),
    zValidator('json', SetRoleSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      return c.json(await authOrNotFound(c).users.setRole(id, c.req.valid('json').role, actingAdmin(c)));
    },
  )
  .post(
    '/:id/disable',
    allow({ user: ['ban'] }),
    zValidator('param', UserIdParamSchema, rejectInvalid),
    zValidator('json', DisableUserSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const reason = c.req.valid('json').reason ?? null;
      const result = await authOrNotFound(c).users.disable(id, reason, actingAdmin(c));
      const affected = await c.var.deps.stores.trips.suspendUser(id);
      c.var.deps.tripLive?.kickUser(id);
      for (const { tripId, deleted, rev } of affected) {
        if (deleted) {
          c.var.deps.tripLive?.kickTrip(tripId);
          void c.var.deps.photoDeleter?.flush();
        } else if (rev !== null) {
          c.var.deps.tripLive?.broadcastNews(tripId, rev);
        }
      }
      return c.json(result);
    },
  )
  .post('/:id/enable', allow({ user: ['ban'] }), zValidator('param', UserIdParamSchema, rejectInvalid), async (c) =>
    c.json(await authOrNotFound(c).users.enable(c.req.valid('param').id, actingAdmin(c))),
  )
  .get(
    '/:id/sessions',
    allow({ session: ['list'] }),
    zValidator('param', UserIdParamSchema, rejectInvalid),
    async (c) => {
      const sessions = await authOrNotFound(c).users.sessions(c.req.valid('param').id, actingAdmin(c));
      const body: UserSessionsResponse = { sessions };
      return c.json(body);
    },
  )
  .delete(
    '/:id/sessions',
    allow({ session: ['revoke'] }),
    zValidator('param', UserIdParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      await authOrNotFound(c).users.revokeSessions(id, actingAdmin(c));
      c.var.deps.tripLive?.kickUser(id);
      return c.json({ revoked: true });
    },
  )
  .delete('/:id', allow({ user: ['delete'] }), zValidator('param', UserIdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    await authOrNotFound(c).users.remove(id, actingAdmin(c));
    c.var.deps.tripLive?.kickUser(id);
    return c.json({ deleted: id });
  });

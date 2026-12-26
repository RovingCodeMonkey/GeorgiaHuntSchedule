/**
 * WebSocket origin guard. Neither CORS nor Hono's `csrf` middleware covers WebSocket upgrade requests, so without this
 * check another website could open a socket with a visitor's cookie and read their trip.
 *
 * Allows:
 * - requests with no `Origin` header (non-browser clients such as mobile apps or CLI tools);
 * - requests whose `Origin` matches the request's own origin;
 * - requests whose `Origin` is in `config.auth.trustedOrigins` or equals `config.siteUrl`.
 */
import type { MiddlewareHandler } from 'hono';
import { ForbiddenError } from '../../domain/errors.js';
import type { AppEnv } from '../types.js';

export const ownPages: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header('origin');
  if (origin !== undefined) {
    const allowed = new Set<string>(c.var.deps.config.auth?.trustedOrigins ?? []);
    if (c.var.deps.config.siteUrl) allowed.add(c.var.deps.config.siteUrl);
    allowed.add(new URL(c.req.url).origin);
    if (!allowed.has(origin)) {
      throw new ForbiddenError('Origin not allowed');
    }
  }
  await next();
};

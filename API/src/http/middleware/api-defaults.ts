/**
 * What every address that answers outsiders with data gets, `/api/*` today. An address outside `/api` that does the same
 * (such as `/mcp`) mounts these too, so its limits can't drift from the API's.
 */
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { every } from 'hono/combine';
import { HTTPException } from 'hono/http-exception';
import { timeout } from 'hono/timeout';
import type { AppEnv } from '../types.js';
import { byAddress, rateLimit } from './rate-limit.js';

/** Request bodies outside the staff routes: searches with long selections fit easily. */
export const PUBLIC_MAX_BODY_BYTES = 64 * 1024;
/**
 * Public requests are single queries; anything slower is a fault, not work. Longer than `EXPORT_TIMEOUT_MS`, so a
 * slow download is answered by its own error.
 */
export const PUBLIC_TIMEOUT_MS = 30_000;

/** Answers are data, never pages: nothing may run or frame them. */
export function apiSecurityHeaders(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  };
}

/** Refuses a larger body (413) and gives up after `timeoutMs` (504). */
export function bodyAndTimeout(maxBytes: number, timeoutMs: number): MiddlewareHandler<AppEnv> {
  return every(
    bodyLimit({
      maxSize: maxBytes,
      onError: () => {
        throw new HTTPException(413, { message: `Request body exceeds ${String(maxBytes)} bytes` });
      },
    }),
    timeout(timeoutMs),
  );
}

/** For everything but the staff routes: small JSON and quick queries. */
export const publicBodyAndTimeout = (): MiddlewareHandler<AppEnv> =>
  bodyAndTimeout(PUBLIC_MAX_BODY_BYTES, PUBLIC_TIMEOUT_MS);

/**
 * The public limit per client address. Each call counts on its own: mount one instance on several addresses to give a
 * visitor one allowance for all of them.
 */
export function publicRateLimit(requestsPerMinute: number): MiddlewareHandler<AppEnv> {
  return rateLimit({
    max: requestsPerMinute,
    windowMs: 60_000,
    key: byAddress,
    message: 'Too many requests in a short time. Wait a moment and try again.',
  });
}

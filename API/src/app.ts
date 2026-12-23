import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { except } from 'hono/combine';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { timeout } from 'hono/timeout';
import { apiRoutes } from './http/api.js';
import { withTrustedClientAddress } from './http/client-address.js';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.js';
import { byAddress, rateLimit } from './http/middleware/rate-limit.js';
import { ResponseCache } from './http/response-cache.js';
import { healthRoutes } from './http/routes/health.js';
import type { AppDeps, AppEnv } from './http/types.js';
import { mountWeb } from './http/web.js';

/** Request bodies outside the staff routes: searches with long selections fit easily. */
export const PUBLIC_MAX_BODY_BYTES = 64 * 1024;
/**
 * Public requests are single queries; anything slower is a fault, not work. Longer than `EXPORT_TIMEOUT_MS`, so a
 * slow download is answered by its own error.
 */
export const PUBLIC_TIMEOUT_MS = 30_000;
/** Better Auth endpoints that check an authenticator code against the stored (encrypted) key. */
const MFA_CODE_PATHS = new Set(['/api/auth/two-factor/verify-totp', '/api/auth/two-factor/verify-backup-code']);

/** Builds the Hono app around injected dependencies (no global state, easy to test). */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const responseCache = new ResponseCache({
    version: () => deps.stores.dataVersion(),
    searchBytes: deps.config.searchCacheBytes,
  });

  app.use('*', requestId());
  app.use('*', secureHeaders());
  app.use('*', async (c, next) => {
    const log = deps.logger.child({ requestId: c.var.requestId });
    c.set('deps', deps);
    c.set('log', log);
    c.set('responseCache', responseCache);
    const started = performance.now();
    await next();
    log.info('request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Math.round(performance.now() - started),
      // Whether the cache answered; never which search it was.
      ...(c.var.cacheState ? { cache: c.var.cacheState } : {}),
    });
  });

  app.route('/health', healthRoutes);

  // API responses are data, never pages: nothing may run or frame them. Each says which version of the public data it
  // comes from, read before the work: an answer may be newer than it says, never older.
  app.use('/api/*', async (c, next) => {
    const version = await deps.stores.dataVersion();
    await next();
    c.header('X-Data-Version', version);
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  });

  const tooLarge = (maxSize: number): MiddlewareHandler<AppEnv> =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new HTTPException(413, { message: `Request body exceeds ${String(maxSize)} bytes` });
      },
    });
  // Staff routes take booklet PDFs and area shapes, and a booklet with LLM gap filling (or a
  // throttled harvest import) can take minutes: fail cleanly rather than hang.
  app.use('/api/admin/*', tooLarge(deps.config.maxUploadBytes), timeout(deps.config.requestTimeoutMs));
  // Everything else is small JSON and quick queries.
  app.use('/api/*', except('/api/admin/*', tooLarge(PUBLIC_MAX_BODY_BYTES), timeout(PUBLIC_TIMEOUT_MS)));

  // Public limits per client address (Better Auth limits its own endpoints; staff have theirs).
  const { requestsPerMinute, exportsPerMinute } = deps.config.publicLimits;
  app.use(
    '/api/*',
    except(
      ['/api/admin/*', '/api/auth/*'],
      rateLimit({
        max: requestsPerMinute,
        windowMs: 60_000,
        key: byAddress,
        message: 'Too many requests in a short time. Wait a moment and try again.',
      }),
    ),
  );
  app.use(
    '/api/hunts/export',
    rateLimit({
      max: exportsPerMinute,
      windowMs: 60_000,
      key: byAddress,
      message: 'Too many downloads in a short time. Wait a minute and try again.',
    }),
  );

  const auth = deps.auth ?? null;
  if (auth) {
    const origins = new Set(deps.config.auth?.trustedOrigins ?? []);
    // Account and session responses must never be cached by a browser or proxy.
    app.use('/api/auth/*', async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-store');
    });
    // Better Auth's endpoints (sign-in, OAuth callbacks, 2FA, user admin); it checks
    // origins and CSRF itself.
    const { clientIpHeader, trustedProxies } = deps.config.auth ?? {
      clientIpHeader: 'x-forwarded-for',
      trustedProxies: [],
    };
    app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
      const res = await auth.handler(withTrustedClientAddress(c, clientIpHeader, trustedProxies));
      // A code check fails with a 500 only when the stored key can't be decrypted (the secret
      // changed after set-up): say so, so the page can point to the way back in.
      if (res.status === 500 && MFA_CODE_PATHS.has(c.req.path)) {
        deps.logger.warn('authenticator key unreadable', { path: c.req.path });
        return c.json(
          {
            code: 'MFA_UNREADABLE',
            message: 'Your authenticator app can’t be checked on this server. Ask an administrator to reset it.',
          },
          409,
        );
      }
      return res;
    });
    // Our own write endpoints: form posts must come from a trusted origin (JSON posts already
    // need a CORS preflight, which this API never grants).
    app.use('/api/*', csrf({ origin: (origin) => origins.has(origin) }));
  }
  app.route('/api', apiRoutes);

  // Production: the built Web app from the same origin (registered last, after the API).
  if (mountWeb(app, deps.config.webDistPath)) deps.logger.info('serving web app', { path: deps.config.webDistPath });

  app.onError(errorHandler);
  app.notFound(notFoundHandler);
  return app;
}

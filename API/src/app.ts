import { Hono } from 'hono';
import { except } from 'hono/combine';
import { csrf } from 'hono/csrf';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { PAGE_USER_HEADER } from './domain/page-user.js';
import { MAX_PHOTO_BYTES, PHOTO_UPLOAD_TIMEOUT_MS } from './domain/photos.js';
import { apiRoutes } from './http/api.js';
import { withTrustedClientAddress } from './http/client-address.js';
import {
  apiSecurityHeaders,
  bodyAndTimeout,
  publicBodyAndTimeout,
  publicRateLimit,
} from './http/middleware/api-defaults.js';
import { refuseOtherUser } from './http/middleware/auth.js';
import { errorHandler, notFoundHandler } from './http/middleware/error-handler.js';
import { byAddress, rateLimit } from './http/middleware/rate-limit.js';
import { requestLog } from './http/middleware/request-log.js';
import { ResponseCache } from './http/response-cache.js';
import { healthRoutes } from './http/routes/health.js';
import type { AppDeps, AppEnv } from './http/types.js';
import { mountMcp } from './http/mcp/route.js';
import { mountWeb } from './http/web.js';

/** Better Auth endpoints that check an authenticator code against the stored (encrypted) key. */
const MFA_CODE_PATHS = new Set(['/api/auth/two-factor/verify-totp', '/api/auth/two-factor/verify-backup-code']);

/** Far longer than any of Better Auth's own paths; what is long there goes in the query. */
const MAX_AUTH_PATH_LENGTH = 200;

/**
 * Better Auth endpoints that start a sign-in or an account, or need neither: they work from anyone's page, so nobody is ever
 * locked out by the name on it. Every other one is refused for someone else's page, a new one too. The code step of a sign-in
 * isn't here: there is no session yet, so there is nobody to protect.
 */
const FROM_ANY_PAGE =
  /^\/api\/auth\/(?:sign-in\/.+|sign-up\/.+|request-password-reset|reset-password|send-verification-email)$/;

/** Builds the Hono app around injected dependencies (no global state, easy to test). */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const responseCache = new ResponseCache({
    version: () => deps.stores.dataVersion(),
    searchBytes: deps.config.searchCacheBytes,
  });

  app.use('*', requestId());
  // Before `secureHeaders`, which writes "same-origin" on the way out: other sites show these pictures in their pages.
  app.use('/og/*', async (c, next) => {
    await next();
    c.header('Cross-Origin-Resource-Policy', 'cross-origin');
  });
  // The site asks for the visitor's position itself; nothing else, and no frame, may ask for any of these.
  app.use(
    '*',
    secureHeaders({ permissionsPolicy: { geolocation: ['self'], camera: [], microphone: [], payment: [], usb: [] } }),
  );
  app.use('*', async (c, next) => {
    c.set('deps', deps);
    c.set('log', deps.logger.child({ requestId: c.var.requestId }));
    c.set('responseCache', responseCache);
    await next();
  });
  app.use('*', requestLog());

  app.route('/health', healthRoutes);

  app.use('/api/*', apiSecurityHeaders());
  // Each answer says which version of the public data it comes from, read before the work: it may be newer than it says,
  // never older.
  app.use('/api/*', async (c, next) => {
    const version = await deps.stores.dataVersion();
    await next();
    c.header('X-Data-Version', version);
  });

  // Staff routes take booklet PDFs and area shapes, and a booklet with LLM gap filling (or a
  // throttled harvest import) can take minutes: fail cleanly rather than hang.
  app.use('/api/admin/*', bodyAndTimeout(deps.config.maxUploadBytes, deps.config.requestTimeoutMs));
  // Trip photos carry up to 1.5 MiB streamed JPEGs (separate from the default 64 KB JSON limit).
  app.use('/api/trips/:tripId/photos/:photoId', bodyAndTimeout(MAX_PHOTO_BYTES, PHOTO_UPLOAD_TIMEOUT_MS));
  app.use('/api/*', except(['/api/admin/*', '/api/trips/:tripId/photos/:photoId'], publicBodyAndTimeout()));

  // Public limits per client address (staff have theirs).
  const { requestsPerMinute, exportsPerMinute } = deps.config.publicLimits;
  app.use('/api/*', except(['/api/admin/*', '/api/auth/*'], publicRateLimit(requestsPerMinute)));
  // An allowance of its own, on top of Better Auth's limits: those count each path apart, so alone they never refuse someone
  // who makes up a new path every time.
  app.use('/api/auth/*', publicRateLimit(requestsPerMinute));
  // Better Auth also keeps a row in the database for each path asked for, made-up ones too, with the whole path in it: only
  // short ones reach it, or a stranger could fill the disk with long ones. As sent, since `c.req.path` is decoded.
  app.use('/api/auth/*', async (c, next) => {
    if (new URL(c.req.url).pathname.length > MAX_AUTH_PATH_LENGTH) return c.notFound();
    return next();
  });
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
      // A page left open by someone else names them: it must not change the account or the sign-in of whoever is here now.
      if (c.req.header(PAGE_USER_HEADER) !== undefined && !FROM_ANY_PAGE.test(c.req.path)) {
        const session = await auth.getSession(c.req.raw.headers);
        if (session) refuseOtherUser(c, session);
      }
      const res = await auth.handler(withTrustedClientAddress(c, clientIpHeader, trustedProxies));
      // Clear cached private trip photos on sign-out so shared devices never retain them.
      if (c.req.path === '/api/auth/sign-out' && res.ok) {
        const headers = new Headers(res.headers);
        headers.set('Clear-Site-Data', '"cache"');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }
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
    // need a CORS preflight, which this API never grants). Not the two that a mail program and a phone's automation post to:
    // those have no origin, and only the key they send counts there, never a session.
    const byKeyOnly = ['/api/follow/unsubscribe', '/api/trips/home-shortcut'];
    app.use('/api/*', except(byKeyOnly, csrf({ origin: (origin) => origins.has(origin) })));
  }
  app.route('/api', apiRoutes);

  if (deps.config.assistants) {
    if (auth) {
      // RFC 9728 & RFC 8414 discovery endpoints must live at the site root, before `mountWeb`.
      const discoveryPaths = [
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-protected-resource/mcp',
        '/.well-known/oauth-authorization-server',
      ] as const;
      const discoveryLimit = publicRateLimit(requestsPerMinute);
      for (const discoveryPath of discoveryPaths) {
        app.use(discoveryPath, apiSecurityHeaders(), discoveryLimit);
        app.on(['GET', 'HEAD'], discoveryPath, async (c) => {
          const res = await auth.handler(c.req.raw);
          const headers = new Headers(res.headers);
          headers.set('Cache-Control', 'no-store');
          return new Response(c.req.method === 'HEAD' ? null : res.body, {
            status: res.status,
            statusText: res.statusText,
            headers,
          });
        });
      }
    }
    mountMcp(app, deps, { responseCache });
    deps.logger.info('assistant endpoint mounted at /mcp');
  }

  // Production: the built Web app from the same origin (registered last, after the API).
  if (mountWeb(app, deps.config, publicRateLimit(requestsPerMinute)))
    deps.logger.info('serving web app', { path: deps.config.webDistPath });

  app.onError(errorHandler);
  app.notFound(notFoundHandler);
  return app;
}

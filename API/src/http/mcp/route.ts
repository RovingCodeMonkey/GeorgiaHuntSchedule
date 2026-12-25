/**
 * Mounts the stateless `/mcp` HTTP endpoint with non-`/api` security, rate limits, Origin checking,
 * and an in-flight concurrency cap. Mounted in `app.ts` only when `ASSISTANTS=on`.
 */
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Hono } from 'hono';
import { apiSecurityHeaders, PUBLIC_MAX_BODY_BYTES, publicBodyAndTimeout } from '../middleware/api-defaults.js';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import { ResponseCache } from '../response-cache.js';
import type { AppDeps, AppEnv } from '../types.js';
import { createMcpServer } from './server.js';

/** Assistant servers share a few IP addresses, so `/mcp` gets a higher per-address allowance than `/api`. */
export const MCP_REQUESTS_PER_MINUTE = 600;
export const MCP_MAX_CONCURRENT = 10;

export interface McpMountOptions {
  readonly requestsPerMinute?: number;
  readonly maxConcurrent?: number;
  readonly responseCache?: ResponseCache;
}

export function mountMcp(app: Hono<AppEnv>, deps: AppDeps, options: McpMountOptions = {}): void {
  const maxRpm = options.requestsPerMinute ?? MCP_REQUESTS_PER_MINUTE;
  const maxConcurrent = options.maxConcurrent ?? MCP_MAX_CONCURRENT;
  const memory =
    options.responseCache ??
    new ResponseCache({
      version: () => deps.stores.dataVersion(),
      searchBytes: deps.config.searchCacheBytes,
    });
  const trustedOrigins = new Set(deps.config.auth?.trustedOrigins ?? []);
  if (deps.config.siteUrl) trustedOrigins.add(deps.config.siteUrl);

  const handler = createMcpHandler(() => createMcpServer(deps, deps.logger, memory), {
    keepAliveMs: 0,
    maxRequestBodySize: PUBLIC_MAX_BODY_BYTES,
    onerror: (error) => {
      deps.logger.warn('mcp protocol error', { errorCode: error.name });
    },
    logger: {
      debug: () => undefined,
      warn: () => {
        deps.logger.warn('mcp sdk warning');
      },
    },
  });

  const mcpRateLimit = rateLimit({
    max: maxRpm,
    windowMs: 60_000,
    key: byAddress,
    message: 'Too many assistant requests in a short time. Wait a moment and try again.',
  });

  let inFlight = 0;

  app.use('/mcp', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use('/mcp', apiSecurityHeaders());
  app.use('/mcp', publicBodyAndTimeout());
  app.use('/mcp', mcpRateLimit);
  app.use('/mcp', async (c, next) => {
    const origin = c.req.header('origin');
    if (origin !== undefined) {
      const requestOrigin = new URL(c.req.url).origin;
      if (origin !== requestOrigin && !trustedOrigins.has(origin)) {
        c.header('Cache-Control', 'no-store');
        return c.json({ error: 'Origin not allowed' }, 403);
      }
    }
    await next();
  });

  app.all('/mcp', async (c) => {
    if (inFlight >= maxConcurrent) {
      c.header('Retry-After', '2');
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'Too many concurrent assistant requests. Try again shortly.' }, 429);
    }
    inFlight += 1;
    try {
      const response = await handler.fetch(c.req.raw);
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-store');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } finally {
      inFlight -= 1;
    }
  });
}

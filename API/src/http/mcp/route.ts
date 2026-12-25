/**
 * Mounts the stateless `/mcp` HTTP endpoint with non-`/api` security, rate limits, Origin checking,
 * in-flight concurrency cap, OAuth Bearer gating for linked tools, and the standalone plan card.
 * Mounted in `app.ts` only when `ASSISTANTS=on`.
 */
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Hono } from 'hono';
import { ASSISTANT_RESOURCE_SCOPES } from '../../domain/assistants.js';
import { apiSecurityHeaders, PUBLIC_MAX_BODY_BYTES, publicBodyAndTimeout } from '../middleware/api-defaults.js';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import { ResponseCache } from '../response-cache.js';
import type { AppDeps, AppEnv } from '../types.js';
import { siteOriginOf } from './links.js';
import { PLAN_CARD_CSP, renderPlanCardHtml } from './plan-card.js';
import { createMcpServer, LINKED_TOOL_SCOPES, type McpLinkedCaller } from './server.js';

/** Assistant servers share a few IP addresses, so `/mcp` gets a higher per-address allowance than `/api`. */
export const MCP_REQUESTS_PER_MINUTE = 600;
/** Linked calls are capped separately per authenticated user. */
export const MCP_LINKED_REQUESTS_PER_MINUTE = 120;
export const MCP_MAX_CONCURRENT = 10;

export interface McpMountOptions {
  readonly requestsPerMinute?: number;
  readonly linkedRequestsPerMinute?: number;
  readonly maxConcurrent?: number;
  readonly responseCache?: ResponseCache;
  readonly allowedWriteHosts?: ReadonlySet<string>;
}

interface ParsedToolCall {
  readonly toolName: string | null;
}

function inspectJsonRpcToolCall(rawBody: string): ParsedToolCall {
  if (!rawBody) return { toolName: null };
  try {
    const parsed: unknown = JSON.parse(rawBody);
    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of messages) {
      if (!msg || typeof msg !== 'object') continue;
      const rec = msg as { method?: unknown; params?: unknown };
      if (rec.method === 'tools/call' && rec.params && typeof rec.params === 'object') {
        const name = (rec.params as { name?: unknown }).name;
        if (typeof name === 'string') return { toolName: name };
      }
    }
  } catch {
    // Malformed JSON falls through to the MCP SDK parser.
  }
  return { toolName: null };
}

function challengeResponse(status: 401 | 403, wwwAuthenticate: string, message: string): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32000, message },
      id: null,
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': wwwAuthenticate,
        'Cache-Control': 'no-store',
      },
    },
  );
}

/** Simple sliding-window per-user rate limiter for linked `/mcp` calls. */
function createUserRateLimiter(max: number, windowMs = 60_000): (userId: string) => boolean {
  const buckets = new Map<string, number[]>();
  return (userId: string): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const hits = (buckets.get(userId) ?? []).filter((t) => t > cutoff);
    if (hits.length >= max) {
      buckets.set(userId, hits);
      return false;
    }
    hits.push(now);
    buckets.set(userId, hits);
    return true;
  };
}

export function mountMcp(app: Hono<AppEnv>, deps: AppDeps, options: McpMountOptions = {}): void {
  const maxRpm = options.requestsPerMinute ?? MCP_REQUESTS_PER_MINUTE;
  const linkedMaxRpm = options.linkedRequestsPerMinute ?? MCP_LINKED_REQUESTS_PER_MINUTE;
  const maxConcurrent = options.maxConcurrent ?? MCP_MAX_CONCURRENT;
  const memory =
    options.responseCache ??
    new ResponseCache({
      version: () => deps.stores.dataVersion(),
      searchBytes: deps.config.searchCacheBytes,
    });
  const trustedOrigins = new Set(deps.config.auth?.trustedOrigins ?? []);
  if (deps.config.siteUrl) trustedOrigins.add(deps.config.siteUrl);
  const configuredOrigin = siteOriginOf(deps.config);

  const allowLinkedUser = createUserRateLimiter(linkedMaxRpm);
  const publicMcpRateLimit = rateLimit({
    max: maxRpm,
    windowMs: 60_000,
    key: byAddress,
    message: 'Too many assistant requests in a short time. Wait a moment and try again.',
  });

  const makeHandler = (caller: McpLinkedCaller | null): ReturnType<typeof createMcpHandler> =>
    createMcpHandler(
      () =>
        createMcpServer(deps, deps.logger, memory, caller, {
          ...(options.allowedWriteHosts ? { allowedWriteHosts: options.allowedWriteHosts } : {}),
        }),
      {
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
      },
    );

  const anonymousHandler = makeHandler(null);
  let inFlight = 0;

  // Standalone MCP App plan card (frame-compatible CSP, no external loads).
  const cardHtml = renderPlanCardHtml();
  app.get('/mcp/plan-card', () => {
    return new Response(cardHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': PLAN_CARD_CSP,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  app.use('/mcp', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use('/mcp', apiSecurityHeaders());
  app.use('/mcp', publicBodyAndTimeout());
  app.use('/mcp', async (c, next) => {
    // Only apply per-address limit to unauthenticated calls; linked calls are limited per user.
    if (!c.req.header('authorization')) {
      return publicMcpRateLimit(c as Parameters<typeof publicMcpRateLimit>[0], next);
    }
    await next();
  });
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
    const origin = configuredOrigin ?? new URL(c.req.url).origin;
    const resourceMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`;
    const authHeader = c.req.header('authorization');

    let caller: McpLinkedCaller | null = null;
    if (authHeader !== undefined) {
      if (!deps.auth) {
        return challengeResponse(
          401,
          `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token", error_description="Assistant linking is disabled"`,
          'Access token is invalid or assistant linking is disabled.',
        );
      }
      try {
        caller = await deps.auth.verifyMcpAccessToken(c.req.raw);
      } catch {
        return challengeResponse(
          401,
          `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token", error_description="Access token is invalid or expired"`,
          'Access token is invalid, expired, or revoked.',
        );
      }
      if (!allowLinkedUser(caller.userId)) {
        c.header('Retry-After', '60');
        c.header('Cache-Control', 'no-store');
        return c.json({ error: 'Too many assistant requests for this account. Wait a minute and try again.' }, 429);
      }
      await deps.stores.assistants.touchUsage(caller.userId, caller.clientId);
    }

    let requestToForward = c.req.raw;
    if (c.req.method === 'POST') {
      const rawBody = await c.req.raw.text();
      const { toolName } = inspectJsonRpcToolCall(rawBody);
      const requiredScope = toolName !== null ? LINKED_TOOL_SCOPES[toolName] : undefined;

      if (requiredScope !== undefined) {
        if (!caller) {
          return challengeResponse(
            401,
            `Bearer resource_metadata="${resourceMetadataUrl}", scope="${ASSISTANT_RESOURCE_SCOPES.join(' ')}"`,
            'Authentication required to access your account.',
          );
        }
        if (!caller.scopes.has(requiredScope)) {
          return challengeResponse(
            403,
            `Bearer resource_metadata="${resourceMetadataUrl}", error="insufficient_scope", scope="${requiredScope}"`,
            `Missing required scope: ${requiredScope}`,
          );
        }
      }

      requestToForward = new Request(c.req.url, {
        method: c.req.method,
        headers: c.req.raw.headers,
        body: rawBody,
      });
    }

    if (inFlight >= maxConcurrent) {
      c.header('Retry-After', '2');
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'Too many concurrent assistant requests. Try again shortly.' }, 429);
    }
    inFlight += 1;
    try {
      const handler = caller ? makeHandler(caller) : anonymousHandler;
      const response = await handler.fetch(requestToForward);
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

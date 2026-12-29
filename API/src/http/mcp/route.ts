/**
 * Mounts the stateless `/mcp` HTTP endpoint with non-`/api` security, rate limits, Origin checking,
 * in-flight concurrency cap, and OAuth Bearer gating for linked tools. The plan card has no address of its own: hosts read
 * it as the resource `ui://georgiahunts/plan-card` (`server.ts`).
 * Mounted in `app.ts` only when `ASSISTANTS=on`.
 */
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Hono } from 'hono';
import { ASSISTANT_RESOURCE_SCOPES } from '../../domain/assistants.js';
import { apiSecurityHeaders, PUBLIC_MAX_BODY_BYTES, publicBodyAndTimeout } from '../middleware/api-defaults.js';
import { byAddress, rateLimit, slidingWindow } from '../middleware/rate-limit.js';
import { ResponseCache } from '../response-cache.js';
import type { AppDeps, AppEnv } from '../types.js';
import { siteOriginOf } from './links.js';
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

interface InspectedBody {
  /** An array of messages: one request that would do the work of many, past every limit and the scope check. */
  readonly batch: boolean;
  readonly toolName: string | null;
}

function inspectJsonRpc(rawBody: string): InspectedBody {
  const nothing = { batch: false, toolName: null };
  try {
    const msg: unknown = JSON.parse(rawBody);
    if (Array.isArray(msg)) return { batch: true, toolName: null };
    if (!msg || typeof msg !== 'object') return nothing;
    const { method, params } = msg as { method?: unknown; params?: unknown };
    if (method !== 'tools/call' || !params || typeof params !== 'object') return nothing;
    const { name } = params as { name?: unknown };
    return { batch: false, toolName: typeof name === 'string' ? name : null };
  } catch {
    // Malformed JSON falls through to the MCP SDK parser.
    return nothing;
  }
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

  const linkedUserWait = slidingWindow({ max: linkedMaxRpm, windowMs: 60_000 });
  const addressLimit = (): ReturnType<typeof rateLimit> =>
    rateLimit({
      max: maxRpm,
      windowMs: 60_000,
      key: byAddress,
      message: 'Too many assistant requests in a short time. Wait a moment and try again.',
    });
  const anonymousLimit = addressLimit();
  // Counted before the token is checked, or a made-up one would skip every limit. On its own, so made-up tokens and
  // anonymous calls from an address many people share can't use up each other's allowance.
  const withTokenLimit = addressLimit();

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

  app.use('/mcp', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use('/mcp', apiSecurityHeaders());
  app.use('/mcp', publicBodyAndTimeout());
  app.use('/mcp', (c, next) =>
    (c.req.header('authorization') === undefined ? anonymousLimit : withTokenLimit)(
      c as Parameters<typeof anonymousLimit>[0],
      next,
    ),
  );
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
      const wait = linkedUserWait(caller.userId);
      if (wait > 0) {
        c.header('Retry-After', String(Math.ceil(wait / 1000)));
        c.header('Cache-Control', 'no-store');
        return c.json({ error: 'Too many assistant requests for this account. Wait a minute and try again.' }, 429);
      }
      await deps.stores.assistants.touchUsage(caller.userId, caller.clientId);
    }

    let requestToForward = c.req.raw;
    if (c.req.method === 'POST') {
      const rawBody = await c.req.raw.text();
      const { batch, toolName } = inspectJsonRpc(rawBody);
      if (batch) {
        // Only one old version of the protocol (2025-03-26) had them; the ones after it took them out.
        return c.json(
          { jsonrpc: '2.0', error: { code: -32600, message: 'Send one message per request, not a batch.' }, id: null },
          400,
        );
      }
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

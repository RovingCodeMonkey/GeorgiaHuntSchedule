import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { validateClientIdUrl } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_CHANGE_RETENTION_DAYS } from '../../src/domain/assistants.js';
import type { MyAssistantsResponse, UndoAssistantChangeResponse } from '../../src/http/rpc.js';
import { renderPlanCardHtml } from '../../src/http/mcp/plan-card.js';
import { openDatabase } from '../../src/infra/db/index.js';
import {
  assistantChanges,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthRefreshToken,
  user as userTable,
} from '../../src/infra/db/sqlite/schema/index.js';
import { openSqlite } from '../../src/infra/db/sqlite/client.js';
import { seedMissingSeasons } from '../../src/services/seed.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { seedPublicLands } from '../../src/services/public-lands.js';
import { publicLandsSeedFiles } from '../../src/infra/data/public-land-files.js';
import { readLocationsFile } from '../../src/infra/data/locations-file.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { georgiaToday } from '../../src/lib/georgia-today.js';
import { createLogger, type LogFields, type Logger } from '../../src/lib/logger.js';
import { APP_URL, authApp, signedInUser } from '../helpers/auth.js';

const CLAUDE_CLIENT_ID = 'https://claude.ai/oauth/mcp-client.json';
const CLAUDE_REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';
const OTHER_CLIENT_ID = 'https://other-assistant.example.org/client.json';
const OTHER_REDIRECT_URI = 'https://other-assistant.example.org/callback';

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

async function parseMcpBody(res: Response): Promise<JsonRpcResponse> {
  const ct = res.headers.get('content-type') ?? '';
  const text = await res.text();
  if (ct.includes('text/event-stream')) {
    const line = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean)
      .at(-1);
    if (!line) throw new Error(`Expected SSE data frame, got: ${text}`);
    return JSON.parse(line) as JsonRpcResponse;
  }
  return JSON.parse(text) as JsonRpcResponse;
}

function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function makeCapturingLogger(): { logger: Logger; entries: { level: string; msg: string; fields?: LogFields }[] } {
  const entries: { level: string; msg: string; fields?: LogFields }[] = [];
  const make = (base: LogFields = {}): Logger => ({
    debug: (msg, fields) => entries.push({ level: 'debug', msg, fields: { ...base, ...fields } }),
    info: (msg, fields) => entries.push({ level: 'info', msg, fields: { ...base, ...fields } }),
    warn: (msg, fields) => entries.push({ level: 'warn', msg, fields: { ...base, ...fields } }),
    error: (msg, fields) => entries.push({ level: 'error', msg, fields: { ...base, ...fields } }),
    child: (fields) => make({ ...base, ...fields }),
  });
  return { logger: make(), entries };
}

function fakeCimdFetch(docs: Record<string, Record<string, unknown>>) {
  return (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const doc = docs[url];
    if (!doc) return Promise.resolve(new Response('not found', { status: 404 }));
    return Promise.resolve(
      new Response(JSON.stringify(doc), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
}

function buildSignedOAuthQuery(search: string): string {
  const params = new URLSearchParams(search);
  const allowed = new Set(params.getAll('ba_param'));
  const out = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k === 'sig' || k === 'ba_param' || allowed.has(k)) out.append(k, v);
  }
  return out.toString();
}

describe('CIMD SSRF protections', () => {
  it('rejects HTTP, loopback, link-local, metadata, and private RFC1918 client_id URLs', () => {
    const badUrls = [
      'http://claude.ai/client.json',
      'https://127.0.0.1/client.json',
      'https://[::1]/client.json',
      'https://localhost/client.json',
      'https://169.254.169.254/latest/meta-data',
      'https://172.30.0.1/client.json',
      'https://10.0.0.5/client.json',
      'https://192.168.1.1/client.json',
      'https://metadata.google.internal/computeMetadata/v1',
    ];
    for (const url of badUrls) {
      expect(validateClientIdUrl(url), url).not.toBeNull();
    }
    expect(validateClientIdUrl(CLAUDE_CLIENT_ID)).toBeNull();
  });

  it('transport blocks HTTP and non-public IP literals before connecting', async () => {
    await expect(fetchClientMetadataResource('http://claude.ai/client.json')).rejects.toThrow(/HTTPS/i);
    await expect(fetchClientMetadataResource('https://169.254.169.254/client.json')).rejects.toThrow(
      /public-routable/i,
    );
    await expect(fetchClientMetadataResource('https://172.30.0.1/client.json')).rejects.toThrow(/public-routable/i);
    await expect(fetchClientMetadataResource('https://127.0.0.1/client.json')).rejects.toThrow(/public-routable/i);
    await expect(fetchClientMetadataResource('https://[::1]/client.json')).rejects.toThrow(/public-routable/i);
  });
});

describe('MCP OAuth 2.1 linking, free dates, plan card, and undo', () => {
  const seedDir = resolve(import.meta.dirname, '../../seed');
  const locationsCsv = resolve(import.meta.dirname, '../../data/ga-locations-2026.csv');
  let ctx: ReturnType<typeof authApp>;
  let logEntries: { level: string; msg: string; fields?: LogFields }[];
  let hunts: { id: number; location_name: string; start_date: string; end_date: string; seasonStartYear: number }[];
  let adminCookie = '';

  beforeAll(async () => {
    // A day in the season, with the free dates and hunts below still to come: only what is left of them is shown.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T17:00:00Z') });
    const database = openDatabase('sqlite::memory:');
    const silent = createLogger('error');
    await seedPublicLands(
      database.stores,
      publicLandsSeedFiles(seedDir),
      () => readLocationsFile(locationsCsv, silent),
      georgiaProfile,
      silent,
    );
    await seedMissingSeasons(database.stores, seedFiles(seedDir), silent);

    const captured = makeCapturingLogger();
    logEntries = captured.entries;

    ctx = authApp(
      { ASSISTANTS: 'on' },
      {
        logger: captured.logger,
        cimdFetch: fakeCimdFetch({
          [CLAUDE_CLIENT_ID]: {
            client_id: CLAUDE_CLIENT_ID,
            client_name: 'Claude',
            redirect_uris: [CLAUDE_REDIRECT_URI],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          },
          [OTHER_CLIENT_ID]: {
            client_id: OTHER_CLIENT_ID,
            client_name: 'Other Assistant',
            redirect_uris: [OTHER_REDIRECT_URI],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          },
        }),
      },
      database,
    );

    const today = georgiaToday();
    const search = await ctx.stores.hunts.searchHunts(
      { scope: 'public', seasonStartYears: [2026], animals: ['Deer'] },
      { limit: 500 },
    );
    hunts = search.hunts.flatMap((h) =>
      h.start_date && h.end_date && h.end_date >= today
        ? [
            {
              id: h.id,
              location_name: h.location_name,
              start_date: h.start_date,
              end_date: h.end_date,
              seasonStartYear: h.seasonStartYear,
            },
          ]
        : [],
    );
  }, 120_000);

  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });

  async function linkAssistant(
    cookie: string,
    opts: { clientId: string; redirectUri: string; scope?: string; accept?: boolean },
  ): Promise<{ accessToken?: string; refreshToken?: string; redirectUrl: string }> {
    const pkce = makePkce();
    const authorizeParams = new URLSearchParams({
      response_type: 'code',
      client_id: opts.clientId,
      redirect_uri: opts.redirectUri,
      scope: opts.scope ?? 'hunts:read hunts:write offline_access',
      resource: `${APP_URL}/mcp`,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      state: 'xyz123',
    });
    const authRes = await ctx.request(`/api/auth/oauth2/authorize?${authorizeParams.toString()}`, {
      method: 'GET',
      cookie,
      headers: { Accept: 'application/json' },
    });
    expect(authRes.status).toBe(200);
    const authBody = (await authRes.json()) as { redirect: boolean; url: string };
    expect(authBody.url).toContain('/link-assistant?');

    const consentUrl = new URL(authBody.url, APP_URL);
    const oauthQuery = buildSignedOAuthQuery(consentUrl.search);

    const consentRes = await ctx.request('/api/auth/oauth2/consent', {
      method: 'POST',
      cookie,
      json: {
        accept: opts.accept ?? true,
        oauth_query: oauthQuery,
      },
    });
    expect(consentRes.status).toBe(200);
    const consentBody = (await consentRes.json()) as { redirect: boolean; url: string };

    if (opts.accept === false) {
      return { redirectUrl: consentBody.url };
    }

    const code = new URL(consentBody.url).searchParams.get('code');
    expect(code).toBeTruthy();

    const tokenRes = await ctx.app.request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code ?? '',
        redirect_uri: opts.redirectUri,
        client_id: opts.clientId,
        code_verifier: pkce.verifier,
        resource: `${APP_URL}/mcp`,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as { access_token: string; refresh_token?: string };
    return {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      redirectUrl: consentBody.url,
    };
  }

  async function mcpCall(
    body: Record<string, unknown>,
    token?: string,
  ): Promise<{ res: Response; json?: JsonRpcResponse }> {
    const res = await ctx.app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) {
      return { res };
    }
    return { res, json: await parseMcpBody(res) };
  }

  it('serves RFC 9728 / RFC 8414 discovery metadata at the site root and keeps DCR off', async () => {
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server',
    ]) {
      const res = await ctx.app.request(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(res.headers.get('cache-control')).toBe('no-store');
    }

    const prm = (await (await ctx.app.request('/.well-known/oauth-protected-resource/mcp')).json()) as {
      resource: string;
      scopes_supported: string[];
    };
    expect(prm.resource).toBe(`${APP_URL}/mcp`);
    expect(prm.scopes_supported).toEqual(['hunts:read', 'hunts:write']);

    const asm = (await (await ctx.app.request('/.well-known/oauth-authorization-server')).json()) as {
      client_id_metadata_document_supported?: boolean;
      registration_endpoint?: string;
    };
    expect(asm.client_id_metadata_document_supported).toBe(true);

    const dcr = await ctx.app.request('/api/auth/oauth2/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['https://evil.example.org/cb'] }),
    });
    expect(dcr.status).toBeGreaterThanOrEqual(400);
  });

  it('limits the discovery addresses and gives them the headers of data answers', async () => {
    const res = await ctx.app.request('/.well-known/oauth-authorization-server');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");
  });

  it('gives the plan card no address on the site, and loads nothing from others', async () => {
    const res = await ctx.app.request('/mcp/plan-card');
    expect(res.status).toBe(404);
    const html = renderPlanCardHtml();
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('data-theme="dark"');
    expect(html).toContain('focus-visible');
    expect(html).toContain('aria-live="polite"');
  });

  it('enforces 401 WWW-Authenticate on unauthenticated linked tools and invalid tokens on plan_season', async () => {
    for (const tool of ['get_my_calendar', 'show_plan_card', 'add_hunts', 'change_hunts', 'undo_change']) {
      const { res } = await mcpCall({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: tool, arguments: {} },
      });
      expect(res.status, tool).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource/mcp');
    }

    // Invalid token must fail EVERY tool — including public plan_season!
    const { res } = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'plan_season', arguments: { season: 2026 } },
      },
      'not-a-valid-jwt',
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('invalid_token');
  });

  it('supports decline vs approve, rejects Bearer tokens on /api/me and /api/admin, and enforces instant unlink', async () => {
    const adminUser = await signedInUser(ctx, { email: 'admin-link@example.org', role: 'admin', totp: true });
    adminCookie = adminUser.cookie;

    // Declining gives nothing away
    const denied = await linkAssistant(adminUser.cookie, {
      clientId: CLAUDE_CLIENT_ID,
      redirectUri: CLAUDE_REDIRECT_URI,
      accept: false,
    });
    expect(denied.redirectUrl).toContain('error=access_denied');
    expect(await ctx.stores.assistants.listLinked(adminUser.userId)).toHaveLength(0);

    // Approving links and issues JWT access token + refresh token
    const linked = await linkAssistant(adminUser.cookie, {
      clientId: CLAUDE_CLIENT_ID,
      redirectUri: CLAUDE_REDIRECT_URI,
      accept: true,
    });
    expect(linked.accessToken).toBeTruthy();
    expect(linked.refreshToken).toBeTruthy();

    // Link event is audited
    const linkAudit = await ctx.stores.audit.list({ entity: 'user', entityId: adminUser.userId });
    expect(linkAudit.entries.some((e) => e.action === 'assistant.link')).toBe(true);

    // OAuth Bearer token must NEVER work on /api/me/* or /api/admin/* — even for an admin user
    const meRes = await ctx.app.request('/api/me', {
      headers: { Authorization: `Bearer ${linked.accessToken}` },
    });
    expect(meRes.status).toBe(200);
    expect(((await meRes.json()) as { user: unknown }).user).toBeNull();

    for (const path of ['/api/me/marks', '/api/me/free-days', '/api/me/assistants', '/api/admin/overview']) {
      const apiRes = await ctx.app.request(path, {
        headers: { Authorization: `Bearer ${linked.accessToken}` },
      });
      expect(apiRes.status, path).toBe(401);
    }

    // Unlink immediately invalidates the active token
    const unlinkRes = await ctx.request('/api/me/assistants/unlink', {
      method: 'POST',
      cookie: adminUser.cookie,
      json: { client_id: CLAUDE_CLIENT_ID },
    });
    expect(unlinkRes.status).toBe(200);
    const afterUnlinkAudit = await ctx.stores.audit.list({ entity: 'user', entityId: adminUser.userId });
    expect(afterUnlinkAudit.entries.some((e) => e.action === 'assistant.unlink')).toBe(true);

    const revokedCall = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_my_calendar', arguments: {} },
      },
      linked.accessToken,
    );
    expect(revokedCall.res.status).toBe(401);
  });

  it('asks on our page each time, also for an assistant that is linked already', async () => {
    // Its name is the same for everyone who uses it: this one can be someone else's, at the same computer.
    const cookie = adminCookie;
    const assistant = { clientId: CLAUDE_CLIENT_ID, redirectUri: CLAUDE_REDIRECT_URI };
    const first = await linkAssistant(cookie, assistant);
    const asked = (prompt?: string): URLSearchParams =>
      new URLSearchParams({
        response_type: 'code',
        client_id: CLAUDE_CLIENT_ID,
        redirect_uri: CLAUDE_REDIRECT_URI,
        scope: 'hunts:read hunts:write offline_access',
        resource: `${APP_URL}/mcp`,
        code_challenge: makePkce().challenge,
        code_challenge_method: 'S256',
        state: 'someone-elses',
        ...(prompt !== undefined && { prompt }),
      });
    for (const prompt of [undefined, 'none', 'consent', '']) {
      const byAddress = await ctx.request(`/api/auth/oauth2/authorize?${asked(prompt).toString()}`, {
        cookie,
        headers: { Accept: 'application/json' },
      });
      const byForm = await ctx.app.request('/api/auth/oauth2/authorize', {
        method: 'POST',
        headers: {
          cookie,
          origin: APP_URL,
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: asked(prompt).toString(),
      });
      for (const res of [byAddress, byForm]) {
        const { url } = (await res.json()) as { url: string };
        expect(new URL(url, APP_URL).pathname, `prompt ${String(prompt)}`).toBe('/link-assistant');
        expect(url).not.toMatch(/[?&]code=/);
      }
    }
    // Signing in again when the assistant asks for it still comes first.
    const login = await ctx.request(`/api/auth/oauth2/authorize?${asked('login').toString()}`, {
      cookie,
      headers: { Accept: 'application/json' },
    });
    const { url: loginUrl } = (await login.json()) as { url: string };
    expect(new URL(loginUrl, APP_URL).pathname).toBe('/login');
    expect(new URL(loginUrl, APP_URL).searchParams.get('prompt')).toBe('login consent');

    // Continue on the page works a second time, and the linked one renews its key without being asked.
    expect((await linkAssistant(cookie, assistant)).accessToken).toBeTruthy();
    const renewed = await ctx.app.request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: first.refreshToken ?? '',
        client_id: CLAUDE_CLIENT_ID,
        resource: `${APP_URL}/mcp`,
      }).toString(),
    });
    expect(renewed.status).toBe(200);
  });

  it('plans around saved free dates (less booked days), hides Ignored marks, isolates users, and keeps logs clean', async () => {
    const hunterA = await signedInUser(ctx, { email: 'hunter-a@example.org', role: 'user' });
    const hunterB = await signedInUser(ctx, { email: 'hunter-b@example.org', role: 'user' });

    const [h1, h2] = hunts;
    if (!h1 || !h2) throw new Error('Expected at least 2 seeded Deer hunts');

    // Mark Ignored on h2 for hunterA, and Going on h1
    await ctx.stores.marks.set(hunterA.userId, h1.id, 'going', null);
    await ctx.stores.marks.set(hunterA.userId, h2.id, 'ignored', null);
    // Mark distinct free dates for hunterB (must never leak to hunterA!)
    await ctx.stores.freeDays.change(hunterB.userId, () => [{ from: '2026-11-20', to: '2026-11-22' }]);

    const linkA = await linkAssistant(hunterA.cookie, {
      clientId: CLAUDE_CLIENT_ID,
      redirectUri: CLAUDE_REDIRECT_URI,
      scope: 'hunts:read offline_access',
    });

    // No free dates marked -> plan_season plans weekends and says so
    const weekendPlan = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'plan_season', arguments: { season: 2026, animals: ['Deer'] } },
      },
      linkA.accessToken,
    );
    expect(weekendPlan.res.status).toBe(200);
    const weekendSc = weekendPlan.json?.result?.structuredContent as { days: { basis: string } };
    expect(weekendSc.days.basis).toBe('weekends');

    // Mark hunterA free dates and re-run without `days`
    await ctx.stores.freeDays.change(hunterA.userId, () => [{ from: '2026-12-26', to: '2026-12-28' }]);
    const freePlan = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: { name: 'plan_season', arguments: { season: 2026, animals: ['Deer'] } },
      },
      linkA.accessToken,
    );
    const freeSc = freePlan.json?.result?.structuredContent as { days: { basis: string } };
    expect(freeSc.days.basis).toBe('free');

    // Named `days` win over saved free dates, while still subtracting booked Going days
    const today = georgiaToday();
    const namedDay = h1.start_date >= today ? h1.start_date : h1.end_date;
    const namedPlan = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 111,
        method: 'tools/call',
        params: {
          name: 'plan_season',
          arguments: {
            season: 2026,
            animals: ['Deer'],
            days: [{ from: namedDay, to: namedDay }],
          },
        },
      },
      linkA.accessToken,
    );
    const namedSc = namedPlan.json?.result?.structuredContent as {
      days: { basis: string; booked: { hunt_id: number }[] };
    };
    expect(namedSc.days.basis).toBe('named');
    expect(namedSc.days.booked.some((b) => b.hunt_id === h1.id)).toBe(true);

    // get_my_calendar shows Going/Interested (never Ignored) and only hunterA's free dates
    const cal = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: { name: 'get_my_calendar', arguments: { season: 2026 } },
      },
      linkA.accessToken,
    );
    const calSc = cal.json?.result?.structuredContent as {
      marks: { hunt_id: number; status: string }[];
      free_days: { from: string; to: string }[];
    };
    expect(calSc.marks.some((m) => m.hunt_id === h1.id)).toBe(true);
    expect(calSc.marks.some((m) => m.status === 'ignored')).toBe(false);
    expect(calSc.free_days).toEqual([{ from: '2026-12-26', to: '2026-12-28' }]);

    // Read-only scope refused on write tool (403 insufficient_scope)
    const noWrite = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'add_hunts', arguments: {} },
      },
      linkA.accessToken,
    );
    expect(noWrite.res.status).toBe(403);
    expect(noWrite.res.headers.get('www-authenticate')).toContain('insufficient_scope');

    // Free dates never appear in logs
    const logged = JSON.stringify(logEntries);
    expect(logged).not.toContain('2026-12-26');
    expect(logged).not.toContain('2026-11-20');
  });

  it('enforces approval tokens, allowlisted hosts, subset unticking, already-marked skips, and partial Undo', async () => {
    const hunter = await signedInUser(ctx, { email: 'card-user@example.org', role: 'user' });
    const [h1, h2, h3] = hunts;
    if (!h1 || !h2 || !h3) throw new Error('Expected at least 3 seeded Deer hunts');

    // Pre-mark h1 as Going
    await ctx.stores.marks.set(hunter.userId, h1.id, 'going', null);

    // Non-allowlisted host gets can_approve = false and no tokens
    const otherLink = await linkAssistant(hunter.cookie, {
      clientId: OTHER_CLIENT_ID,
      redirectUri: OTHER_REDIRECT_URI,
    });
    const otherCard = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: {
          name: 'show_plan_card',
          arguments: {
            season: 2026,
            hunts: [{ hunt_id: h2.id, location_name: h2.location_name, mark: 'going' }],
          },
        },
      },
      otherLink.accessToken,
    );
    const otherSc = otherCard.json?.result?.structuredContent as { can_approve: boolean };
    expect(otherSc.can_approve).toBe(false);
    expect(otherCard.json?.result?._meta).toBeUndefined();

    // Allowlisted host (claude.ai) receives approval token strictly in _meta
    const claudeLink = await linkAssistant(hunter.cookie, {
      clientId: CLAUDE_CLIENT_ID,
      redirectUri: CLAUDE_REDIRECT_URI,
    });
    const cardRes = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: {
          name: 'show_plan_card',
          arguments: {
            season: 2026,
            hunts: [
              { hunt_id: h1.id, location_name: h1.location_name, mark: 'going' },
              { hunt_id: h2.id, location_name: h2.location_name, mark: 'going' },
              { hunt_id: h3.id, location_name: h3.location_name, mark: 'interested' },
            ],
          },
        },
      },
      claudeLink.accessToken,
    );
    const meta = cardRes.json?.result?._meta as { cardApproval?: { add_token?: string } } | undefined;
    const addToken = meta?.cardApproval?.add_token ?? '';
    expect(addToken).not.toBe('');
    expect(JSON.stringify(cardRes.json?.result?.content)).not.toContain(addToken);
    expect(JSON.stringify(cardRes.json?.result?.structuredContent)).not.toContain(addToken);

    // Mismatched hunt pair is refused
    const badPair = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: addToken,
            hunts: [{ hunt_id: h2.id, location_name: 'Wrong WMA Name', mark: 'going' }],
          },
        },
      },
      claudeLink.accessToken,
    );
    expect(badPair.json?.result?.isError).toBe(true);

    // Save both h2 and h3 with valid token
    const saveOk = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 23,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: addToken,
            hunts: [
              { hunt_id: h2.id, location_name: h2.location_name, mark: 'going' },
              { hunt_id: h3.id, location_name: h3.location_name, mark: 'interested' },
            ],
          },
        },
      },
      claudeLink.accessToken,
    );
    const saveSc = saveOk.json?.result?.structuredContent as { change_id: number; added: { hunt_id: number }[] };
    expect(saveSc.change_id).toBeGreaterThan(0);
    expect(saveSc.added).toHaveLength(2);

    // Replaying the same one-time token fails
    const replay = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 24,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: addToken,
            hunts: [{ hunt_id: h2.id, location_name: h2.location_name, mark: 'going' }],
          },
        },
      },
      claudeLink.accessToken,
    );
    expect(replay.json?.result?.isError).toBe(true);

    // assistant_changes are NOT written to audit_log
    const auditAfterSave = await ctx.stores.audit.list({ entity: 'user', entityId: hunter.userId });
    expect(auditAfterSave.entries.some((e) => e.action.includes('change'))).toBe(false);

    // List on Account shows claude.ai and its last change
    const listRes = await ctx.request('/api/me/assistants', { cookie: hunter.cookie });
    const listBody = (await listRes.json()) as MyAssistantsResponse;
    const claudeEntry = listBody.assistants.find((a) => a.client_id === CLAUDE_CLIENT_ID);
    expect(claudeEntry?.last_change?.id).toBe(saveSc.change_id);

    // User modifies h2 before Undo -> Undo reverts h3 and skips h2!
    await ctx.stores.marks.set(hunter.userId, h2.id, 'interested', null);
    const undoRes = await ctx.request(`/api/me/assistants/changes/${String(saveSc.change_id)}/undo`, {
      method: 'POST',
      cookie: hunter.cookie,
    });
    expect(undoRes.status).toBe(200);
    const undoBody = (await undoRes.json()) as UndoAssistantChangeResponse;
    expect(undoBody.reverted.map((r) => r.hunt_id)).toEqual([h3.id]);
    expect(undoBody.skipped.map((s) => s.hunt_id)).toEqual([h2.id]);

    // Subset unticking succeeds; submitting an unshown hunt or expired token fails
    const subsetCard = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 25,
        method: 'tools/call',
        params: {
          name: 'show_plan_card',
          arguments: {
            season: 2026,
            hunts: [
              { hunt_id: h3.id, location_name: h3.location_name, mark: 'interested' },
              { hunt_id: h1.id, location_name: h1.location_name, mark: 'going' },
            ],
          },
        },
      },
      claudeLink.accessToken,
    );
    const subsetMeta = subsetCard.json?.result?._meta as { cardApproval?: { add_token?: string } } | undefined;
    const subsetToken = subsetMeta?.cardApproval?.add_token;
    expect(subsetToken).toBeTruthy();

    // Unshown hunt refused
    const unshown = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 26,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: subsetToken,
            hunts: [{ hunt_id: h2.id, location_name: h2.location_name, mark: 'going' }],
          },
        },
      },
      claudeLink.accessToken,
    );
    expect(unshown.json?.result?.isError).toBe(true);

    // Unticked subset (just h3) succeeds
    const subsetOk = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 27,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: subsetToken,
            hunts: [{ hunt_id: h3.id, location_name: h3.location_name, mark: 'interested' }],
          },
        },
      },
      claudeLink.accessToken,
    );
    expect(subsetOk.json?.result?.isError).toBeFalsy();

    // Expired approval token refused
    const expiredIssued = await ctx.stores.assistants.issueApprovalToken({
      userId: hunter.userId,
      clientId: CLAUDE_CLIENT_ID,
      action: 'add',
      items: [{ huntId: h3.id, locationName: h3.location_name, status: 'interested', days: null, mode: 'skip' }],
      now: new Date(Date.now() - 20 * 60_000),
    });
    const expiredCall = await mcpCall(
      {
        jsonrpc: '2.0',
        id: 28,
        method: 'tools/call',
        params: {
          name: 'add_hunts',
          arguments: {
            season: 2026,
            approval_token: expiredIssued.token,
            hunts: [{ hunt_id: h3.id, location_name: h3.location_name, mark: 'interested' }],
          },
        },
      },
      claudeLink.accessToken,
    );
    expect(expiredCall.json?.result?.isError).toBe(true);

    // Extra days on an already-booked Going hunt -> show_plan_card labels extra_days_count & change_hunts merges + card undo_change reverts
    const multiDay = hunts.find((h) => h.start_date < h.end_date);
    if (multiDay) {
      await ctx.stores.marks.set(hunter.userId, multiDay.id, 'going', [
        { from: multiDay.start_date, to: multiDay.start_date },
      ]);
      const extraCard = await mcpCall(
        {
          jsonrpc: '2.0',
          id: 29,
          method: 'tools/call',
          params: {
            name: 'show_plan_card',
            arguments: {
              season: 2026,
              hunts: [
                {
                  hunt_id: multiDay.id,
                  location_name: multiDay.location_name,
                  days: [{ from: multiDay.start_date, to: multiDay.end_date }],
                  mark: 'going',
                },
              ],
            },
          },
        },
        claudeLink.accessToken,
      );
      const extraSc = extraCard.json?.result?.structuredContent as {
        items: { action: string; extra_days_count: number }[];
        booked_between: { hunt_id: number }[];
      };
      expect(extraSc.items[0]?.action).toBe('add_days');
      expect(extraSc.items[0]?.extra_days_count).toBeGreaterThan(0);
      const extraMeta = extraCard.json?.result?._meta as { cardApproval?: { change_token?: string } } | undefined;
      const changeToken = extraMeta?.cardApproval?.change_token;
      expect(changeToken).toBeTruthy();

      const changeOk = await mcpCall(
        {
          jsonrpc: '2.0',
          id: 30,
          method: 'tools/call',
          params: {
            name: 'change_hunts',
            arguments: {
              season: 2026,
              approval_token: changeToken,
              hunts: [
                {
                  hunt_id: multiDay.id,
                  location_name: multiDay.location_name,
                  days: [{ from: multiDay.start_date, to: multiDay.end_date }],
                  mark: 'going',
                  mode: 'add_days',
                },
              ],
            },
          },
        },
        claudeLink.accessToken,
      );
      const changeSc = changeOk.json?.result?.structuredContent as { change_id: number; updated: unknown[] };
      expect(changeSc.updated).toHaveLength(1);

      const cardUndo = await mcpCall(
        {
          jsonrpc: '2.0',
          id: 31,
          method: 'tools/call',
          params: { name: 'undo_change', arguments: { change_id: changeSc.change_id } },
        },
        claudeLink.accessToken,
      );
      const cardUndoSc = cardUndo.json?.result?.structuredContent as { reverted: { hunt_id: number }[] };
      expect(cardUndoSc.reverted.map((r) => r.hunt_id)).toEqual([multiDay.id]);
    }
  });

  it('immediately refuses an active access token when the user account is banned', async () => {
    const victim = await signedInUser(ctx, { email: 'banned-link@example.org', role: 'user' });
    const link = await linkAssistant(victim.cookie, {
      clientId: CLAUDE_CLIENT_ID,
      redirectUri: CLAUDE_REDIRECT_URI,
    });
    const okBefore = await mcpCall(
      { jsonrpc: '2.0', id: 40, method: 'tools/call', params: { name: 'get_my_calendar', arguments: {} } },
      link.accessToken,
    );
    expect(okBefore.res.status).toBe(200);

    const banRes = await ctx.request(`/api/admin/users/${victim.userId}/disable`, {
      method: 'POST',
      cookie: adminCookie,
      json: { reason: 'suspended' },
    });
    expect(banRes.status).toBe(200);

    const refusedAfter = await mcpCall(
      { jsonrpc: '2.0', id: 41, method: 'tools/call', params: { name: 'get_my_calendar', arguments: {} } },
      link.accessToken,
    );
    expect(refusedAfter.res.status).toBe(401);
  });

  it('prunes expired tokens, assertions, approval tokens, and >90-day assistant_changes while keeping fresh rows', async () => {
    const conn = openSqlite(':memory:');
    try {
      const now = new Date('2026-12-25T12:00:00.000Z');
      const expiredAt = new Date(now.getTime() - 60_000);
      const futureAt = new Date(now.getTime() + 60 * 60_000);
      const oldIso = new Date(now.getTime() - (ASSISTANT_CHANGE_RETENTION_DAYS + 5) * 86_400_000).toISOString();
      const freshIso = new Date(now.getTime() - 10 * 86_400_000).toISOString();

      conn.db.insert(userTable).values({ id: 'u1', name: 'P', email: 'p@example.org', emailVerified: true }).run();
      conn.db
        .insert(oauthClient)
        .values({ id: 'c1', clientId: CLAUDE_CLIENT_ID, redirectUris: JSON.stringify([CLAUDE_REDIRECT_URI]) })
        .run();
      conn.db
        .insert(oauthAccessToken)
        .values([
          {
            id: 'at-old',
            token: 't-old',
            clientId: CLAUDE_CLIENT_ID,
            userId: 'u1',
            expiresAt: expiredAt,
            createdAt: expiredAt,
            scopes: '["hunts:read"]',
          },
          {
            id: 'at-fresh',
            token: 't-fresh',
            clientId: CLAUDE_CLIENT_ID,
            userId: 'u1',
            expiresAt: futureAt,
            createdAt: now,
            scopes: '["hunts:read"]',
          },
        ])
        .run();
      conn.db
        .insert(oauthRefreshToken)
        .values([
          {
            id: 'rt-old',
            token: 'r-old',
            clientId: CLAUDE_CLIENT_ID,
            userId: 'u1',
            expiresAt: expiredAt,
            createdAt: expiredAt,
            scopes: '["hunts:read"]',
          },
          {
            id: 'rt-fresh',
            token: 'r-fresh',
            clientId: CLAUDE_CLIENT_ID,
            userId: 'u1',
            expiresAt: futureAt,
            createdAt: now,
            scopes: '["hunts:read"]',
          },
        ])
        .run();
      conn.db
        .insert(oauthClientAssertion)
        .values([
          { id: 'ca-old', expiresAt: expiredAt },
          { id: 'ca-fresh', expiresAt: futureAt },
        ])
        .run();
      conn.db
        .insert(assistantChanges)
        .values([
          {
            userId: 'u1',
            clientId: CLAUDE_CLIENT_ID,
            createdAt: oldIso,
            summary: 'Old',
            beforeJson: '[]',
            afterJson: '[]',
          },
          {
            userId: 'u1',
            clientId: CLAUDE_CLIENT_ID,
            createdAt: freshIso,
            summary: 'Fresh',
            beforeJson: '[]',
            afterJson: '[]',
          },
        ])
        .run();

      const { SqliteAssistantStore } = await import('../../src/infra/db/sqlite/assistant-store.js');
      const store = new SqliteAssistantStore(conn.db);
      await store.issueApprovalToken({
        userId: 'u1',
        clientId: CLAUDE_CLIENT_ID,
        action: 'add',
        items: [{ huntId: 1, locationName: 'Test', status: 'going', days: null, mode: 'skip' }],
        now: new Date(now.getTime() - 20 * 60_000),
      });
      await store.issueApprovalToken({
        userId: 'u1',
        clientId: CLAUDE_CLIENT_ID,
        action: 'add',
        items: [{ huntId: 2, locationName: 'Fresh', status: 'going', days: null, mode: 'skip' }],
        now,
      });

      const pruned = await store.pruneExpired(now);
      expect(pruned).toEqual({
        accessTokens: 1,
        refreshTokens: 1,
        clientAssertions: 1,
        approvalTokens: 1,
        changes: 1,
      });
    } finally {
      conn.close();
    }
  });
});

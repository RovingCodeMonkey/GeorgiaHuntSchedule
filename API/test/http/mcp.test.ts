import { resolve } from 'node:path';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { openStores } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { decodePlanLink } from '../../src/domain/plan-link.js';
import type { Stores } from '../../src/domain/stores.js';
import { mountMcp } from '../../src/http/mcp/route.js';
import { errorHandler } from '../../src/http/middleware/error-handler.js';
import type { AppDeps, AppEnv } from '../../src/http/types.js';
import { createLogger, type LogFields, type Logger } from '../../src/lib/logger.js';

interface CapturedLog {
  level: string;
  msg: string;
  fields?: LogFields;
}

function makeCapturingLogger(): { logger: Logger; entries: CapturedLog[] } {
  const entries: CapturedLog[] = [];
  const make = (base: LogFields = {}): Logger => ({
    debug: (msg, fields) => {
      entries.push({ level: 'debug', msg, fields: { ...base, ...fields } });
    },
    info: (msg, fields) => {
      entries.push({ level: 'info', msg, fields: { ...base, ...fields } });
    },
    warn: (msg, fields) => {
      entries.push({ level: 'warn', msg, fields: { ...base, ...fields } });
    },
    error: (msg, fields) => {
      entries.push({ level: 'error', msg, fields: { ...base, ...fields } });
    },
    child: (fields) => make({ ...base, ...fields }),
  });
  return { logger: make(), entries };
}

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

async function parseMcpBody(res: Response): Promise<JsonRpcResponse> {
  const contentType = res.headers.get('content-type') ?? '';
  const text = await res.text();
  if (contentType.includes('text/event-stream')) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines[dataLines.length - 1];
    if (!last) throw new Error(`Expected SSE data frame, got: ${text}`);
    return JSON.parse(last) as JsonRpcResponse;
  }
  return JSON.parse(text) as JsonRpcResponse;
}

async function mcpPost(
  app: Hono<AppEnv>,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<{ res: Response; json: JsonRpcResponse }> {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  const json = await parseMcpBody(res);
  return { res, json };
}

async function initMcp(app: Hono<AppEnv>, protocolVersion: string) {
  return mcpPost(app, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'mcp-test-client', version: '1.0.0' },
    },
  });
}

describe('POST /mcp assistant endpoint (committed 2026 seed)', () => {
  let stores: Stores;
  let offApp: ReturnType<typeof createApp>;
  let onApp: ReturnType<typeof createApp>;
  let deps: AppDeps;
  let logEntries: CapturedLog[];

  beforeAll(async () => {
    const baseEnv = {
      DATABASE_URL: 'sqlite::memory:',
      LLM_PROVIDER: 'none',
      SEED_DIR: resolve(import.meta.dirname, '../../seed'),
      LOCATIONS_CSV: resolve(import.meta.dirname, '../../data/ga-locations-2026.csv'),
    };
    const offConfig = loadConfig({ ...baseEnv, ASSISTANTS: 'off' });
    const onConfig = loadConfig({ ...baseEnv, ASSISTANTS: 'on' });
    const seedLogger = createLogger('error');
    stores = await openStores(onConfig, georgiaProfile, seedLogger);

    const captured = makeCapturingLogger();
    logEntries = captured.entries;

    offApp = createApp({ config: offConfig, logger: seedLogger, profile: georgiaProfile, llm: null, stores });
    deps = { config: onConfig, logger: captured.logger, profile: georgiaProfile, llm: null, stores };
    onApp = createApp(deps);
  }, 120_000);

  afterAll(async () => {
    await stores.close();
  });

  it('returns 404 when ASSISTANTS is off (default)', async () => {
    const res = await offApp.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(res.status).toBe(404);
  });

  it('serves both 2026-07-28 and legacy 2025-11-25 protocol versions statelessly', async () => {
    const expectFiveReadOnlyTools = (json: JsonRpcResponse) => {
      const tools = (json.result?.tools ?? []) as {
        name: string;
        title?: string;
        annotations?: { readOnlyHint?: boolean };
      }[];
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_area',
        'list_options',
        'make_plan_link',
        'plan_season',
        'search_hunts',
      ]);
      for (const tool of tools) {
        expect(tool.title).toBeTruthy();
        expect(tool.annotations?.readOnlyHint).toBe(true);
      }
    };

    // Modern 2026-07-28 (per-request _meta envelope, no initialize handshake required)
    const modernMeta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    };
    const discover = await mcpPost(
      onApp,
      { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: modernMeta } },
      { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'server/discover' },
    );
    expect(discover.res.status).toBe(200);
    expect(discover.res.headers.get('cache-control')).toBe('no-store');
    expect(discover.json.error).toBeUndefined();

    const modernList = await mcpPost(
      onApp,
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: modernMeta } },
      { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' },
    );
    expect(modernList.res.status).toBe(200);
    expect(modernList.res.headers.get('cache-control')).toBe('no-store');
    expectFiveReadOnlyTools(modernList.json);

    // Legacy 2025-11-25 (non-envelope stateless fallback)
    const init = await initMcp(onApp, '2025-11-25');
    expect(init.res.status).toBe(200);
    expect(init.res.headers.get('cache-control')).toBe('no-store');
    expect(init.json.error).toBeUndefined();
    expect(init.json.result?.serverInfo).toMatchObject({ name: 'Georgia Hunting Seasons' });

    const legacyList = await mcpPost(
      onApp,
      { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
      { 'mcp-protocol-version': '2025-11-25' },
    );
    expect(legacyList.res.status).toBe(200);
    expect(legacyList.res.headers.get('cache-control')).toBe('no-store');
    expectFiveReadOnlyTools(legacyList.json);
  });

  it('runs list_options, search_hunts, get_area, plan_season, and make_plan_link accurately', async () => {
    // 1. list_options
    const opts = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'list_options', arguments: {} },
    });
    expect(opts.res.status).toBe(200);
    const optsData = opts.json.result?.structuredContent as {
      states: { code: string }[];
      seasons: number[];
      animals: string[];
      quota_url: string;
      quota_deadlines: { animal: string; closes: string | null; status: string; text: string }[];
    };
    expect(optsData.states.map((s) => s.code)).toEqual(['ga']);
    expect(optsData.seasons).toContain(2026);
    expect(optsData.animals).toContain('Deer');
    expect(optsData.quota_url).toBe('https://georgiawildlife.com/hunting/quota');
    expect(optsData.quota_deadlines.some((q) => q.animal === 'Deer')).toBe(true);

    // 2. search_hunts (with coordinates — also checks privacy logging below)
    const search = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'search_hunts',
        arguments: {
          season: 2026,
          animals: ['Deer'],
          near: { lat: 33.749, lon: -84.388 },
          radius_miles: 60,
          page: 1,
        },
      },
    });
    expect(search.res.status).toBe(200);
    const searchData = search.json.result?.structuredContent as {
      total: number;
      hunts: { id: number; location_name: string; public_land_id: number | null; start_date: string }[];
      search_url: string;
      disclaimer: string;
    };
    expect(searchData.total).toBeGreaterThan(0);
    expect(searchData.hunts.length).toBeLessThanOrEqual(25);
    expect(searchData.search_url).toContain('season=2026');
    expect(searchData.search_url).not.toContain('%5B%222026%22%5D');
    expect(searchData.search_url).not.toContain('33.749');
    expect(searchData.search_url).not.toContain('-84.388');
    expect(searchData.disclaimer).toContain('official regulations');

    const dateSearch = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 111,
      method: 'tools/call',
      params: {
        name: 'search_hunts',
        arguments: {
          season: 2026,
          animals: ['Deer'],
          date_from: '2026-11-01',
          date_to: '2026-11-30',
        },
      },
    });
    const dateSearchData = dateSearch.json.result?.structuredContent as { search_url: string };
    expect(dateSearchData.search_url).toContain('when=dates');
    expect(dateSearchData.search_url).toContain('start_date=2026-11-01');
    expect(dateSearchData.search_url).toContain('end_date=2026-11-30');

    // Matches HTTP API total for the same filter
    const apiSearchRes = await onApp.request('/api/hunts/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'public',
        season: ['2026'],
        animal: ['Deer'],
        lat: 33.749,
        lon: -84.388,
        radius_miles: 60,
        hide_specialty: true,
        limit: 25,
      }),
    });
    expect(apiSearchRes.status).toBe(200);
    const apiSearch = (await apiSearchRes.json()) as { total: number };
    expect(searchData.total).toBe(apiSearch.total);

    // 3. get_area
    const sample = searchData.hunts.find((h) => h.public_land_id !== null);
    if (!sample?.public_land_id) throw new Error('expected at least one hunt linked to a public land');
    const area = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'get_area', arguments: { public_land_id: sample.public_land_id, season: 2026 } },
    });
    expect(area.res.status).toBe(200);
    const areaData = area.json.result?.structuredContent as {
      public_land_id: number;
      name: string;
      area_url: string;
      hunts: unknown[];
    };
    expect(areaData.public_land_id).toBe(sample.public_land_id);
    expect(areaData.area_url).toContain('/area/');
    expect(areaData.hunts.length).toBeGreaterThan(0);

    // 4. plan_season (with coordinates; pin Date so Owner Example 1 weekends are in the future)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-07-15T16:00:00Z'));
    let planned: Awaited<ReturnType<typeof mcpPost>>;
    try {
      planned = await mcpPost(onApp, {
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: {
          name: 'plan_season',
          arguments: {
            season: 2026,
            animals: ['Deer'],
            days: [{ from: '2026-10-24', to: '2026-12-06', weekdays: ['Sat', 'Sun'] }],
            near: { lat: 33.749, lon: -84.388 },
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
    expect(planned.res.status).toBe(200);
    const planData = planned.json.result?.structuredContent as {
      trips: { hunts: { hunt_id: number; location_name: string; days: { from: string; to: string }[] }[] }[];
      review_url: string | null;
      totals: { bonus_hunts: number };
    };
    expect(planData.trips.length).toBe(7);
    expect(planData.totals.bonus_hunts).toBe(7);
    expect(planData.review_url).toContain('/plan?p=');
    expect(planData.review_url).not.toContain('33.749');
    expect(planData.review_url).not.toContain('-84.388');

    // 5. make_plan_link
    const firstTrip = planData.trips[0]?.hunts[0];
    if (!firstTrip) throw new Error('expected first trip');
    const linkRes = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: {
        name: 'make_plan_link',
        arguments: {
          season: 2026,
          hunts: [
            {
              hunt_id: firstTrip.hunt_id,
              location_name: firstTrip.location_name,
              days: firstTrip.days,
              mark: 'going',
            },
          ],
        },
      },
    });
    expect(linkRes.res.status).toBe(200);
    expect(linkRes.json.result?.isError).toBeFalsy();
    const linkData = linkRes.json.result?.structuredContent as { review_url: string; count: number };
    expect(linkData.count).toBe(1);
    const code = new URL(linkData.review_url, 'http://localhost').searchParams.get('p');
    if (!code) throw new Error('expected p query param');
    const decoded = decodePlanLink(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.items).toHaveLength(1);
      expect(decoded.data.items[0]?.huntId).toBe(firstTrip.hunt_id);
    }

    // Privacy check: logs contain tool metadata, never coordinates or arguments
    const serializedLogs = JSON.stringify(logEntries);
    expect(serializedLogs).not.toContain('33.749');
    expect(serializedLogs).not.toContain('-84.388');
    const toolLogs = logEntries.filter((e) => e.msg === 'mcp tool call');
    expect(toolLogs.length).toBeGreaterThanOrEqual(5);
    for (const entry of toolLogs) {
      expect(typeof entry.fields?.tool).toBe('string');
      expect(typeof entry.fields?.durationMs).toBe('number');
      expect(entry.fields?.outcome).toBe('ok');
    }
  });

  it('refuses mismatched name/id, wrong season, invalid days, and unknown state', async () => {
    const search = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: { name: 'search_hunts', arguments: { season: 2026, animals: ['Deer'], page: 1 } },
    });
    const rows = (search.json.result?.structuredContent as { hunts: { id: number; location_name: string }[] }).hunts;
    const hunt = rows[0];
    if (!hunt) throw new Error('expected a hunt');

    const badName = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: {
        name: 'make_plan_link',
        arguments: { season: 2026, hunts: [{ hunt_id: hunt.id, location_name: 'Wrong Place WMA' }] },
      },
    });
    expect(badName.json.result?.isError).toBe(true);

    const badSeason = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: {
        name: 'make_plan_link',
        arguments: { season: 2025, hunts: [{ hunt_id: hunt.id, location_name: hunt.location_name }] },
      },
    });
    expect(badSeason.json.result?.isError).toBe(true);

    const badDays = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 23,
      method: 'tools/call',
      params: {
        name: 'make_plan_link',
        arguments: {
          season: 2026,
          hunts: [
            {
              hunt_id: hunt.id,
              location_name: hunt.location_name,
              days: [{ from: '2026-07-01', to: '2026-07-02' }],
            },
          ],
        },
      },
    });
    expect(badDays.json.result?.isError).toBe(true);

    const badState = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 24,
      method: 'tools/call',
      params: { name: 'list_options', arguments: { state: 'fl' } },
    });
    expect(badState.json.result?.isError).toBe(true);

    const dupHunt = await mcpPost(onApp, {
      jsonrpc: '2.0',
      id: 25,
      method: 'tools/call',
      params: {
        name: 'make_plan_link',
        arguments: {
          season: 2026,
          hunts: [
            { hunt_id: hunt.id, location_name: hunt.location_name, mark: 'going' },
            { hunt_id: hunt.id, location_name: hunt.location_name, mark: 'going' },
          ],
        },
      },
    });
    expect(dupHunt.json.result?.isError).toBe(true);
  });

  it('rejects untrusted Origin headers, allows absent Origin, and enforces 64 KB body cap', async () => {
    const evilOrigin = await onApp.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 30, method: 'tools/list', params: {} }),
    });
    expect(evilOrigin.status).toBe(403);
    expect(evilOrigin.headers.get('cache-control')).toBe('no-store');

    const noOrigin = await mcpPost(onApp, { jsonrpc: '2.0', id: 31, method: 'tools/list', params: {} });
    expect(noOrigin.res.status).toBe(200);
    expect(noOrigin.res.headers.get('cache-control')).toBe('no-store');

    const oversized = await onApp.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 32, method: 'tools/list', pad: 'x'.repeat(70_000) }),
    });
    expect(oversized.status).toBe(413);
  });

  it('refuses a batch, which would hide its later calls from the limits and the scope check', async () => {
    const call = (id: number, name: string) => ({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: {} },
    });
    const res = await onApp.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify([call(1, 'list_filters'), call(2, 'add_hunts')]),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as JsonRpcResponse).error?.code).toBe(-32600);
  });

  it('enforces the /mcp rate limit and concurrency cap with Retry-After', async () => {
    const withDeps = (app: Hono<AppEnv>) => {
      app.use('*', async (c, next) => {
        c.set('deps', deps);
        c.set('log', deps.logger);
        await next();
      });
      app.onError(errorHandler);
    };

    const limitedApp = new Hono<AppEnv>();
    withDeps(limitedApp);
    mountMcp(limitedApp, deps, { requestsPerMinute: 2, maxConcurrent: 10 });

    const r1 = await limitedApp.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 40, method: 'tools/list', params: {} }),
    });
    const r2 = await limitedApp.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 41, method: 'tools/list', params: {} }),
    });
    const r3 = await limitedApp.request('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'tools/list', params: {} }),
    });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.headers.get('retry-after')).toBeTruthy();
    expect(r3.headers.get('cache-control')).toBe('no-store');

    // A made-up token is counted before it is checked, apart from the calls without one.
    const withToken = async (n: number): Promise<number> =>
      (
        await limitedApp.request('/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer made-up-${String(n)}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: n, method: 'tools/list', params: {} }),
        })
      ).status;
    expect([await withToken(1), await withToken(2), await withToken(3)]).toEqual([401, 401, 429]);

    const cappedApp = new Hono<AppEnv>();
    withDeps(cappedApp);
    mountMcp(cappedApp, deps, { requestsPerMinute: 100, maxConcurrent: 1 });
    const reqInit = () => ({
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 50,
        method: 'tools/call',
        params: {
          name: 'plan_season',
          arguments: {
            season: 2026,
            animals: ['Deer'],
            days: [{ from: '2026-10-24', to: '2026-12-06', weekdays: ['Sat', 'Sun'] }],
          },
        },
      }),
    });
    const [c1, c2] = await Promise.all([cappedApp.request('/mcp', reqInit()), cappedApp.request('/mcp', reqInit())]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 429]);
    const rejected = c1.status === 429 ? c1 : c2;
    expect(rejected.headers.get('retry-after')).toBeTruthy();
    expect(rejected.headers.get('cache-control')).toBe('no-store');
  });
});

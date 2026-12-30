/**
 * Every address the server knows, and whether a stranger's requests to it are counted before anything else is looked at. A new
 * route is in here by itself: it either stands behind a limit per address, or is named in `NOT_LIMITED` with the reason.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MCP_REQUESTS_PER_MINUTE } from '../../src/http/mcp/route.js';
import type { AppEnv } from '../../src/http/types.js';
import { APP_URL, authApp } from '../helpers/auth.js';

/**
 * Why an address needs no limit per visitor, by its method and path as the app declares them. `/*` is excepted as a whole: what
 * is answered inside it, such as a new public page, isn't seen here.
 */
const NOT_LIMITED: Readonly<Record<string, string>> = {
  'GET /health': 'for the uptime check; one small query',
  'ALL /*': 'the site’s own files, and what runs before every route',
  'GET /*': 'the site’s own pages (public ones are kept in the server cache)',
  'GET /': 'a redirect',
  'GET /harvest': 'a redirect',
  'GET /area/:area': 'a redirect; one name read by its id',
  'GET /hunt/:state/area/:area': 'a redirect; one name read by its id',
  'ALL /assets/*': 'the site’s own files',
  'GET /robots.txt': 'fixed text',
  'ALL /og/*': 'a header for the pictures',
  'GET /og/*': 'a 404; the pictures have addresses of their own, which are limited',
  'GET /t': 'a fixed page',
};
/** Staff only: everyone else is refused first (tested below), and staff changes are counted per user. */
const STAFF = /^\/api\/admin(?:\/|$)/;

/** Limits of their own; every other address has `PUBLIC_REQUESTS_PER_MINUTE`, one here. */
const OWN_LIMIT: Readonly<Record<string, number>> = { '/mcp': MCP_REQUESTS_PER_MINUTE };

/** What stands for a `*`, where the app hands several addresses on; elsewhere one that nobody made. */
const BEHIND_WILDCARD: Readonly<Record<string, readonly string[]>> = {
  '/api/auth/*': ['sign-in/email', 'get-session', 'callback/google', 'reset-password/x', 'oauth2/token', 'made-up'],
};

interface Address {
  readonly method: string;
  /** As declared, such as `/api/trips/:tripId`. */
  readonly route: string;
  /** With something in place of its parameters. */
  readonly path: string;
}

/** Every address `app` declares that isn't excepted: the staff's, or all others. Middleware counts too, as it can answer alone. */
function addressesOf(app: Hono<AppEnv>, staff = false): Address[] {
  const all = app.routes
    .filter(({ method, path }) => !(`${method} ${path}` in NOT_LIMITED) && STAFF.test(path) === staff)
    .flatMap(({ method, path: route }) => {
      const filled = route.replace(/:\w+(?:\{[^}]*\})?\??/g, '1');
      const paths = (BEHIND_WILDCARD[route] ?? ['made-up']).map((part) => filled.replace(/\*$/, part));
      const methods = method === 'ALL' ? ['GET', 'POST'] : [method];
      return paths.flatMap((path) => methods.map((m) => ({ method: m, route, path })));
    });
  return [...new Map(all.map((a) => [`${a.method} ${a.path}`, a])).values()];
}

/** What the Node server gives the app: the one thing about a caller that no header can change. */
const CONNECTION = { incoming: { socket: { remoteAddress: '198.51.100.7', remotePort: 4711, remoteFamily: 'IPv4' } } };

let asked = 0;
/** Asks once more than the limit allows, each time as someone else as far as the headers say. Null when that was refused. */
async function problemOf(
  app: Hono<AppEnv>,
  { method, route, path }: Address,
  withToken: boolean,
): Promise<string | null> {
  const hasBody = method !== 'GET' && method !== 'HEAD';
  let last = '';
  for (let i = 0; i <= (OWN_LIMIT[route] ?? 1); i += 1) {
    asked += 1;
    const n = String(asked);
    const res = await app.request(
      path,
      {
        method,
        headers: {
          'X-Forwarded-For': `203.0.113.${String(asked % 250)}`,
          Cookie: `better-auth.session_token=made-up-${n}`,
          ...(withToken && { Authorization: `Bearer made-up-${n}` }),
          ...(hasBody && { 'Content-Type': 'application/json' }),
        },
        ...(hasBody && { body: '{}' }),
      },
      CONNECTION,
    );
    last = `${String(res.status)} ${await res.text()}`;
  }
  // By our limit's own code: others answer 429 as well, for one path or for too many at once.
  const refused = method === 'HEAD' ? last.startsWith('429') : /^429 .*"RATE_LIMITED"/.test(last);
  return refused ? null : `${method} ${path}${withToken ? ' with an Authorization header' : ''}: ${last.slice(0, 80)}`;
}

/** The addresses that go on answering a stranger, however often they ask. */
async function unlimited(app: Hono<AppEnv>, addresses: readonly Address[]): Promise<string[]> {
  const found: string[] = [];
  for (const address of addresses) {
    for (const withToken of [false, true]) {
      const problem = await problemOf(app, address, withToken);
      if (problem !== null) found.push(problem);
    }
  }
  return found;
}

/** The staff addresses that answer a stranger with anything but "sign in". */
async function openToStrangers(app: Hono<AppEnv>): Promise<string[]> {
  const found: string[] = [];
  for (const { method, path } of addressesOf(app, true)) {
    const { status } = await app.request(path, { method, headers: { Origin: APP_URL } }, CONNECTION);
    if (status !== 401) found.push(`${method} ${path}: ${String(status)}`);
  }
  return found;
}

describe('the limit per address', () => {
  let dist = '';
  beforeAll(() => {
    dist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Hunts</title><div id="root"></div>');
  });
  afterAll(() => {
    rmSync(dist, { recursive: true, force: true });
  });
  /** With everything switched on. */
  const wholeApp = (): Hono<AppEnv> =>
    authApp({ ASSISTANTS: 'on', WEB_DIST: dist, PUBLIC_REQUESTS_PER_MINUTE: '1' }).app;

  it('comes before sign-in on every address, whatever the headers say', { timeout: 60_000 }, async () => {
    const app = wholeApp();
    const addresses = addressesOf(app);
    // The app's own list, so these stand for its parts: one that lost a part can't pass.
    expect(addresses.map((a) => a.route)).toEqual(
      expect.arrayContaining([
        '/api/hunts/search',
        '/api/me',
        '/api/trips/:tripId/live',
        '/api/auth/*',
        '/mcp',
        '/.well-known/oauth-protected-resource/mcp',
        '/sitemap.xml',
        '/og/area/:file',
      ]),
    );
    expect(await unlimited(app, addresses)).toEqual([]);
  });

  it('names no exception that is gone', () => {
    const routes = new Set(wholeApp().routes.map((r) => `${r.method} ${r.path}`));
    expect(Object.keys(NOT_LIMITED).filter((route) => !routes.has(route))).toEqual([]);
  });

  it('is not needed for staff addresses, as every one refuses a stranger', async () => {
    const app = wholeApp();
    expect(addressesOf(app, true).length).toBeGreaterThan(20);
    expect(await openToStrangers(app)).toEqual([]);
  });

  it('would find a staff address declared where nothing asks who it is', async () => {
    // Before the staff router, whose check runs only for what comes after it.
    const app = new Hono<AppEnv>();
    app.get('/api/admin/stray', (c) => c.json({ ok: true }));
    app.route('/', wholeApp());
    expect(await openToStrangers(app)).toEqual(['GET /api/admin/stray: 200']);
  });

  it('would be missed on another method of an address that needs none', async () => {
    const app = wholeApp();
    app.post('/t', (c) => c.json({ ok: true }));
    const added = addressesOf(app).filter((a) => a.route === '/t');
    expect(await unlimited(app, added)).toContain('POST /t: 200 {"ok":true}');
  });

  it('would be missed here on a new address without one', async () => {
    const app = wholeApp();
    app.post('/webhook', (c) => c.json({ ok: true }));
    const added = addressesOf(app).filter((a) => a.route === '/webhook');
    expect(await unlimited(app, added)).toEqual([
      'POST /webhook: 200 {"ok":true}',
      'POST /webhook with an Authorization header: 200 {"ok":true}',
    ]);
  });
});

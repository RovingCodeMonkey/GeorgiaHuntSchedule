/**
 * Sam's page is left open, and Dale is signed in on that computer by now: whatever the page sends names Sam, and changes
 * nothing of Dale's. The routes are read from the routers, and Better Auth's from the library, so a new one is covered by
 * itself, or fails here until somebody says why it needs no session. Trips have more to say: `trip-named-user.test.ts`.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAGE_USER_HEADER } from '../../src/domain/page-user.js';
import { apiRoutes } from '../../src/http/api.js';
import type { MeResponse, MyAssistantsResponse, NewHomeShortcutResponse } from '../../src/http/rpc.js';
import { createBetterAuth } from '../../src/infra/auth/auth.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { openSqlite, type SqliteConnection } from '../../src/infra/db/sqlite/client.js';
import { memoryMailer } from '../../src/infra/mail/index.js';
import { backgroundTasks } from '../../src/lib/background.js';
import { createLogger } from '../../src/lib/logger.js';
import { ADMIN_ROUTES } from '../helpers/admin-routes.js';
import {
  APP_URL,
  authApp,
  cookiesFrom,
  mergeCookies,
  PASSWORD,
  signedInUser,
  totp,
  type AuthApp,
} from '../helpers/auth.js';
import { memoryPusher, vapidEnv } from '../helpers/push.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

/** Every one of our routes that isn't a plain read, with sample parameters. */
const ROUTES = [
  ...new Set(
    [
      ...apiRoutes.routes
        .filter(({ path }) => !path.startsWith('/admin'))
        .map(({ method, path }) => ({ method, path: `/api${path}`.replaceAll(/:[a-zA-Z]+/g, '1') })),
      ...ADMIN_ROUTES,
    ]
      .filter(({ method }) => method !== 'ALL' && method !== 'GET')
      .map(({ method, path }) => `${method} ${path.replace(/\/$/, '')}`),
  ),
];

/** The ones that look at no sign-in: public searches, and what goes by a key of its own. */
const NEEDS_NO_SESSION = [
  'POST /api/trips/home-shortcut',
  'POST /api/answers/look',
  'POST /api/answers',
  'POST /api/follow',
  'POST /api/follow/heard',
  'POST /api/follow/undo',
  'POST /api/follow/ask-preview',
  'POST /api/follow/ask',
  'POST /api/follow/stop',
  'POST /api/follow/unsubscribe',
  'POST /api/nearby/stop',
  // These look at one only for the viewer's own marks (tested below).
  'POST /api/hunts/search',
  'POST /api/hunts/export',
  'POST /api/hunts/areas/search',
  'POST /api/hunts/names/search',
  'POST /api/hunts/quick-filters/search',
  'POST /api/hunts/locations/search',
  'POST /api/hunts/calendar/search',
  'POST /api/hunts/calendar/month/search',
  'POST /api/hunts/calendar/months/search',
  'POST /api/hunts/calendar/ranges/search',
  'POST /api/plans/build',
  'POST /api/plans/resolve',
];

/** Better Auth's that start a sign-in or an account, or go by a key from an email. */
const FROM_ANY_PAGE = [
  '/request-password-reset',
  '/reset-password',
  '/reset-password/1',
  '/send-verification-email',
  '/sign-in/email',
  '/sign-in/social',
  '/sign-up/email',
];

const REFUSED = 'Someone else is signed in here now. Sign in again to go on.';

const ASSISTANT = {
  client_id: 'https://claude.ai/oauth/mcp-client.json',
  client_name: 'Claude',
  redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
};

describe('a page left open by Sam, with Dale signed in', () => {
  let dir = '';
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let disk: SqliteConnection;

  /** From a page that says it is `named`'s, with Dale's sign-in. */
  const fromPage = (method: string, url: string, named: string | null, json: unknown = {}, cookie = dale.cookie) =>
    ctx.app.request(url, {
      method,
      headers: {
        Origin: APP_URL,
        ...(cookie !== '' && { Cookie: cookie }),
        ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
        ...(named !== null && { [PAGE_USER_HEADER]: named }),
      },
      ...(method !== 'GET' && { body: JSON.stringify(json) }),
    });
  const whoIsIn = async (cookie: string) =>
    ((await (await ctx.request('/api/me', { cookie })).json()) as MeResponse).user?.id;

  /** Every row of every table. */
  const everything = (): Record<string, unknown[]> => {
    const tables = disk.sqlite
      .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all();
    return Object.fromEntries(
      tables.map(({ name }) => [name, disk.sqlite.prepare<[]>(`SELECT * FROM "${name}"`).all()]),
    );
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ga-page-user-'));
    const file = join(dir, 'page-user.db');
    // With assistants and notifications, so that all routes and all of Better Auth's endpoints are there.
    ctx = authApp(
      { ASSISTANTS: 'on', ...vapidEnv() },
      { pusher: memoryPusher(), cimdFetch: () => Promise.resolve(Response.json(ASSISTANT)) },
      openDatabase(`sqlite:${file}`),
    );
    disk = openSqlite(file, { migrate: false });
    sam = await signedInUser(ctx, { email: 'sam@example.org', role: 'user' });
    // Dale may do everything here, so nothing is refused for want of a permission.
    dale = await signedInUser(ctx, { email: 'dale@example.org', role: 'admin', totp: true });
    await ctx.stores.friends.request(sam.userId, dale.userId);
  });
  afterAll(async () => {
    disk.close();
    await ctx.stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  describe('our own routes', () => {
    it('finds them all', () => {
      expect(ROUTES).toEqual(
        expect.arrayContaining([
          'PUT /api/me/profile',
          'POST /api/me/home-shortcut',
          'POST /api/me/assistants/unlink',
          'POST /api/trips',
          'POST /api/nearby/1',
          'POST /api/admin/hunts',
        ]),
      );
      expect(ROUTES).toEqual(expect.arrayContaining(NEEDS_NO_SESSION));
    });

    it.each(ROUTES.filter((r) => !NEEDS_NO_SESSION.includes(r)))(
      '%s is refused, and changes nothing',
      async (route) => {
        const [method = '', url = ''] = route.split(' ');
        const before = everything();
        const res = await fromPage(method, url, sam.userId);
        expect(res.status).toBe(401);
        const text = await res.text();
        expect(text).toContain(REFUSED);
        // Nor does it say who is.
        expect(text).not.toContain(dale.userId);
        expect(text).not.toContain(dale.email);
        expect(everything()).toEqual(before);
      },
    );

    it.each(NEEDS_NO_SESSION)('%s asks nobody’s sign-in, so nobody’s page is refused', async (route) => {
      const [method = '', url = ''] = route.split(' ');
      expect(await (await fromPage(method, url, sam.userId)).text()).not.toContain(REFUSED);
    });

    it('refuses to show Dale’s things on Sam’s page too, and answers Dale’s own page and a made-up name', async () => {
      const read = (named: string | null) => fromPage('GET', '/api/me/profile', named);
      expect((await read(sam.userId)).status).toBe(401);
      expect((await read('nobody')).status).toBe(401);
      expect((await read('')).status).toBe(401);
      expect((await read(dale.userId)).status).toBe(200);
      // Outside trips an old page that names nobody still works.
      expect((await read(null)).status).toBe(200);
    });

    describe('a public search', () => {
      const SEARCHES = NEEDS_NO_SESSION.filter((r) => /^POST [/]api[/]hunts[/]/.test(r)).map((r) => r.slice(5));
      const DAYS = {
        season: 2026,
        from: '2026-09-01',
        to: '2026-09-07',
        ranges: [{ from: '2026-09-05', to: '2026-09-06' }],
      };

      it.each(SEARCHES)('%s with Dale’s marks isn’t answered on Sam’s page', async (url) => {
        const json = { ...DAYS, marks: ['going'] };
        const sams = await fromPage('POST', url, sam.userId, json);
        expect(await sams.text()).toContain(REFUSED);
        expect(sams.status).toBe(401);
        for (const named of [dale.userId, null]) {
          expect((await fromPage('POST', url, named, json)).status).not.toBe(401);
        }
      });

      it('in the order Dale’s marks change isn’t either; one that has nothing of theirs is', async () => {
        const recommended = { sort: 'recommended', animal: ['Deer'] };
        expect((await fromPage('POST', '/api/hunts/search', sam.userId, recommended)).status).toBe(401);
        expect((await fromPage('POST', '/api/hunts/search', dale.userId, recommended)).status).toBe(200);
        expect((await fromPage('POST', '/api/hunts/search', sam.userId, {})).status).toBe(200);
      });
    });

    it('says who is signed in to any page: that is how it finds out', async () => {
      const res = await fromPage('GET', '/api/me', sam.userId);
      expect(res.status).toBe(200);
      expect(((await res.json()) as MeResponse).user?.id).toBe(dale.userId);
    });

    it('lets nobody in by the name alone', async () => {
      expect((await fromPage('GET', '/api/me/profile', sam.userId, {}, '')).status).toBe(401);
    });

    it('takes the phone’s own key whoever’s page or sign-in comes with it', async () => {
      const made = await fromPage('POST', '/api/me/home-shortcut', dale.userId);
      expect(made.status).toBe(201);
      const { token } = (await made.json()) as NewHomeShortcutResponse;
      const res = await ctx.app.request('/api/trips/home-shortcut', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Cookie: dale.cookie, [PAGE_USER_HEADER]: sam.userId },
      });
      expect(res.status).toBe(200);
    });
  });

  describe('Better Auth’s', () => {
    /** "POST /change-password", read from the library as the site sets it up, with sample parameters. */
    const endpoints = (): { readonly method: 'GET' | 'POST'; readonly path: string }[] => {
      if (!ctx.config.auth) throw new Error('auth config missing');
      const { api } = createBetterAuth({
        config: ctx.config.auth,
        database: ctx.database.authDatabase,
        mailer: memoryMailer(),
        audit: ctx.stores.audit,
        limits: ctx.stores.limits,
        trips: ctx.stores.trips,
        background: backgroundTasks(createLogger('error')),
        sessionEnded: () => undefined,
        logger: createLogger('error'),
        assistantsEnabled: true,
      });
      interface Endpoint {
        readonly path?: string;
        readonly options?: { readonly method?: string | readonly string[]; readonly metadata?: { SERVER_ONLY?: true } };
      }
      return (Object.values(api) as unknown as Endpoint[]).flatMap(({ path, options }) => {
        if (path === undefined || options?.metadata?.SERVER_ONLY) return [];
        return [options?.method ?? 'GET']
          .flat()
          .filter((method) => method === 'GET' || method === 'POST')
          .map((method) => ({ method, path: path.replaceAll(/:[a-zA-Z]+/g, '1') }));
      });
    };

    it('are all refused and change nothing, but those that start a sign-in or an account', async () => {
      const all = endpoints();
      const paths = all.map((e) => e.path);
      expect(paths).toEqual(
        expect.arrayContaining([
          '/change-email',
          '/change-password',
          '/delete-user',
          '/link-social',
          '/oauth2/consent',
          '/revoke-other-sessions',
          '/sign-out',
          '/two-factor/disable',
          '/two-factor/enable',
          '/unlink-account',
          '/update-user',
          '/admin/set-role',
          ...FROM_ANY_PAGE,
        ]),
      );
      const before = everything();
      const answered: string[] = [];
      for (const { method, path } of all) {
        if (FROM_ANY_PAGE.includes(path)) continue;
        const res = await fromPage(method, `/api/auth${path}`, sam.userId);
        if (res.status !== 401 || !(await res.text()).includes(REFUSED)) answered.push(`${method} ${path}`);
        expect(res.headers.get('set-cookie'), path).toBeNull();
        expect(res.headers.get('clear-site-data'), path).toBeNull();
      }
      expect(answered).toEqual([]);
      expect(everything()).toEqual(before);
      expect(await whoIsIn(dale.cookie)).toBe(dale.userId);
    });

    it('link no assistant to Dale’s account from Sam’s page', async () => {
      const authorize = new URLSearchParams({
        response_type: 'code',
        client_id: ASSISTANT.client_id,
        redirect_uri: ASSISTANT.redirect_uris[0] ?? '',
        scope: 'hunts:read hunts:write offline_access',
        resource: `${APP_URL}/mcp`,
        code_challenge: createHash('sha256').update('x'.repeat(43)).digest('base64url'),
        code_challenge_method: 'S256',
        state: 'xyz123',
      });
      const asked = await ctx.request(`/api/auth/oauth2/authorize?${authorize.toString()}`, {
        cookie: dale.cookie,
        headers: { Accept: 'application/json' },
      });
      const { search } = new URL(((await asked.json()) as { url: string }).url, APP_URL);
      const consent = (named: string) =>
        fromPage('POST', '/api/auth/oauth2/consent', named, { accept: true, oauth_query: search.slice(1) });
      const linked = async () =>
        (
          (await (await ctx.request('/api/me/assistants', { cookie: dale.cookie })).json()) as MyAssistantsResponse
        ).assistants.map((a) => a.client_id);

      const refused = await consent(sam.userId);
      expect(refused.status).toBe(401);
      expect(await refused.text()).toContain(REFUSED);
      expect(await linked()).toEqual([]);

      // The same request from Dale's own page links it, so it was the name that stopped it.
      const res = await consent(dale.userId);
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await linked()).toEqual([ASSISTANT.client_id]);
    });

    it('let anyone sign in, whatever name the page has', async () => {
      const signIn = (cookie: string) =>
        fromPage('POST', '/api/auth/sign-in/email', sam.userId, { email: dale.email, password: PASSWORD }, cookie);
      const res = await signIn('');
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ twoFactorRedirect: true });
      // Dale's code: no session yet, so there is nobody to protect.
      const waiting = cookiesFrom(res);
      const code = await fromPage(
        'POST',
        '/api/auth/two-factor/verify-totp',
        sam.userId,
        { code: totp(dale.totpSecret ?? new Uint8Array()) },
        waiting,
      );
      expect(code.status, await code.clone().text()).toBe(200);
      expect(await whoIsIn(mergeCookies(waiting, cookiesFrom(code)))).toBe(dale.userId);
      // Also with Dale's sign-in there.
      expect((await signIn(dale.cookie)).status).toBe(200);
    });

    it.each(['/request-password-reset', '/reset-password', '/send-verification-email', '/sign-up/email'])(
      '%s goes on from anyone’s page',
      async (path) => {
        const res = await fromPage('POST', `/api/auth${path}`, sam.userId, {
          email: 'lee@example.org',
          name: 'Lee',
          password: PASSWORD,
          newPassword: PASSWORD,
          token: 'none',
        });
        expect(await res.text()).not.toContain(REFUSED);
      },
    );

    it('do as Dale’s own page says, and an old page’s that names nobody', async () => {
      const rename = (named: string | null, name: string) => fromPage('POST', '/api/auth/update-user', named, { name });
      expect((await rename(sam.userId, 'Sam')).status).toBe(401);
      expect((await rename(dale.userId, 'Dale W')).status).toBe(200);
      expect((await rename(null, 'Dale')).status).toBe(200);
    });
  });
});

import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { verifyPassword } from 'better-auth/crypto';
import { createApp } from '../../src/app.js';
import type { AppDeps } from '../../src/http/types.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { PAGE_USER_HEADER } from '../../src/domain/page-user.js';
import type { RoleName } from '../../src/domain/permissions.js';
import { createAuthService, type AuthService } from '../../src/infra/auth/index.js';
import { openDatabase, type Database } from '../../src/infra/db/index.js';
import { memoryMailer } from '../../src/infra/mail/index.js';
import { createLogger } from '../../src/lib/logger.js';
import { keyFromTotpUri, totp } from '../../src/lib/totp.js';

export { totp };

export const APP_URL = 'http://localhost:5173';
export const PASSWORD = 'correct horse battery staple';

type AuthAppExtra = Partial<
  Pick<
    AppDeps,
    | 'harvestSource'
    | 'sourceArchive'
    | 'jobs'
    | 'landOutlineSource'
    | 'sourceProbes'
    | 'logger'
    | 'pusher'
    | 'tripLive'
    | 'messageLimiter'
  >
> & { readonly mailer?: ReturnType<typeof memoryMailer>; readonly cimdFetch?: ClientMetadataResourceFetch };

/** Who `signedInUser` signed in, by the cookie they got. */
const userOf = new Map<string, string>();

/** The user's name on what changes a trip, as the site's own pages put it there; nothing on other requests. */
function tripName(cookie: string | undefined, path: string, method: string): Record<string, string> {
  const userId = cookie === undefined ? undefined : userOf.get(cookie);
  if (userId === undefined || method === 'GET' || !new URL(path, APP_URL).pathname.startsWith('/api/trips')) return {};
  return { [PAGE_USER_HEADER]: userId };
}

/**
 * An app with sign-in enabled over a fresh in-memory database (or `database`, to run a second
 * server with other settings over the same one); emails are kept in `mailer.sent`.
 */
export function authApp(
  env: Record<string, string> = {},
  { mailer: givenMailer, cimdFetch, ...extra }: AuthAppExtra = {},
  database: Database = openDatabase('sqlite::memory:'),
) {
  const config = loadConfig({
    LLM_PROVIDER: 'none',
    BETTER_AUTH_SECRET: 'test-secret-0123456789-0123456789-abcdef',
    APP_URL,
    PWNED_PASSWORD_CHECK: 'false', // no network in tests
    ...env,
  });
  if (!config.auth) throw new Error('auth config missing');
  const { stores, authDatabase } = database;
  const mailer = givenMailer ?? memoryMailer();
  const logger = createLogger('error');
  const auth = createAuthService({
    config: config.auth,
    database: authDatabase,
    mailer,
    audit: stores.audit,
    limits: stores.limits,
    trips: stores.trips,
    assistants: stores.assistants,
    assistantsEnabled: config.assistants,
    ...(cimdFetch ? { cimdFetch } : {}),
    logger,
  });
  const app = createApp({ config, logger, profile: georgiaProfile, llm: null, stores, auth, ...extra });

  /** Browser-like request: same-origin `Origin`, cookies from `cookie` (and whose they are, on a trip), JSON body. */
  const request = (
    path: string,
    init: {
      method?: string;
      json?: unknown;
      cookie?: string;
      headers?: Record<string, string>;
      body?: RequestInit['body'];
    } = {},
  ): Promise<Response> => {
    let body = init.body;
    const method = init.method ?? (body === undefined && init.json === undefined ? 'GET' : 'POST');
    const headers: Record<string, string> = {
      Origin: APP_URL,
      ...tripName(init.cookie, path, method),
      ...init.headers,
    };
    if (init.cookie) headers.Cookie = init.cookie;
    if (init.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    return Promise.resolve(app.request(path, { method, headers, body }));
  };

  return { app, stores, auth, mailer, request, database, config };
}

export type AuthApp = ReturnType<typeof authApp>;

/** `name=value; name2=value2` from a response's Set-Cookie headers. */
export function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

/** Invites a user (as the command line does), accepts with a password and signs in. */
export async function signedInUser(ctx: AuthApp, opts: { email?: string; role?: RoleName; totp?: boolean } = {}) {
  const email = opts.email ?? 'staff@example.org';
  const { url, userId } = await inviteVia(ctx.auth, email, opts.role ?? 'admin');
  const token = new URL(url).searchParams.get('token') ?? '';
  const reset = await ctx.request('/api/auth/reset-password', { json: { token, newPassword: PASSWORD } });
  if (!reset.ok) throw new Error(`accept invite failed: ${String(reset.status)} ${await reset.text()}`);

  const signIn = await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } });
  if (!signIn.ok) {
    const answer = `${String(signIn.status)} ${await signIn.text()}`;
    throw new Error(`sign-in failed: ${answer}; ${await credentialReport(ctx, userId, email)}`);
  }
  let cookie = cookiesFrom(signIn);
  let totpSecret: Uint8Array | null = null;
  if (opts.totp) ({ secret: totpSecret, cookie } = await enableTotp(ctx, cookie, userId));
  userOf.set(cookie, userId);
  return { userId, email, cookie, totpSecret };
}

/**
 * What the database holds for a user who was just refused the right password: the users with
 * this email, and each account row with whether its stored hash verifies `PASSWORD`. Added for a
 * failure seen only on one loaded machine (docs/history/2026-12-api-auth-test-flake.md), so that
 * if it shows again the message tells a missing row from a hash that no longer matches.
 */
export async function credentialReport(ctx: AuthApp, userId: string, email?: string): Promise<string> {
  try {
    const adapter = ctx.database.authDatabase({});
    const accounts = await adapter.findMany<{ providerId: string; password?: string | null }>({
      model: 'account',
      where: [{ field: 'userId', value: userId }],
    });
    const rows = await Promise.all(
      accounts.map(async (a) => {
        if (!a.password) return `${a.providerId} (no hash)`;
        const verifies = await verifyPassword({ hash: a.password, password: PASSWORD });
        return `${a.providerId} (hash ${verifies ? 'verifies' : 'does NOT verify'})`;
      }),
    );
    const users = email
      ? await adapter.findMany<{ id: string }>({ model: 'user', where: [{ field: 'email', value: email }] })
      : null;
    const who = users ? `users with this email: ${users.map((u) => u.id).join(', ') || 'none'}; ` : '';
    return `${who}accounts of ${userId}: ${rows.join(', ') || 'none'}`;
  } catch (error) {
    return `credential report failed: ${String(error)}`;
  }
}

export function inviteVia(auth: AuthService, email: string, role: RoleName) {
  return auth.invite(
    { email, name: email.split('@')[0] ?? email, role },
    { headers: null, actor: { userId: null, label: 'test', requestId: null } },
  );
}

/**
 * Turns on authenticator-app MFA the way the account page does. Returns the TOTP secret and the
 * session cookie, which Better Auth reissues on enrolment.
 */
export async function enableTotp(
  ctx: AuthApp,
  cookie: string,
  userId?: string,
): Promise<{ secret: Uint8Array; cookie: string }> {
  const enable = await ctx.request('/api/auth/two-factor/enable', { json: { password: PASSWORD }, cookie });
  if (!enable.ok) {
    const answer = `${String(enable.status)} ${await enable.text()}`;
    const report = userId ? `; ${await credentialReport(ctx, userId)}` : '';
    throw new Error(`2FA enable failed: ${answer}${report}`);
  }
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = keyFromTotpUri(totpURI);
  const verify = await ctx.request('/api/auth/two-factor/verify-totp', { json: { code: totp(secret) }, cookie });
  if (!verify.ok) throw new Error(`2FA verify failed: ${String(verify.status)} ${await verify.text()}`);
  return { secret, cookie: mergeCookies(cookie, cookiesFrom(verify)) };
}

/** Moves the account's first day into the past: a new one may not invite people by email (`friends.ts`). */
export async function ageAccount(ctx: AuthApp, userId: string, days = 2): Promise<void> {
  await ctx.database.authDatabase({}).update({
    model: 'user',
    where: [{ field: 'id', value: userId }],
    update: { createdAt: new Date(Date.now() - days * 24 * 60 * 60_000) },
  });
}

/** Later cookies replace earlier ones with the same name. */
export function mergeCookies(...lists: string[]): string {
  const jar = new Map<string, string>();
  for (const list of lists)
    for (const pair of list.split('; ').filter(Boolean)) jar.set(pair.slice(0, pair.indexOf('=')), pair);
  return [...jar.values()].join('; ');
}

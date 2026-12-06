import { createHmac } from 'node:crypto';
import { createApp } from '../../src/app.js';
import type { AppDeps } from '../../src/http/types.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { RoleName } from '../../src/domain/permissions.js';
import { createAuthService, type AuthService } from '../../src/infra/auth/index.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { memoryMailer } from '../../src/infra/mail/index.js';
import { createLogger } from '../../src/lib/logger.js';

export const APP_URL = 'http://localhost:5173';
export const PASSWORD = 'correct horse battery staple';

/** An app with sign-in enabled over a fresh in-memory database; emails are kept in `mailer.sent`. */
export function authApp(
  env: Record<string, string> = {},
  extra: Pick<AppDeps, 'harvestSource' | 'sourceArchive' | 'sourceProbes'> = {},
) {
  const config = loadConfig({
    LLM_PROVIDER: 'none',
    BETTER_AUTH_SECRET: 'test-secret-0123456789-0123456789-abcdef',
    APP_URL,
    PWNED_PASSWORD_CHECK: 'false', // no network in tests
    ...env,
  });
  if (!config.auth) throw new Error('auth config missing');
  const { stores, authDatabase } = openDatabase('sqlite::memory:');
  const mailer = memoryMailer();
  const logger = createLogger('error');
  const auth = createAuthService({
    config: config.auth,
    database: authDatabase,
    mailer,
    audit: stores.audit,
    limits: stores.limits,
    logger,
  });
  const app = createApp({ config, logger, profile: georgiaProfile, llm: null, stores, auth, ...extra });

  /** Browser-like request: same-origin `Origin`, cookies from `cookie`, JSON body. */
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
    const headers: Record<string, string> = { Origin: APP_URL, ...init.headers };
    if (init.cookie) headers.Cookie = init.cookie;
    let body = init.body;
    if (init.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    return Promise.resolve(
      app.request(path, { method: init.method ?? (body === undefined ? 'GET' : 'POST'), headers, body }),
    );
  };

  return { app, stores, auth, mailer, request };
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
  if (!signIn.ok) throw new Error(`sign-in failed: ${String(signIn.status)} ${await signIn.text()}`);
  let cookie = cookiesFrom(signIn);
  let totpSecret: Uint8Array | null = null;
  if (opts.totp) ({ secret: totpSecret, cookie } = await enableTotp(ctx, cookie));
  return { userId, email, cookie, totpSecret };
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
export async function enableTotp(ctx: AuthApp, cookie: string): Promise<{ secret: Uint8Array; cookie: string }> {
  const enable = await ctx.request('/api/auth/two-factor/enable', { json: { password: PASSWORD }, cookie });
  if (!enable.ok) throw new Error(`2FA enable failed: ${String(enable.status)} ${await enable.text()}`);
  const { totpURI } = (await enable.json()) as { totpURI: string };
  const secret = base32Decode(new URL(totpURI).searchParams.get('secret') ?? '');
  const verify = await ctx.request('/api/auth/two-factor/verify-totp', { json: { code: totp(secret) }, cookie });
  if (!verify.ok) throw new Error(`2FA verify failed: ${String(verify.status)} ${await verify.text()}`);
  return { secret, cookie: mergeCookies(cookie, cookiesFrom(verify)) };
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as authenticator apps compute it. */
export function totp(secret: Uint8Array, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

function base32Decode(text: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of text.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) throw new Error(`bad base32 "${ch}"`);
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Uint8Array.from(bytes);
}

/** Later cookies replace earlier ones with the same name. */
export function mergeCookies(...lists: string[]): string {
  const jar = new Map<string, string>();
  for (const list of lists)
    for (const pair of list.split('; ').filter(Boolean)) jar.set(pair.slice(0, pair.indexOf('=')), pair);
  return [...jar.values()].join('; ');
}

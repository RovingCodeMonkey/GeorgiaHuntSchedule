import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { warnUnreadableMfa } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { MeResponse } from '../../src/http/rpc.js';
import { assertLocalSite, DEV_ADMIN_EMAIL, makeDevAdmin } from '../../src/infra/auth/dev-admin.js';
import { createLogger, type Logger } from '../../src/lib/logger.js';
import { base32Decode, base32Encode } from '../../src/lib/totp.js';
import {
  APP_URL,
  authApp,
  type AuthApp,
  cookiesFrom,
  enableTotp,
  inviteVia,
  mergeCookies,
  PASSWORD,
  signedInUser,
  totp,
} from '../helpers/auth.js';
import { memoryStores } from '../helpers/stores.js';

/** A staff-only endpoint: with a valid staff session and no file it fails validation (400), not auth. */
const STAFF_ENDPOINT = '/api/admin/imports?format=json';
const staffPost = (ctx: ReturnType<typeof authApp>, cookie?: string) =>
  ctx.request(STAFF_ENDPOINT, { method: 'POST', body: new FormData(), ...(cookie && { cookie }) });

const errorCode = async (res: Response) => (await res.json()) as { error?: { code?: string }; code?: string };

afterEach(() => {
  vi.useRealTimers();
});

describe('sign-in switched off (no BETTER_AUTH_SECRET)', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('hides every auth and staff endpoint (404)', async () => {
    expect((await app.request('/api/auth/get-session')).status).toBe(404);
    expect((await app.request('/api/auth/sign-in/email', { method: 'POST' })).status).toBe(404);
    expect((await app.request(STAFF_ENDPOINT, { method: 'POST', body: new FormData() })).status).toBe(404);
  });

  it('tells the Web app sign-in is off', async () => {
    expect(await (await app.request('/api/auth-config')).json()).toMatchObject({ enabled: false, providers: [] });
  });
});

describe('auth-config', () => {
  it('lists the sign-in methods and the sign-up mode', async () => {
    const ctx = authApp({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' });
    expect(await (await ctx.request('/api/auth-config')).json()).toEqual({
      enabled: true,
      signupMode: 'open',
      providers: ['email', 'google'],
      minPasswordLength: 15,
    });
  });
});

describe('invite-only accounts', () => {
  it('has no self sign-up', async () => {
    const ctx = authApp({ SIGNUP_MODE: 'invite' });
    const res = await ctx.request('/api/auth/sign-up/email', {
      json: { email: 'new@example.org', password: PASSWORD, name: 'New' },
    });
    expect(res.status).toBe(404);
  });

  it('invites by email; the single-use link sets a password and signs in', async () => {
    const ctx = authApp();
    const { url } = await inviteVia(ctx.auth, 'Invitee@Example.org', 'admin');
    expect(url.startsWith(`${APP_URL}/accept-invite?token=`)).toBe(true);
    expect(ctx.mailer.sent).toHaveLength(1);
    expect(ctx.mailer.sent[0]?.to).toBe('invitee@example.org');
    expect(ctx.mailer.sent[0]?.text).toContain(url);

    const token = new URL(url).searchParams.get('token') ?? '';
    const accept = (pw: string) => ctx.request('/api/auth/reset-password', { json: { token, newPassword: pw } });
    expect((await accept('too short')).status).toBe(400);
    expect((await accept(PASSWORD)).status).toBe(200);
    expect((await accept(PASSWORD)).status).toBe(400); // used once

    const signIn = await ctx.request('/api/auth/sign-in/email', {
      json: { email: 'invitee@example.org', password: PASSWORD },
    });
    expect(signIn.status).toBe(200);
    const session = await ctx.request('/api/auth/get-session', { cookie: cookiesFrom(signIn) });
    expect(await session.json()).toMatchObject({ user: { email: 'invitee@example.org', role: 'admin' } });
  });

  it('refuses a second account for the same email', async () => {
    const ctx = authApp();
    await inviteVia(ctx.auth, 'dup@example.org', 'admin');
    await expect(inviteVia(ctx.auth, 'DUP@example.org', 'admin')).rejects.toMatchObject({ status: 409 });
  });
});

describe('staff endpoints', () => {
  it('need a session (401)', async () => {
    const ctx = authApp();
    const res = await staffPost(ctx);
    expect(res.status).toBe(401);
    expect((await errorCode(res)).error?.code).toBe('UNAUTHORIZED');
  });

  it('refuse a role without the permission (403)', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx, { role: 'user' });
    const res = await staffPost(ctx, cookie);
    expect(res.status).toBe(403);
    expect((await errorCode(res)).error?.code).toBe('FORBIDDEN');
  });

  it('require MFA for admins (403 MFA_REQUIRED), then let them in', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx);
    const before = await staffPost(ctx, cookie);
    expect(before.status).toBe(403);
    expect((await errorCode(before)).error?.code).toBe('MFA_REQUIRED');

    const { cookie: mfaCookie } = await signedInUser(ctx, { email: 'mfa@example.org', totp: true });
    expect((await staffPost(ctx, mfaCookie)).status).toBe(400); // past auth; the upload itself is invalid
  });

  it('ask for a code when this sign-in did not use the authenticator app (403 MFA_STEP_UP)', async () => {
    const ctx = authApp();
    // Signed in on two devices with a password, then the app is set up on the first: the second
    // session never proved it, as with a Google or Microsoft sign-in.
    const { userId, email, cookie: first } = await signedInUser(ctx);
    const other = cookiesFrom(await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } }));
    const { secret, cookie: enrolled } = await enableTotp(ctx, first);
    expect((await staffPost(ctx, enrolled)).status).toBe(400); // setting it up proved it

    const refused = await staffPost(ctx, other);
    expect(refused.status).toBe(403);
    expect((await errorCode(refused)).error?.code).toBe('MFA_STEP_UP');
    const viaBetterAuth = await ctx.request('/api/auth/admin/list-users', { cookie: other });
    expect(viaBetterAuth.status).toBe(403);
    expect(((await viaBetterAuth.json()) as { code?: string }).code).toBe('MFA_STEP_UP');
    const me = (await (await ctx.request('/api/me', { cookie: other })).json()) as MeResponse;
    expect(me.user).toMatchObject({ mfaEnrolled: true, mfaVerified: false });

    // A wrong code changes nothing; the right one confirms this session.
    const wrong = await ctx.request('/api/auth/two-factor/verify-totp', { json: { code: '000000' }, cookie: other });
    expect(wrong.ok).toBe(false);
    expect((await staffPost(ctx, other)).status).toBe(403);
    const stepUp = await ctx.request('/api/auth/two-factor/verify-totp', {
      json: { code: totp(secret) },
      cookie: other,
    });
    expect(stepUp.status).toBe(200);
    expect((await staffPost(ctx, other)).status).toBe(400);
    const after = (await (await ctx.request('/api/me', { cookie: other })).json()) as MeResponse;
    expect(after.user).toMatchObject({ mfaVerified: true });

    // Codes to confirm a session are limited per user (10 an hour).
    for (let i = 0; i < 10; i++) await ctx.stores.limits.hit(`mfa-step-up:${userId}`, 10, 60 * 60_000);
    const limited = await ctx.request('/api/auth/two-factor/verify-totp', {
      json: { code: totp(secret) },
      cookie: enrolled,
    });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ code: 'TOO_MANY_CODES' });
  });

  it('offer no passkeys: only an authenticator app counts as staff MFA', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx);
    const res = await ctx.app.request('/api/auth/passkey/generate-register-options', { headers: { cookie } });
    expect(res.status).toBe(404);
  });

  it('ask for a new sign-in after 12 hours', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx, { totp: true });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 13 * 60 * 60 * 1000 });
    const res = await staffPost(ctx, cookie);
    expect(res.status).toBe(401);
    expect((await errorCode(res)).error?.code).toBe('SESSION_EXPIRED');
  });

  it('reject form posts from another origin (CSRF)', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx, { totp: true });
    const res = await ctx.request(STAFF_ENDPOINT, {
      method: 'POST',
      body: new FormData(),
      cookie,
      headers: { Origin: 'https://evil.example' },
    });
    expect(res.status).toBe(403);
  });
});

describe('two-factor sign-in', () => {
  it('asks for the authenticator code after the password', async () => {
    const ctx = authApp();
    const { email, totpSecret } = await signedInUser(ctx, { totp: true });
    const first = await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } });
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });

    const second = await ctx.request('/api/auth/two-factor/verify-totp', {
      json: { code: totp(totpSecret ?? new Uint8Array()) },
      cookie: cookiesFrom(first),
    });
    expect(second.status).toBe(200);
    expect((await staffPost(ctx, mergeCookies(cookiesFrom(first), cookiesFrom(second)))).status).toBe(400);
  });
});

describe('the last administrator', () => {
  it('cannot be demoted or delete their own account', async () => {
    const ctx = authApp();
    const { userId, cookie } = await signedInUser(ctx, { totp: true });
    const demote = await ctx.request('/api/auth/admin/set-role', { json: { userId, role: 'user' }, cookie });
    expect(demote.status).toBe(409);
    expect((await errorCode(demote)).code).toBe('LAST_ADMIN');

    const del = await ctx.request('/api/auth/delete-user', { json: { password: PASSWORD }, cookie });
    expect(del.status).toBe(409);
    expect(await ctx.request('/api/auth/get-session', { cookie }).then((r) => r.json())).toMatchObject({
      user: { id: userId },
    });
  });

  it('can be demoted once another admin exists', async () => {
    const ctx = authApp();
    const { userId, cookie } = await signedInUser(ctx, { totp: true });
    await inviteVia(ctx.auth, 'second@example.org', 'admin');
    const demote = await ctx.request('/api/auth/admin/set-role', { json: { userId, role: 'user' }, cookie });
    expect(demote.status).toBe(200);
  });

  it("Better Auth's user-admin endpoints also need MFA", async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx);
    const res = await ctx.request('/api/auth/admin/list-users', { cookie });
    expect(res.status).toBe(403);
    expect((await errorCode(res)).code).toBe('MFA_REQUIRED');
  });
});

describe('open registration', () => {
  it('creates plain users who must verify their email and cannot reach staff endpoints', async () => {
    const ctx = authApp({ SIGNUP_MODE: 'open' });
    const sneaky = await ctx.request('/api/auth/sign-up/email', {
      json: { email: 'hunter@example.org', password: PASSWORD, name: 'Hunter', role: 'admin' },
    });
    expect(sneaky.status).toBe(400); // nobody picks their own role
    const signUp = await ctx.request('/api/auth/sign-up/email', {
      json: { email: 'hunter@example.org', password: PASSWORD, name: 'Hunter' },
    });
    expect(signUp.status).toBe(200);

    const early = await ctx.request('/api/auth/sign-in/email', {
      json: { email: 'hunter@example.org', password: PASSWORD },
    });
    expect(early.status).toBe(403); // email not verified yet

    const link = /https?:\/\/\S+verify-email\S+/.exec(ctx.mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
    const verify = await ctx.request(link.replace(APP_URL, ''));
    expect(verify.status).toBeLessThan(400);

    const signIn = await ctx.request('/api/auth/sign-in/email', {
      json: { email: 'hunter@example.org', password: PASSWORD },
    });
    expect(signIn.status).toBe(200);
    const cookie = cookiesFrom(signIn);
    const session = await ctx.request('/api/auth/get-session', { cookie });
    expect(await session.json()).toMatchObject({ user: { role: 'user' } });
    expect((await staffPost(ctx, cookie)).status).toBe(403);
  });
});

describe('registration with approval', () => {
  it('keeps new accounts disabled until an admin approves them', async () => {
    const ctx = authApp({ SIGNUP_MODE: 'approval' });
    await ctx.request('/api/auth/sign-up/email', {
      json: { email: 'pending@example.org', password: PASSWORD, name: 'Pending' },
    });
    const link = /https?:\/\/\S+verify-email\S+/.exec(ctx.mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
    await ctx.request(link.replace(APP_URL, ''));
    const signIn = await ctx.request('/api/auth/sign-in/email', {
      json: { email: 'pending@example.org', password: PASSWORD },
    });
    expect(signIn.status).toBe(403);
  });
});

describe('audit log', () => {
  it('records invitations and sign-ins without secrets', async () => {
    const ctx = authApp();
    await signedInUser(ctx);
    const { entries } = await ctx.stores.audit.list();
    const actions = entries.map((e) => e.action);
    expect(actions).toContain('user.invite');
    expect(actions).toContain('user.sign-in');
    expect(JSON.stringify(entries)).not.toContain(PASSWORD);
  });
});

describe('GET /api/me', () => {
  it('returns the sign-in options and no user when signed out', async () => {
    const ctx = authApp();
    expect(await (await ctx.request('/api/me')).json()).toMatchObject({ config: { enabled: true }, user: null });
  });

  it('describes the signed-in user, their MFA state and staff access', async () => {
    const ctx = authApp();
    const { cookie } = await signedInUser(ctx);
    const before = (await (await ctx.request('/api/me', { cookie })).json()) as { user: Record<string, unknown> };
    expect(before.user).toMatchObject({ email: 'staff@example.org', staff: true, mfaEnrolled: false });

    const { cookie: plain } = await signedInUser(ctx, { email: 'plain@example.org', role: 'user', totp: true });
    const after = (await (await ctx.request('/api/me', { cookie: plain })).json()) as { user: Record<string, unknown> };
    expect(after.user).toMatchObject({ staff: false, mfaEnrolled: true, twoFactorEnabled: true });
  });
});

const CLI = { actor: { userId: null, label: 'command line', requestId: null } };
const OLD_SECRET = 'test-secret-0123456789-0123456789-abcdef';
const NEW_SECRET = 'rotated-secret-9876543210-9876543210-xyz';

/** Password, then the authenticator code: the session cookie of a full staff sign-in. */
async function signInWithCode(ctx: AuthApp, email: string, password: string, key: Uint8Array) {
  const first = await ctx.request('/api/auth/sign-in/email', { json: { email, password } });
  expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
  const second = await ctx.request('/api/auth/two-factor/verify-totp', {
    json: { code: totp(key) },
    cookie: cookiesFrom(first),
  });
  return { status: second.status, body: (await second.json()) as { code?: string }, cookie: cookiesFrom(second) };
}

describe('locked out of the admin area', () => {
  it('user:reset-mfa removes the app, signs out everywhere, and the next sign-in sets it up again', async () => {
    const ctx = authApp();
    const { userId, email, cookie } = await signedInUser(ctx, { totp: true });
    expect((await staffPost(ctx, cookie)).status).toBe(400);

    expect(await ctx.auth.resetMfa('STAFF@example.org', CLI)).toBe(userId);
    expect(await ctx.auth.resetMfa('nobody@example.org', CLI)).toBeNull();
    expect((await staffPost(ctx, cookie)).status).toBe(401); // signed out
    expect(await ctx.auth.totpKey(email)).toBeNull();

    const again = cookiesFrom(await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } }));
    const me = (await (await ctx.request('/api/me', { cookie: again })).json()) as { user: Record<string, unknown> };
    expect(me.user).toMatchObject({ mfaEnrolled: false, twoFactorEnabled: false });
    const refused = await staffPost(ctx, again);
    expect((await errorCode(refused)).error?.code).toBe('MFA_REQUIRED');
    const { cookie: enrolled } = await enableTotp(ctx, again);
    expect((await staffPost(ctx, enrolled)).status).toBe(400);

    const { entries } = await ctx.stores.audit.list({ entity: 'user', entityId: userId });
    expect(entries.map((e) => e.action)).toContain('user.reset-mfa');
  });

  it('a changed secret: start-up names the account and codes get 409 MFA_UNREADABLE, not a 500', async () => {
    const ctx = authApp();
    const { email, totpSecret } = await signedInUser(ctx, { totp: true });
    const key = totpSecret ?? new Uint8Array();
    expect(await ctx.auth.unreadableMfa()).toEqual([]);

    const changed = authApp({ BETTER_AUTH_SECRET: NEW_SECRET }, {}, ctx.database);
    expect(await changed.auth.unreadableMfa()).toEqual([email]);
    const warn = vi.fn();
    await warnUnreadableMfa(changed.auth, { warn } as unknown as Logger);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('user:reset-mfa'), { email });

    const code = await signInWithCode(changed, email, PASSWORD, key);
    expect(code.status).toBe(409);
    expect(code.body.code).toBe('MFA_UNREADABLE');
  });

  it('BETTER_AUTH_SECRETS adds a new secret and keeps set-ups made with the old one working', async () => {
    const ctx = authApp();
    const { email, totpSecret } = await signedInUser(ctx, { totp: true });
    const rotated = authApp(
      { BETTER_AUTH_SECRET: OLD_SECRET, BETTER_AUTH_SECRETS: `2:${NEW_SECRET}` },
      {},
      ctx.database,
    );
    expect(await rotated.auth.unreadableMfa()).toEqual([]);
    const code = await signInWithCode(rotated, email, PASSWORD, totpSecret ?? new Uint8Array());
    expect(code.status).toBe(200);
    expect((await staffPost(rotated, code.cookie)).status).toBe(400);

    // A set-up made after the change is readable with the versioned secret alone.
    await signedInUser(rotated, { email: 'later@example.org', totp: true });
    const newOnly = authApp(
      { BETTER_AUTH_SECRET: NEW_SECRET, BETTER_AUTH_SECRETS: `2:${NEW_SECRET}` },
      {},
      ctx.database,
    );
    expect(await newOnly.auth.unreadableMfa()).toEqual([email]);
  });

  it('refuses a malformed BETTER_AUTH_SECRETS', () => {
    expect(() => authApp({ BETTER_AUTH_SECRETS: 'short' })).toThrow();
    expect(() => authApp({ BETTER_AUTH_SECRETS: `1:${NEW_SECRET},1:${OLD_SECRET}` })).toThrow();
  });
});

describe('user:dev-admin', () => {
  const LOCAL = { nodeEnv: 'development', appUrl: APP_URL };

  it('makes a working local admin with the app on, and resets it when run again', { timeout: 30_000 }, async () => {
    const ctx = authApp();
    const admin = await makeDevAdmin(ctx.auth, LOCAL, CLI);
    expect(admin).toMatchObject({ email: DEV_ADMIN_EMAIL, created: true });
    expect(admin.password.length).toBeGreaterThanOrEqual(15);
    expect(admin.totpURI.startsWith('otpauth://totp/')).toBe(true);
    expect(await ctx.auth.totpKey(DEV_ADMIN_EMAIL)).toEqual(admin.key);
    expect(base32Decode(base32Encode(admin.key))).toEqual(admin.key);

    const signedIn = await signInWithCode(ctx, admin.email, admin.password, admin.key);
    expect(signedIn.status).toBe(200);
    expect((await staffPost(ctx, signedIn.cookie)).status).toBe(400); // in the admin area

    const again = await makeDevAdmin(ctx.auth, LOCAL, CLI);
    expect(again.created).toBe(false);
    expect(again.password).not.toBe(admin.password);
    expect((await staffPost(ctx, signedIn.cookie)).status).toBe(401); // signed out
    const old = await ctx.request('/api/auth/sign-in/email', {
      json: { email: admin.email, password: admin.password },
    });
    expect(old.status).toBe(401);
    expect((await signInWithCode(ctx, again.email, again.password, again.key)).status).toBe(200);
  });

  it('is refused on a production site', async () => {
    const ctx = authApp();
    for (const site of [
      { nodeEnv: 'production', appUrl: APP_URL },
      { nodeEnv: 'development', appUrl: 'https://hunts.example.org' },
    ]) {
      expect(() => {
        assertLocalSite(site);
      }).toThrow(/production/);
      await expect(makeDevAdmin(ctx.auth, site, CLI)).rejects.toThrow(/production/);
    }
    expect(await ctx.auth.totpKey(DEV_ADMIN_EMAIL)).toBeNull();
  });
});

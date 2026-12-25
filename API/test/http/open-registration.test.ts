/** What open sign-up opens, and what keeps it shut: who has an account stays unknown, and names carry no links. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '../../src/domain/mail.js';
import { UNVERIFIED_KEEP_DAYS } from '../../src/infra/auth/unverified.js';
import type { memoryMailer } from '../../src/infra/mail/index.js';
import { ageAccount, APP_URL, authApp, type AuthApp, cookiesFrom, PASSWORD, signedInUser } from '../helpers/auth.js';

const signUp = (ctx: AuthApp, email: string, name = 'Hunter') =>
  ctx.request('/api/auth/sign-up/email', { json: { email, password: PASSWORD, name } });

const linkIn = (mail: MailMessage | undefined): string =>
  (/https?:\/\/\S+verify-email\S+/.exec(mail?.text ?? '')?.[0] ?? '').replace(APP_URL, '');

/** A mail server that takes its message and never answers. */
function silentMailer(): ReturnType<typeof memoryMailer> {
  const sent: MailMessage[] = [];
  return {
    sent,
    send: (message) => {
      sent.push(message);
      return new Promise(() => undefined);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('who has an account', () => {
  it.each(['open', 'approval'])('is not told by signing up with their address (%s)', async (mode) => {
    const ctx = authApp({ SIGNUP_MODE: mode });
    const answers = [await signUp(ctx, 'hunter@example.org', ' Hal '), await signUp(ctx, 'Hunter@example.org', ' Hal ')];
    expect(ctx.mailer.sent).toHaveLength(1);

    const [fresh, again] = await Promise.all(
      answers.map(async (res) => {
        const text = await res.text();
        const body = JSON.parse(text) as { user: { id: string; createdAt: string; updatedAt: string } };
        const { id, createdAt, updatedAt } = body.user;
        return {
          status: res.status,
          headers: [...res.headers.keys()],
          idLength: id.length,
          times: [createdAt.length, updatedAt.length],
          // The fields' order tells the two apart as well as their values.
          text: text.replace(id, 'ID').replaceAll(createdAt, 'AT').replaceAll(updatedAt, 'AT'),
        };
      }),
    );
    expect(fresh?.status).toBe(200);
    expect(again).toEqual(fresh);
  });

  it('is not told by how long an answer takes: none waits for the mail server', async () => {
    const mailer = silentMailer();
    const ctx = authApp({}, { mailer });
    // Each of these would hang until the test times out.
    expect((await signUp(ctx, 'hunter@example.org')).status).toBe(200);
    expect((await signUp(ctx, 'hunter@example.org')).status).toBe(200);
    const again = await ctx.request('/api/auth/send-verification-email', { json: { email: 'hunter@example.org' } });
    expect(again.status).toBe(200);

    const reset = (email: string) => ctx.request('/api/auth/request-password-reset', { json: { email } });
    const known = await reset('hunter@example.org');
    const unknown = await reset('nobody@example.org');
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(known.status);
    expect([...unknown.headers.keys()]).toEqual([...known.headers.keys()]);
    expect(await unknown.text()).toBe(await known.text());
    expect(mailer.sent).toHaveLength(3);
  });

  it('a shutdown waits for the emails on their way', async () => {
    let deliver: (() => void) | undefined;
    const mailer = { ...silentMailer(), send: () => new Promise<void>((resolve) => (deliver = resolve)) };
    const ctx = authApp({}, { mailer });
    await signUp(ctx, 'hunter@example.org');
    const sent = vi.fn();
    const waiting = ctx.auth.emailsSent().then(sent);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).not.toHaveBeenCalled();
    deliver?.();
    await waiting;
    expect(sent).toHaveBeenCalledOnce();
  });
});

describe('names', () => {
  it('with a web address or a line break are refused, at sign-up and on the account page', async () => {
    const ctx = authApp();
    const spam = 'Free rifle at https://evil.example/win click now';
    const refused = await signUp(ctx, 'spam@example.org', spam);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: 'INVALID_NAME',
      message: 'Leave web addresses out of your name',
    });
    expect((await signUp(ctx, 'spam@example.org', 'Ann\r\nBcc: all')).status).toBe(400);
    expect((await signUp(ctx, 'spam@example.org', 'x'.repeat(61))).status).toBe(400);
    expect(ctx.mailer.sent).toEqual([]);

    const { cookie } = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    const rename = (name: string) => ctx.request('/api/auth/update-user', { json: { name }, cookie });
    expect((await rename(spam)).status).toBe(400);
    expect((await rename('Ann Lee')).status).toBe(200);
  });
});

describe('signing up with Google', () => {
  /** Google's side of a sign-in: trades any code for a profile. */
  async function signInWithGoogle(ctx: AuthApp, profile: Record<string, unknown>): Promise<Response> {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const idToken = `${part({ alg: 'none' })}.${part(profile)}.x`;
    vi.stubGlobal('fetch', () =>
      Promise.resolve(Response.json({ access_token: 'a', id_token: idToken, token_type: 'Bearer', expires_in: 3600 })),
    );
    const start = await ctx.request('/api/auth/sign-in/social', {
      json: { provider: 'google', callbackURL: '/account', errorCallbackURL: '/login' },
    });
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get('state') ?? '';
    return ctx.request(`/api/auth/callback/google?code=c&state=${state}`, { cookie: cookiesFrom(start) });
  }
  const GOOGLE = { GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' };

  it('makes a plain user, lands on the account page, and makes the name fit', async () => {
    const ctx = authApp(GOOGLE);
    const done = await signInWithGoogle(ctx, {
      sub: '1',
      email: 'gail@example.org',
      email_verified: true,
      name: 'Gail www.evil.example Hunter',
    });
    expect(done.status).toBe(302);
    expect(done.headers.get('location')).toBe('/account');
    const session = await ctx.request('/api/auth/get-session', { cookie: cookiesFrom(done) });
    expect(await session.json()).toMatchObject({ user: { role: 'user', name: 'Gail Hunter', emailVerified: true } });
  });

  it('is refused while accounts are by invitation', async () => {
    const ctx = authApp({ ...GOOGLE, SIGNUP_MODE: 'invite' });
    const done = await signInWithGoogle(ctx, { sub: '1', email: 'gail@example.org', email_verified: true, name: 'G' });
    expect(done.headers.get('location')).toMatch(/^\/login\?error=/);
  });

  it('keeps an account whose email Google leaves unconfirmed: that person does sign in', async () => {
    const ctx = authApp(GOOGLE);
    await signInWithGoogle(ctx, { sub: '1', email: 'gail@example.org', email_verified: false, name: 'Gail' });
    const later = new Date(Date.now() + 30 * 24 * 60 * 60_000);
    expect(await ctx.auth.deleteUnverified(later)).toBe(0);
    expect(await ctx.stores.friends.accountByEmail('gail@example.org')).not.toBeNull();
  });
});

describe('sign-ups that never confirm their email', () => {
  it(`are deleted after ${String(UNVERIFIED_KEEP_DAYS)} days, and the audit log says why`, async () => {
    const ctx = authApp();
    await signUp(ctx, 'never@example.org');
    await signUp(ctx, 'confirmed@example.org');
    await signedInUser(ctx, { email: 'invited@example.org', role: 'user' });
    expect((await ctx.request(linkIn(ctx.mailer.sent[1]))).status).toBeLessThan(400);
    const never = await ctx.stores.friends.accountByEmail('never@example.org');

    const day = 24 * 60 * 60_000;
    expect(await ctx.auth.deleteUnverified(new Date(Date.now() + (UNVERIFIED_KEEP_DAYS - 1) * day))).toBe(0);
    const later = new Date(Date.now() + (UNVERIFIED_KEEP_DAYS + 1) * day);
    expect(await ctx.auth.deleteUnverified(later)).toBe(1);
    expect(await ctx.auth.deleteUnverified(later)).toBe(0);

    expect(await ctx.stores.friends.accountByEmail('never@example.org')).toBeNull();
    expect(await ctx.stores.friends.accountByEmail('confirmed@example.org')).not.toBeNull();
    expect(await ctx.stores.friends.accountByEmail('invited@example.org')).not.toBeNull();
    const { entries } = await ctx.stores.audit.list({ entity: 'user', entityId: never?.id ?? '' });
    expect(entries.find((e) => e.action === 'user.delete')).toMatchObject({
      actorUserId: null,
      after: { email: 'deleted user', reason: 'unverified' },
    });
    expect(JSON.stringify(entries)).not.toContain('never@');
    // The address is free again.
    expect((await signUp(ctx, 'never@example.org')).status).toBe(200);
    expect(ctx.mailer.sent.at(-1)?.to).toBe('never@example.org');
  });
});

describe('inviting people by email', () => {
  it('needs an account a day old', async () => {
    const ctx = authApp();
    const { userId, cookie } = await signedInUser(ctx, { email: 'new@example.org', role: 'user' });
    const old = await signedInUser(ctx, { email: 'old@example.org', role: 'user' });
    const mails = ctx.mailer.sent.length;
    const invite = (email: string, name?: string) =>
      ctx.request('/api/me/friends/invite', { json: { email, ...(name && { name }) }, cookie });

    // The same answer for a stranger and for someone with an account.
    const refused = [await invite('stranger@example.org'), await invite('old@example.org')];
    expect(refused.map((r) => r.status)).toEqual([429, 429]);
    expect(await refused[0]?.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(Number(refused[0]?.headers.get('Retry-After'))).toBeGreaterThan(23 * 60 * 60);
    expect(ctx.mailer.sent).toHaveLength(mails);

    // Asking someone who has an account works from the first minute.
    const ask = await ctx.request('/api/me/friends/requests', { json: { user_id: old.userId }, cookie });
    expect(await ask.json()).toEqual({ outcome: 'sent' });

    await ageAccount(ctx, userId);
    expect((await invite('stranger@example.org', 'Win at evil.com')).status).toBe(400);
    expect((await invite('stranger@example.org')).status).toBe(200);
    expect(ctx.mailer.sent.at(-1)?.to).toBe('stranger@example.org');
  });
});

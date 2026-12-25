import { describe, expect, it } from 'vitest';
import type { ManagedSession, ManagedUser } from '../../src/domain/auth.js';
import type { TripResponse } from '../../src/http/rpc.js';
import { APP_URL, authApp, cookiesFrom, PASSWORD, signedInUser, type AuthApp } from '../helpers/auth.js';

type Json = Record<string, unknown>;

/** An app with an MFA-enrolled admin signed in; `as` makes requests with their session. */
async function withAdmin(env: Record<string, string> = {}) {
  const ctx = authApp(env);
  const admin = await signedInUser(ctx, { email: 'boss@example.org', totp: true });
  const as = (path: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(path, { ...init, cookie: admin.cookie });
  return { ctx, admin, as };
}

const listUsers = async (as: (p: string) => Promise<Response>): Promise<ManagedUser[]> =>
  ((await (await as('/api/admin/users')).json()) as { users: ManagedUser[] }).users;

const inviteLink = (ctx: AuthApp, email: string): string => {
  const mail = ctx.mailer.sent.filter((m) => m.to === email).at(-1);
  return /https?:\/\/\S+accept-invite\?token=\S+/.exec(mail?.text ?? '')?.[0] ?? '';
};

const acceptInvite = (ctx: AuthApp, link: string) =>
  ctx.request('/api/auth/reset-password', {
    json: { token: new URL(link).searchParams.get('token') ?? '', newPassword: PASSWORD },
  });

const signIn = async (ctx: AuthApp, email: string): Promise<string> => {
  const res = await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } });
  expect(res.status).toBe(200);
  return cookiesFrom(res);
};

const meOf = async (ctx: AuthApp, cookie: string) =>
  ((await (await ctx.request('/api/me', { cookie })).json()) as { user: Json | null }).user;

describe('/api/admin/users', () => {
  it('lists accounts with their status and sign-in methods, never secrets', async () => {
    const { as } = await withAdmin();
    const res = await as('/api/admin/users');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { users: ManagedUser[]; total: number; limit: number };
    expect(body.total).toBe(1);
    expect(body.users[0]).toMatchObject({
      email: 'boss@example.org',
      role: 'admin',
      status: 'active',
      mfaEnrolled: true,
      signInMethods: ['password'],
    });
    expect(JSON.stringify(body)).not.toMatch(/token|hash|secret/i);
  });

  it('invites by email only, and refuses a duplicate or an unknown role', async () => {
    const { ctx, as } = await withAdmin();
    const res = await as('/api/admin/users/invite', {
      json: { email: ' New.Person@Example.org ', name: 'New Person', role: 'admin' },
    });
    expect(res.status).toBe(201);
    const user = (await res.json()) as ManagedUser;
    expect(user).toMatchObject({ email: 'new.person@example.org', status: 'invited', signInMethods: [] });
    expect(JSON.stringify(user)).not.toContain('accept-invite'); // the link goes by email only
    expect(inviteLink(ctx, 'new.person@example.org')).not.toBe('');

    const again = await as('/api/admin/users/invite', {
      json: { email: 'new.person@example.org', name: 'Again', role: 'admin' },
    });
    expect(again.status).toBe(409);
    const badRole = await as('/api/admin/users/invite', {
      json: { email: 'x@example.org', name: 'X', role: 'superuser' },
    });
    expect(badRole.status).toBe(400);

    const { entries } = await ctx.stores.audit.list({ entity: 'user', entityId: user.id });
    expect(entries.map((e) => e.action)).toContain('user.invite');
  });

  it('re-sends an invitation with a new link; the old link stops working', async () => {
    const { ctx, as } = await withAdmin();
    const user = (await (
      await as('/api/admin/users/invite', { json: { email: 'late@example.org', name: 'Late', role: 'user' } })
    ).json()) as ManagedUser;
    const first = inviteLink(ctx, 'late@example.org');

    expect((await as(`/api/admin/users/${user.id}/resend-invite`, { method: 'POST' })).status).toBe(200);
    const second = inviteLink(ctx, 'late@example.org');
    expect(second).not.toBe(first);
    expect((await acceptInvite(ctx, first)).status).toBe(400);
    expect((await acceptInvite(ctx, second)).status).toBe(200);

    const accepted = await as(`/api/admin/users/${user.id}/resend-invite`, { method: 'POST' });
    expect(accepted.status).toBe(409);
    expect((await listUsers(as)).find((u) => u.id === user.id)?.status).toBe('active');
  });

  it('changes roles, but not your own', async () => {
    const { ctx, admin, as } = await withAdmin();
    const other = await signedInUser(ctx, { email: 'second@example.org' });
    const res = await as(`/api/admin/users/${other.userId}/role`, { method: 'PUT', json: { role: 'user' } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ role: 'user' });

    const self = await as(`/api/admin/users/${admin.userId}/role`, { method: 'PUT', json: { role: 'user' } });
    expect(self.status).toBe(409);

    const { entries } = await ctx.stores.audit.list({ entity: 'user', entityId: other.userId });
    expect(entries.find((e) => e.action === 'user.set-role')?.after).toEqual({ from: 'admin', to: 'user' });
  });

  it('disables an account (signing it out everywhere) and enables it again', async () => {
    const { ctx, as } = await withAdmin();
    const other = await signedInUser(ctx, { email: 'other@example.org', role: 'user' });
    expect(await meOf(ctx, other.cookie)).not.toBeNull();

    const off = await as(`/api/admin/users/${other.userId}/disable`, { json: { reason: 'Left the team' } });
    expect(off.status).toBe(200);
    expect(await off.json()).toMatchObject({ status: 'disabled', disabledReason: 'Left the team' });
    expect(await meOf(ctx, other.cookie)).toBeNull();
    const blocked = await ctx.request('/api/auth/sign-in/email', {
      json: { email: 'other@example.org', password: PASSWORD },
    });
    expect(blocked.status).toBe(403);

    const on = await as(`/api/admin/users/${other.userId}/enable`, { method: 'POST' });
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ status: 'active', disabledReason: null });
    await signIn(ctx, 'other@example.org');

    const twice = await as(`/api/admin/users/${other.userId}/enable`, { method: 'POST' });
    expect(twice.status).toBe(409);
  });

  it('approves a pending registration', async () => {
    const { ctx, as } = await withAdmin({ SIGNUP_MODE: 'approval' });
    await ctx.request('/api/auth/sign-up/email', {
      json: { email: 'pending@example.org', password: PASSWORD, name: 'Pending' },
    });
    const link = /https?:\/\/\S+verify-email\S+/.exec(ctx.mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
    await ctx.request(link.replace(APP_URL, ''));

    const pending = (await listUsers(as)).find((u) => u.email === 'pending@example.org');
    expect(pending).toMatchObject({ status: 'pending', disabledReason: null, role: 'user' });
    if (!pending) throw new Error('pending user missing');

    expect((await as(`/api/admin/users/${pending.id}/enable`, { method: 'POST' })).status).toBe(200);
    await signIn(ctx, 'pending@example.org');
    const { entries } = await ctx.stores.audit.list({ entity: 'user', entityId: pending.id });
    expect(entries.map((e) => e.action)).toContain('user.approve');
  });

  it("lists another user's signed-in devices without tokens, and signs them out", async () => {
    const { ctx, as } = await withAdmin();
    const other = await signedInUser(ctx, { email: 'device@example.org', role: 'user' });
    const res = await as(`/api/admin/users/${other.userId}/sessions`);
    expect(res.status).toBe(200);
    const { sessions } = (await res.json()) as { sessions: (ManagedSession & Json)[] };
    expect(sessions).toHaveLength(1);
    expect(Object.keys(sessions[0] ?? {}).sort()).toEqual(['createdAt', 'expiresAt', 'ipAddress', 'userAgent']);

    expect((await as(`/api/admin/users/${other.userId}/sessions`, { method: 'DELETE' })).status).toBe(200);
    expect(await meOf(ctx, other.cookie)).toBeNull();
  });

  it('deletes other accounts, never your own', async () => {
    const { ctx, admin, as } = await withAdmin();
    const other = await signedInUser(ctx, { email: 'gone@example.org', role: 'user' });
    expect((await as(`/api/admin/users/${other.userId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await listUsers(as)).map((u) => u.email)).toEqual(['boss@example.org']);
    expect((await as(`/api/admin/users/${other.userId}`, { method: 'DELETE' })).status).toBe(404);
    expect((await as(`/api/admin/users/${admin.userId}`, { method: 'DELETE' })).status).toBe(409);
    expect((await as(`/api/admin/users/${admin.userId}/disable`, { json: {} })).status).toBe(409);
  });

  it('keeps no address of someone it deleted, and passes their trips on', async () => {
    const { ctx, as } = await withAdmin();
    const kid = await signedInUser(ctx, { email: 'kid@example.org', role: 'user' });
    const pal = await signedInUser(ctx, { email: 'pal@example.org', role: 'user' });
    const ask = (who: typeof kid, path: string, init: { method?: string; json?: unknown } = {}) =>
      ctx.request(path, { ...init, cookie: who.cookie });
    await ask(kid, '/api/me/friends/requests', { json: { user_id: pal.userId } });
    await ask(pal, `/api/me/friends/requests/${kid.userId}/accept`, { method: 'POST' });
    const made = await ask(kid, '/api/trips', {
      json: { name: 'Opening week', from: '2027-09-11', to: '2027-09-12', invite: [pal.userId] },
    });
    const trip = `/api/trips/${String(((await made.json()) as TripResponse).trip?.id)}`;
    expect((await ask(pal, `${trip}/me`, { method: 'PUT', json: { status: 'going' } })).status).toBe(200);

    expect((await as(`/api/admin/users/${kid.userId}`, { method: 'DELETE' })).status).toBe(200);
    const { entries } = await ctx.stores.audit.list({ limit: 500 });
    expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(['user.delete', 'user.remove']));
    expect(JSON.stringify(entries)).not.toContain('kid@example.org');
    expect(JSON.stringify(entries)).toContain('pal@example.org');
    expect(((await (await ask(pal, trip)).json()) as TripResponse).trip?.me.role).toBe('maker');
  });

  it('rejects malformed user ids before doing anything', async () => {
    const { as } = await withAdmin();
    expect((await as('/api/admin/users/not%20an%20id/sessions')).status).toBe(400);
  });
});

/**
 * Every way a sign-in ends says so (`AuthService.onSessionEnded`), which is what closes its live pages: a new endpoint of the
 * auth library needs no entry in a list of ours.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EndedSession } from '../../src/domain/auth.js';
import { authApp, cookiesFrom, PASSWORD, signedInUser, type AuthApp } from '../helpers/auth.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('a sign-in that ends', () => {
  let ctx: AuthApp;
  let admin: Person;
  let sam: Person;
  /** Sam's sign-ins: the page's, and one on another device. */
  let here = '';
  let there = '';
  let thereToken = '';
  let n = 0;
  const ended: EndedSession[] = [];

  const session = async (cookie: string) => {
    const found = await ctx.auth.api.getSession({ headers: new Headers({ cookie }) });
    return { id: found?.session.id ?? '', token: found?.session.token ?? '' };
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    ctx = authApp();
    ctx.auth.onSessionEnded((s) => ended.push(s));
    admin = await signedInUser(ctx, { role: 'admin', totp: true });
  });
  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });
  beforeEach(async () => {
    // The library lets one address choose a password five times in 15 minutes.
    vi.setSystemTime(Date.now() + 16 * 60_000);
    const email = `sam${String(++n)}@example.org`;
    sam = await signedInUser(ctx, { email, role: 'user' });
    const again = await ctx.request('/api/auth/sign-in/email', { json: { email, password: PASSWORD } });
    expect(again.status, await again.clone().text()).toBe(200);
    here = (await session(sam.cookie)).id;
    ({ id: there, token: thereToken } = await session(cookiesFrom(again)));
    expect(new Set([here, there, '']).size).toBe(3);
    ended.length = 0;
  });

  const post = (path: string, json: object = {}) => ctx.request(`/api/auth${path}`, { json, cookie: sam.cookie });
  const byAdmin = () => ({
    headers: new Headers({ cookie: admin.cookie }),
    actor: { userId: admin.userId, label: 'test', requestId: null },
  });

  const only = (which: 'here' | 'there') => () => [which === 'here' ? here : there];
  const both = () => [here, there].sort();

  it.each<[string, () => Promise<unknown>, () => string[]]>([
    ['signing out ends that one only', () => post('/sign-out'), only('here')],
    ['ending one on another device', () => post('/revoke-session', { token: thereToken }), only('there')],
    ['ending the others', () => post('/revoke-other-sessions'), only('there')],
    ['ending all', () => post('/revoke-sessions'), both],
    [
      'a new password',
      () =>
        post('/change-password', {
          currentPassword: PASSWORD,
          newPassword: `${PASSWORD} 2`,
          revokeOtherSessions: true,
        }),
      both,
    ],
    ['a password set from the command line', () => ctx.auth.setPassword(sam.userId, `${PASSWORD} 3`), both],
    ['an authenticator app reset', () => ctx.auth.resetMfa(sam.email, { actor: byAdmin().actor }), both],
    ['an account that staff disable', () => ctx.auth.users.disable(sam.userId, 'spam', byAdmin()), both],
    ['staff ending them', () => ctx.auth.users.revokeSessions(sam.userId, byAdmin()), both],
    ['an account that staff delete', () => ctx.auth.users.remove(sam.userId, byAdmin()), both],
  ])('%s', async (_what, act, expected) => {
    const res = await act();
    if (res instanceof Response) expect(res.status, await res.clone().text()).toBe(200);
    expect([...new Set(ended.map((s) => s.id))].sort()).toEqual(expected());
    expect(ended.every((s) => s.userId === sam.userId)).toBe(true);
  });
});

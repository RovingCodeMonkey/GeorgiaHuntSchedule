import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { georgiaToday } from '../../src/lib/georgia-today.js';
import type { HuntInvitesResponse, MeResponse, MyMarksResponse } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

describe('/api/me/invites with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no invite routes (404)', async () => {
    expect((await app.request('/api/me/invites')).status).toBe(404);
    expect((await app.request('/api/me/invites', { method: 'POST' })).status).toBe(404);
  });
});

describe('georgiaToday', () => {
  it('is the calendar day in Georgia, not in UTC', () => {
    expect(georgiaToday(new Date('2026-10-17T02:00:00Z'))).toBe('2026-10-16');
    expect(georgiaToday(new Date('2026-10-17T12:00:00Z'))).toBe('2026-10-17');
  });
});

describe('/api/me/invites', () => {
  type Person = Awaited<ReturnType<typeof signedInUser>>;
  let ctx: AuthApp;
  let ann: Person;
  let bob: Person;
  let cal: Person;
  let deer: number;

  // Invites on ended hunts aren't listed: the fixture's hunts run in the fall of 2026.
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-01T12:00:00Z') });
    ctx = authApp();
    const labels = await seedHunts(ctx.stores);
    deer = labels.get('nearDeerArchery') ?? 0; // Sep 12 – Oct 16, 2026
    ann = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    bob = await signedInUser(ctx, { email: 'bob@example.org', role: 'user' });
    cal = await signedInUser(ctx, { email: 'cal@example.org', role: 'user' });
    await ctx.request('/api/me/friends/requests', { json: { user_id: bob.userId }, cookie: ann.cookie });
    await ctx.request(`/api/me/friends/requests/${ann.userId}/accept`, { method: 'POST', cookie: bob.cookie });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  const as = (who: Person, path: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(path, { ...init, cookie: who.cookie });
  const invites = async (who: Person) => (await (await as(who, '/api/me/invites')).json()) as HuntInvitesResponse;
  const mark = (who: Person, json: unknown) => as(who, `/api/me/marks/${String(deer)}`, { method: 'PUT', json });
  const inviteMails = () => ctx.mailer.sent.filter((m) => m.subject.includes('invited you to a hunt'));

  it('needs a session (401)', async () => {
    expect((await ctx.request('/api/me/invites')).status).toBe(401);
    expect((await ctx.request('/api/me/invites', { json: { hunt_id: deer, user_ids: ['x'] } })).status).toBe(401);
  });

  it('invites a friend for part of a hunt; accepting marks them Going for those days', async () => {
    const body = {
      hunt_id: deer,
      user_ids: [bob.userId],
      days: [{ from: '2026-10-03', to: '2026-10-06' }],
      note: ' Stand 4 ',
    };
    // Not Going yet.
    expect((await as(ann, '/api/me/invites', { json: body })).status).toBe(409);
    await mark(ann, { status: 'going', days: [{ from: '2026-10-01', to: '2026-10-10' }] });
    // Only friends; days inside Ann's own; a valid body.
    expect((await as(ann, '/api/me/invites', { json: { ...body, user_ids: [cal.userId] } })).status).toBe(400);
    const days = (from: string, to: string) => ({ ...body, days: [{ from, to }] });
    expect((await as(ann, '/api/me/invites', { json: days('2026-09-20', '2026-10-06') })).status).toBe(400);
    expect((await as(ann, '/api/me/invites', { json: days('2026-10-06', '2026-10-03') })).status).toBe(400);
    expect((await as(ann, '/api/me/invites', { json: { ...body, days: [{ from: '2026-10-03' }] } })).status).toBe(400);
    expect((await as(ann, '/api/me/invites', { json: { ...body, days: [] } })).status).toBe(400);
    expect((await as(ann, '/api/me/invites', { json: { ...body, user_ids: [] } })).status).toBe(400);
    expect((await as(ann, '/api/me/invites', { json: { ...body, note: 'x'.repeat(201) } })).status).toBe(400);

    const sent = await as(ann, '/api/me/invites', { json: body });
    expect(sent.status).toBe(200);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    const { outgoing } = (await sent.json()) as HuntInvitesResponse;
    expect(outgoing).toMatchObject([
      { to_user: { id: bob.userId, name: 'bob' }, days: [{ from: '2026-10-03', to: '2026-10-06' }], note: 'Stand 4' },
    ]);
    expect(JSON.stringify(outgoing)).not.toContain('example.org');

    // Bob is told once, by email and on his avatar.
    expect(inviteMails().map((m) => [m.to, m.text.includes('from Oct 3, 2026 to Oct 6, 2026')])).toEqual([
      ['bob@example.org', true],
    ]);
    await as(ann, '/api/me/invites', { json: body });
    expect(inviteMails()).toHaveLength(1);
    const me = (await (await as(bob, '/api/me')).json()) as MeResponse;
    expect(me.user?.notices).toEqual({ friend_requests: 0, hunt_invites: 1, trip_invites: 0 });

    const [incoming] = (await invites(bob)).incoming;
    expect(incoming).toMatchObject({ from_user: { id: ann.userId }, status: 'pending' });
    const id = String(incoming?.id);
    expect((await as(ann, `/api/me/invites/${id}/accept`, { method: 'POST' })).status).toBe(404);
    const accepted = await as(bob, `/api/me/invites/${id}/accept`, { method: 'POST' });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as HuntInvitesResponse).incoming).toEqual([]);
    const { marks } = (await (await as(bob, '/api/me/marks')).json()) as MyMarksResponse;
    expect(marks.map((m) => [m.hunt_id, m.status, m.days])).toEqual([
      [deer, 'going', [{ from: '2026-10-03', to: '2026-10-06' }]],
    ]);
    expect((await invites(ann)).outgoing.map((i) => i.status)).toEqual(['accepted']);
    expect((await as(bob, '/api/me/invites/abc/accept', { method: 'POST' })).status).toBe(400);
  });

  it('declines and cancels', async () => {
    await mark(ann, { status: 'going', days: null });
    await as(ann, '/api/me/invites', { json: { hunt_id: deer, user_ids: [bob.userId] } });
    const pending = (await invites(bob)).incoming[0];
    expect(pending).toMatchObject({ days: null });
    const id = String(pending?.id);
    expect((await as(bob, `/api/me/invites/${id}/decline`, { method: 'POST' })).status).toBe(200);
    expect((await invites(ann)).outgoing.map((i) => i.status)).toContain('declined');
    expect((await as(ann, `/api/me/invites/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await invites(ann)).outgoing.some((i) => String(i.id) === id)).toBe(false);
  });
});

describe('/api/me/invites and disabled senders', () => {
  afterAll(() => {
    vi.useRealTimers();
  });

  it('hides a disabled sender’s invites and refuses to accept them', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-01T12:00:00Z') });
    const ctx = authApp();
    const deer = (await seedHunts(ctx.stores)).get('nearDeerArchery') ?? 0;
    const admin = await signedInUser(ctx, { email: 'boss@example.org', totp: true });
    const ann = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    const bob = await signedInUser(ctx, { email: 'bob@example.org', role: 'user' });
    const get = async <T>(who: { cookie: string }, path: string): Promise<T> =>
      (await (await ctx.request(path, { cookie: who.cookie })).json()) as T;
    await ctx.request('/api/me/friends/requests', { json: { user_id: bob.userId }, cookie: ann.cookie });
    await ctx.request(`/api/me/friends/requests/${ann.userId}/accept`, { method: 'POST', cookie: bob.cookie });
    await ctx.request(`/api/me/marks/${String(deer)}`, {
      method: 'PUT',
      json: { status: 'going' },
      cookie: ann.cookie,
    });
    await ctx.request('/api/me/invites', { json: { hunt_id: deer, user_ids: [bob.userId] }, cookie: ann.cookie });
    const id = String((await get<HuntInvitesResponse>(bob, '/api/me/invites')).incoming[0]?.id);

    const off = await ctx.request(`/api/admin/users/${ann.userId}/disable`, { json: {}, cookie: admin.cookie });
    expect(off.status).toBe(200);
    expect((await get<HuntInvitesResponse>(bob, '/api/me/invites')).incoming).toEqual([]);
    expect((await get<MeResponse>(bob, '/api/me')).user?.notices.hunt_invites).toBe(0);
    const answer = (verb: string) =>
      ctx.request(`/api/me/invites/${id}/${verb}`, { method: 'POST', cookie: bob.cookie });
    expect((await answer('accept')).status).toBe(404);
    expect((await answer('decline')).status).toBe(404);
    expect((await get<MyMarksResponse>(bob, '/api/me/marks')).marks).toEqual([]);
  });
});

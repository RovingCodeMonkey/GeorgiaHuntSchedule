import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type {
  FriendInviteResponse,
  FriendMarksResponse,
  FriendRequestResponse,
  FriendSearchResponse,
  FriendsResponse,
  MeResponse,
  MyProfileResponse,
} from '../../src/http/rpc.js';
import { MAX_DAY_RANGES } from '../../src/domain/mark-days.js';
import { createLogger } from '../../src/lib/logger.js';
import { ageAccount, authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

interface Person {
  readonly ctx: AuthApp;
  readonly userId: string;
  readonly cookie: string;
}

describe('/api/me friends with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no friend or profile routes (404)', async () => {
    expect((await app.request('/api/me/friends')).status).toBe(404);
    expect((await app.request('/api/me/friends/search', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/api/me/profile')).status).toBe(404);
  });
});

describe('/api/me friends', () => {
  const people = new Map<string, Person>();
  const who = (name: string): Person => {
    const person = people.get(name);
    if (!person) throw new Error(`no ${name}`);
    return person;
  };

  // Better Auth allows 5 sign-ins a minute from one address, so people live in two apps.
  beforeAll(async () => {
    for (const names of [
      ['ann', 'bob', 'cal', 'dee'],
      ['eve', 'fay', 'gus'],
    ]) {
      const ctx = authApp();
      for (const name of names) {
        const person = await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' });
        // Inviting people to the site takes an account a day old.
        await ageAccount(ctx, person.userId);
        people.set(name, { ...person, ctx });
      }
    }
  });

  const as = (name: string, path: string, init: { method?: string; json?: unknown } = {}) =>
    who(name).ctx.request(path, { ...init, cookie: who(name).cookie });
  const search = async (name: string, query: string): Promise<FriendSearchResponse> =>
    (await (await as(name, '/api/me/friends/search', { json: { query } })).json()) as FriendSearchResponse;
  const ask = async (from: string, to: string): Promise<FriendRequestResponse> =>
    (await (
      await as(from, '/api/me/friends/requests', { json: { user_id: who(to).userId } })
    ).json()) as FriendRequestResponse;
  const lists = async (name: string): Promise<FriendsResponse> =>
    (await (await as(name, '/api/me/friends')).json()) as FriendsResponse;
  const ids = (links: FriendsResponse['friends']): string[] => links.map((l) => l.user.id);
  const notices = async (name: string) => ((await (await as(name, '/api/me')).json()) as MeResponse).user?.notices;
  const setProfile = (name: string, profile: Partial<Record<string, unknown>>) =>
    as(name, '/api/me/profile', {
      method: 'PUT',
      json: { phone: null, findable_by_name: false, share_marks: true, email_notices: true, ...profile },
    });
  const requestMails = (to: string) =>
    who(to).ctx.mailer.sent.filter((m) => m.to === `${to}@example.org` && m.subject.includes('wants to be friends'));

  it('needs a session (401)', async () => {
    const { ctx } = who('ann');
    expect((await ctx.request('/api/me/friends')).status).toBe(401);
    expect((await ctx.request('/api/me/friends/search', { json: { query: 'bob@example.org' } })).status).toBe(401);
    expect((await ctx.request('/api/me/profile')).status).toBe(401);
  });

  it('keeps the friend settings on the account, normalising the phone', async () => {
    const before = (await (await as('ann', '/api/me/profile')).json()) as MyProfileResponse;
    expect(before).toEqual({
      phone: null,
      findable_by_name: false,
      share_marks: true,
      email_notices: true,
      allow_nearby_asks: false,
      receive_nearby_asks: false,
    });

    const saved = await setProfile('ann', { phone: '(404) 555-1234', findable_by_name: true });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    expect(await saved.json()).toEqual({
      phone: '+14045551234',
      findable_by_name: true,
      share_marks: true,
      email_notices: true,
      allow_nearby_asks: false,
      receive_nearby_asks: false,
    });
    expect((await setProfile('ann', { phone: '555-1234' })).status).toBe(400);
  });

  it('leaves every friend setting that a change doesn’t name as it is', async () => {
    const put = async (json: object): Promise<unknown> =>
      (await as('ann', '/api/me/profile', { method: 'PUT', json })).json();
    const before = (await (await as('ann', '/api/me/profile')).json()) as MyProfileResponse;
    expect(before).toMatchObject({ phone: '+14045551234', findable_by_name: true });
    const on = { ...before, allow_nearby_asks: true };
    expect(await put({ allow_nearby_asks: true })).toEqual(on);
    expect(await put({ share_marks: false })).toEqual({ ...on, share_marks: false });
    expect(await put({})).toEqual({ ...on, share_marks: false });
    // Two at the same moment, each about its own.
    await Promise.all([put({ allow_nearby_asks: false }), put({ share_marks: true })]);
    expect(await (await as('ann', '/api/me/profile')).json()).toEqual(before);
  });

  it('finds people by exact email or phone, and by name only when they opted in, never showing contact details', async () => {
    const byEmail = await search('bob', 'ANN@example.org');
    expect(byEmail.query_kind).toBe('email');
    expect(byEmail.results).toEqual([{ id: who('ann').userId, name: 'ann', image: null, relation: 'none' }]);
    expect(JSON.stringify(byEmail)).not.toContain('example.org');

    const byPhone = await search('bob', '404-555-1234');
    expect(byPhone.results.map((r) => r.id)).toEqual([who('ann').userId]);
    expect(JSON.stringify(byPhone)).not.toContain('555');

    expect((await search('ann', 'bob')).results).toEqual([]); // bob didn't opt in
    expect((await search('bob', 'ann')).results.map((r) => r.id)).toEqual([who('ann').userId]);
    expect((await search('bob', 'an')).query_kind).toBeNull();
    expect((await search('bob', 'nobody@example.org')).results).toEqual([]);
    expect((await search('ann', 'ann@example.org')).results).toEqual([]); // never oneself
  });

  it('sends a request (emailing once), accepts it, and ends the friendship', async () => {
    expect(await ask('ann', 'bob')).toEqual({ outcome: 'sent' });
    expect(await ask('ann', 'bob')).toEqual({ outcome: 'unchanged' });
    expect(requestMails('bob')).toHaveLength(1);
    expect(requestMails('bob')[0]?.text).toContain('/friends');

    expect(await notices('bob')).toEqual({ friend_requests: 1, hunt_invites: 0, trip_invites: 0 });
    expect(ids((await lists('bob')).incoming)).toEqual([who('ann').userId]);
    expect(ids((await lists('ann')).outgoing)).toEqual([who('bob').userId]);
    expect((await search('ann', 'bob@example.org')).results[0]?.relation).toBe('outgoing');
    expect((await search('bob', 'ann@example.org')).results[0]?.relation).toBe('incoming');

    const accept = () => as('bob', `/api/me/friends/requests/${who('ann').userId}/accept`, { method: 'POST' });
    const accepted = await accept();
    expect(ids(((await accepted.json()) as FriendsResponse).friends)).toEqual([who('ann').userId]);
    expect(ids((await lists('ann')).friends)).toEqual([who('bob').userId]);
    expect((await search('ann', 'bob@example.org')).results[0]?.relation).toBe('friend');
    expect(await notices('bob')).toEqual({ friend_requests: 0, hunt_invites: 0, trip_invites: 0 });
    expect((await accept()).status).toBe(404); // nothing left to accept

    await as('ann', `/api/me/friends/${who('bob').userId}`, { method: 'DELETE' });
    expect((await lists('bob')).friends).toEqual([]);
  });

  it('accepts at once when the other person had already asked', async () => {
    expect(await ask('cal', 'dee')).toEqual({ outcome: 'sent' });
    expect(await ask('dee', 'cal')).toEqual({ outcome: 'accepted' });
    expect(ids((await lists('cal')).friends)).toEqual([who('dee').userId]);
  });

  it('refuses requests to oneself and to unknown people', async () => {
    expect((await as('ann', '/api/me/friends/requests', { json: { user_id: who('ann').userId } })).status).toBe(400);
    expect((await as('ann', '/api/me/friends/requests', { json: { user_id: 'nobody' } })).status).toBe(404);
  });

  it('keeps a declined request looking sent, and drops repeats quietly', async () => {
    await ask('eve', 'fay');
    await as('fay', `/api/me/friends/requests/${who('eve').userId}/decline`, { method: 'POST' });
    expect((await lists('fay')).incoming).toEqual([]);
    expect(ids((await lists('eve')).outgoing)).toEqual([who('fay').userId]);

    const mailsBefore = requestMails('fay').length;
    expect(await ask('eve', 'fay')).toEqual({ outcome: 'sent' });
    expect((await lists('fay')).incoming).toEqual([]);
    expect(requestMails('fay')).toHaveLength(mailsBefore);

    // The one who declined can still ask.
    expect(await ask('fay', 'eve')).toEqual({ outcome: 'sent' });
    expect(ids((await lists('eve')).incoming)).toEqual([who('fay').userId]);
  });

  it('cancels a request and sends no email to someone who turned emails off', async () => {
    await setProfile('gus', { email_notices: false });
    expect(await ask('eve', 'gus')).toEqual({ outcome: 'sent' });
    expect(requestMails('gus')).toEqual([]);
    await as('eve', `/api/me/friends/requests/${who('gus').userId}`, { method: 'DELETE' });
    expect((await lists('gus')).incoming).toEqual([]);
  });

  it('invites someone new to the site as a friend, and turns a known address into a request', async () => {
    const invite = (email: string) => as('eve', '/api/me/friends/invite', { json: { email, name: 'Hal Hunter' } });
    const { mailer } = who('eve').ctx;

    const res = await invite('Hal@Example.org');
    expect(res.status).toBe(200);
    expect((await res.json()) as FriendInviteResponse).toEqual({ status: 'sent' });
    const mail = mailer.sent.filter((m) => m.to === 'hal@example.org').at(-1);
    expect(mail?.subject).toBe('eve invited you to Georgia Hunts');
    expect(mail?.text).toMatch(/accept-invite\?token=/);
    expect((await lists('eve')).outgoing.map((l) => l.user.name)).toContain('Hal Hunter');

    // Again: no new account, and the same address gets at most one fresh link a day.
    expect((await invite('hal@example.org')).status).toBe(200);
    expect(mailer.sent.filter((m) => m.to === 'hal@example.org')).toHaveLength(1);

    // A known address becomes an ordinary request.
    expect((await invite('gus@example.org')).status).toBe(200);
    expect(ids((await lists('gus')).incoming)).toContain(who('eve').userId);

    expect((await invite('eve@example.org')).status).toBe(400);
  });

  it('still succeeds and creates the pending friendship when SMTP delivery fails', async () => {
    const spy = vi.spyOn(who('eve').ctx.mailer, 'send').mockRejectedValue(new Error('SMTP connection refused'));
    try {
      const res = await as('eve', '/api/me/friends/invite', {
        json: { email: 'offline-smtp@example.org', name: 'Offline Test' },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: 'sent' });
      expect((await lists('eve')).outgoing.map((l) => l.user.name)).toContain('Offline Test');
    } finally {
      spy.mockRestore();
    }
  });

  it('limits site invites to 5 a day', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await as('fay', '/api/me/friends/invite', { json: { email: `new${String(i)}@example.org` } });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });
});

describe('/api/me friends and disabled accounts', () => {
  it('hides disabled accounts from search, lists and requests', async () => {
    const ctx = authApp();
    const admin = await signedInUser(ctx, { email: 'boss@example.org', totp: true });
    const ann = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    const bob = await signedInUser(ctx, { email: 'bob@example.org', role: 'user' });
    await ctx.request('/api/me/friends/requests', { json: { user_id: bob.userId }, cookie: ann.cookie });

    const off = await ctx.request(`/api/admin/users/${bob.userId}/disable`, { json: {}, cookie: admin.cookie });
    expect(off.status).toBe(200);

    const found = (await (
      await ctx.request('/api/me/friends/search', { json: { query: 'bob@example.org' }, cookie: ann.cookie })
    ).json()) as FriendSearchResponse;
    expect(found.results).toEqual([]);
    const annLists = (await (await ctx.request('/api/me/friends', { cookie: ann.cookie })).json()) as FriendsResponse;
    expect(annLists.outgoing).toEqual([]);
    const again = await ctx.request('/api/me/friends/requests', { json: { user_id: bob.userId }, cookie: ann.cookie });
    expect(again.status).toBe(404);
  });
});

describe('/api/me friends’ marks and dated marks', () => {
  it('lists the marks of friends who share them, for one hunt year, with their days', async () => {
    const ctx = authApp();
    const labels = await seedHunts(ctx.stores);
    const id = (label: string): number => labels.get(label) ?? 0;
    const people: Awaited<ReturnType<typeof signedInUser>>[] = [];
    for (const name of ['ann', 'bob', 'cal', 'dee']) {
      people.push(await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' }));
    }
    const [ann, bob, cal, dee] = people;
    if (!ann || !bob || !cal || !dee) throw new Error('users missing');
    type Person = typeof ann;
    const befriend = async (a: Person, b: Person) => {
      await ctx.request('/api/me/friends/requests', { json: { user_id: b.userId }, cookie: a.cookie });
      await ctx.request(`/api/me/friends/requests/${a.userId}/accept`, { method: 'POST', cookie: b.cookie });
    };
    await befriend(ann, bob);
    await befriend(ann, cal);
    const mark = (who: Person, label: string, json: Record<string, unknown>) =>
      ctx.request(`/api/me/marks/${String(id(label))}`, { method: 'PUT', json, cookie: who.cookie });

    // Dated marks: ranges with both days, in order, inside the hunt; 1 to MAX_DAY_RANGES of them.
    const range = { from: '2026-10-03', to: '2026-10-06' };
    const dated = await mark(bob, 'nearDeerArchery', { status: 'going', days: [range] });
    expect(await dated.json()).toMatchObject({ status: 'going', days: [range] });
    const tooMany = Array.from({ length: MAX_DAY_RANGES + 1 }, () => range);
    for (const bad of [
      [{ from: '2026-10-03' }],
      [{ from: '2026-10-06', to: '2026-10-03' }],
      [{ from: '2026-08-01', to: '2026-08-03' }],
      [],
      tooMany,
    ]) {
      expect((await mark(bob, 'nearDeerArchery', { status: 'going', days: bad })).status).toBe(400);
    }
    await mark(bob, 'nearDeerArchery2025', { status: 'going' });
    await mark(cal, 'farBearArchery', { status: 'interested' });
    await mark(cal, 'nearDeerFirearms', { status: 'ignored' }); // private: never shared
    await mark(dee, 'nearDeerArchery', { status: 'going' }); // not Ann's friend

    const marksOf = async (who: Person, season: number) =>
      (await (
        await ctx.request(`/api/me/friends/marks?season=${String(season)}`, { cookie: who.cookie })
      ).json()) as FriendMarksResponse;
    const seen = await marksOf(ann, 2026);
    expect(seen.friends.map((f) => f.name).sort()).toEqual(['bob', 'cal']);
    expect(seen.marks.map((m) => [m.hunt_id, m.user_id, m.status, JSON.stringify(m.days)]).sort()).toEqual(
      [
        [id('nearDeerArchery'), bob.userId, 'going', JSON.stringify([range])],
        [id('farBearArchery'), cal.userId, 'interested', 'null'],
      ].sort(),
    );
    // Each mark carries its hunt's place, animal, weapon and dates, as the user's own marks do.
    expect(seen.marks.find((m) => m.hunt_id === id('farBearArchery'))).toMatchObject({
      public_land_id: expect.any(Number) as unknown,
      location_type: 'WMA',
      location_name: 'Far WMA',
      animal: 'Bear',
      icon: 'bear',
      weapon_type: 'Archery',
      start_date: '2026-09-01',
      end_date: '2026-09-30',
    });
    expect((await marksOf(ann, 2025)).marks.map((m) => m.hunt_id)).toEqual([id('nearDeerArchery2025')]);
    expect(JSON.stringify(seen)).not.toContain('example.org');

    // Cal stops sharing; Dee isn't a friend; Ann has no marks for Bob to see.
    await ctx.request('/api/me/profile', {
      method: 'PUT',
      json: { phone: null, findable_by_name: false, share_marks: false, email_notices: true },
      cookie: cal.cookie,
    });
    expect((await marksOf(ann, 2026)).friends.map((f) => f.name)).toEqual(['bob']);
    expect((await marksOf(bob, 2026)).marks).toEqual([]);
    expect((await ctx.request('/api/me/friends/marks?season=x', { cookie: ann.cookie })).status).toBe(400);
  });
});

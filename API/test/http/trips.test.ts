import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type {
  MeResponse,
  TripChangesResponse,
  TripCheckInResponse,
  TripResponse,
  TripStaleBody,
  TripsResponse,
} from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, PASSWORD, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

describe('/api/trips with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no trip routes (404)', async () => {
    expect((await app.request('/api/trips')).status).toBe(404);
  });
});

describe('/api/trips', () => {
  type Person = Awaited<ReturnType<typeof signedInUser>>;
  let ctx: AuthApp;
  let ann: Person;
  let bob: Person;
  let dan: Person;
  let archery: number;
  let firearms: number;
  let tripId: number;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-01T12:00:00Z') });
    ctx = authApp();
    const labels = await seedHunts(ctx.stores);
    archery = labels.get('nearDeerArchery') ?? 0; // Sep 12 – Oct 16
    firearms = labels.get('nearDeerFirearms') ?? 0; // Oct 17 – 31
    ann = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    bob = await signedInUser(ctx, { email: 'bob@example.org', role: 'user' });
    dan = await signedInUser(ctx, { email: 'dan@example.org', role: 'user' });
    await ctx.request('/api/me/friends/requests', { json: { user_id: bob.userId }, cookie: ann.cookie });
    await ctx.request(`/api/me/friends/requests/${ann.userId}/accept`, { method: 'POST', cookie: bob.cookie });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  const as = (who: Person, path: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(path, { ...init, cookie: who.cookie });
  const trip = async (who: Person) =>
    ((await (await as(who, `/api/trips/${String(tripId)}`)).json()) as TripResponse).trip;
  const me = async (who: Person) => ((await (await as(who, '/api/me')).json()) as MeResponse).user;
  const tripMails = () => ctx.mailer.sent.filter((m) => m.subject.includes('invited you on a trip'));

  it('needs a session (401)', async () => {
    expect((await ctx.request('/api/trips')).status).toBe(401);
    expect(
      (await ctx.request('/api/trips', { json: { name: 'x', from: '2026-10-01', to: '2026-10-02' } })).status,
    ).toBe(401);
  });

  it('makes a trip from two Going hunts and invites a friend, by email, without its places', async () => {
    await as(ann, `/api/me/marks/${String(archery)}`, { method: 'PUT', json: { status: 'going' } });
    await as(ann, `/api/me/marks/${String(firearms)}`, { method: 'PUT', json: { status: 'going' } });
    const body = {
      name: 'Near and back',
      from: '2026-10-08',
      to: '2026-10-20',
      hunts: [{ hunt_id: archery }, { hunt_id: firearms }],
      invite: [bob.userId],
      note: 'Room in camp for one more.',
    };
    expect((await as(ann, '/api/trips', { json: { ...body, invite: [dan.userId] } })).status).toBe(400);
    const made = await as(ann, '/api/trips', { json: body });
    expect(made.status).toBe(200);
    expect(made.headers.get('cache-control')).toBe('no-store');
    const created = ((await made.json()) as TripResponse).trip;
    tripId = created?.id ?? 0;
    expect(created?.plans.map((p) => p.hunt?.id)).toEqual([archery, firearms]);
    expect(created?.people.map((p) => [p.user.id, p.status])).toEqual([
      [ann.userId, 'going'],
      [bob.userId, 'invited'],
    ]);
    const mails = tripMails();
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe('bob@example.org');
    expect(mails[0]?.text).toContain(`/trips/${String(tripId)}`);
    expect(mails[0]?.text).not.toContain('Near WMA');
    // The note can say where: it waits on the page, never in the email.
    expect(mails[0]?.text).not.toContain('Room in camp');
    expect((await me(bob))?.notices.trip_invites).toBe(1);
  });

  it('answers 404 to someone not on the trip, never 403', async () => {
    expect((await as(dan, `/api/trips/${String(tripId)}`)).status).toBe(404);
    expect((await as(dan, `/api/trips/${String(tripId)}/changes?after=0`)).status).toBe(404);
    expect(
      (await as(dan, `/api/trips/${String(tripId)}/me`, { method: 'PUT', json: { status: 'going' } })).status,
    ).toBe(404);
    expect((await as(ann, '/api/trips/999999')).status).toBe(404);
  });

  it('lets the friend join with one hunt unticked: only the other is on their calendar', async () => {
    const invited = await trip(bob);
    expect(invited?.me).toMatchObject({
      status: 'invited',
      note: 'Room in camp for one more.',
      invited_by: { id: ann.userId },
    });
    const { invites } = (await (await as(bob, '/api/trips')).json()) as TripsResponse;
    expect(invites).toMatchObject([
      { id: tripId, waiting: [{ id: bob.userId }], hunt_ids: [archery, firearms], people: [{ id: ann.userId }] },
    ]);
    const [first] = invited?.plans ?? [];
    const res = await as(bob, `/api/trips/${String(tripId)}/me`, {
      method: 'PUT',
      json: { status: 'going', from: '2026-10-09', to: '2026-10-12', stay: 'camp', hunts: [first?.id] },
    });
    expect(res.status).toBe(200);
    const marks = (await (await as(bob, '/api/me/marks')).json()) as { marks: { hunt_id: number; status: string }[] };
    expect(marks.marks.map((m) => [m.hunt_id, m.status])).toEqual([[archery, 'going']]);
    expect((await me(bob))?.notices.trip_invites).toBe(0);
    const lists = (await (await as(bob, '/api/trips')).json()) as TripsResponse;
    expect(lists.coming.map((t) => t.id)).toEqual([tripId]);
  });

  it('adds a camp for everyone and a stand for one; the stand’s place never reaches the others', async () => {
    const camp = await as(ann, `/api/trips/${String(tripId)}/items`, {
      json: { kind: 'tent', audience: 'everyone', name: 'Camp', spot: { lat: 33.0, lon: -84.0 } },
    });
    expect(camp.status).toBe(200);
    const stand = await as(bob, `/api/trips/${String(tripId)}/items`, {
      json: {
        kind: 'spot',
        audience: 'one',
        name: 'Ridge stand',
        seen_by: 'me',
        spot: { lat: 33.0123, lon: -84.0456, radius_m: 402 },
        days: [{ from: '2026-10-10', to: '2026-10-10' }],
      },
    });
    expect(stand.status).toBe(200);
    // Bob can't edit the trip: a plan for everyone is refused.
    expect(
      (
        await as(bob, `/api/trips/${String(tripId)}/items`, {
          json: { kind: 'tent', audience: 'everyone', spot: { lat: 33, lon: -84 } },
        })
      ).status,
    ).toBe(403);
    const raw = await (await as(ann, `/api/trips/${String(tripId)}`)).text();
    expect(raw).toContain('Camp');
    expect(raw).not.toContain('Ridge stand');
    expect(raw).not.toContain('33.0123');
    expect(((JSON.parse(raw) as TripResponse).trip?.private_spots ?? []).length).toBe(1);
    expect((await trip(bob))?.plans.find((p) => p.name === 'Ridge stand')?.spot).toEqual({
      lat: 33.0123,
      lon: -84.0456,
      radius_m: 402,
    });
  });

  it('answers a stale change with 409 and the current trip', async () => {
    const before = await trip(ann);
    const camp = before?.plans.find((p) => p.name === 'Camp');
    const path = `/api/trips/${String(tripId)}/items/${String(camp?.id)}`;
    expect((await as(ann, path, { method: 'PATCH', json: { rev: camp?.rev, name: 'Upper camp' } })).status).toBe(200);
    const stale = await as(ann, path, { method: 'PATCH', json: { rev: camp?.rev, name: 'Lower camp' } });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as TripStaleBody;
    expect(body.error.code).toBe('STALE');
    expect(body.trip?.plans.find((p) => p.id === camp?.id)?.name).toBe('Upper camp');
    const changes = await as(ann, `/api/trips/${String(tripId)}/changes?after=${String(before?.rev)}`);
    expect(await changes.json()).toMatchObject({ plan_changed: true });
  });

  it('checks in, adds the phone’s place, and shows that place in no answer to anyone', async () => {
    const path = `/api/trips/${String(tripId)}`;
    const camp = (await trip(bob))?.plans.find((p) => p.name === 'Upper camp');
    const ridge = (await trip(bob))?.plans.find((p) => p.name === 'Ridge stand');
    const before = (await trip(bob))?.rev ?? 0;
    const checkIn = (json: object) => as(bob, `${path}/check-ins`, { json: { at: '2026-09-01T12:00:00Z', ...json } });
    // The place doesn't go in with the check-in, and nothing but a plan, home or words is a place.
    expect((await checkIn({ client_id: 'client-00', what: 'arrived', where: { lat: 33, lon: -84 } })).status).toBe(400);
    const res = await checkIn({
      client_id: 'client-01',
      what: 'arrived',
      where: { item_id: ridge?.id },
      back_by: '2026-09-01T18:30:00-04:00',
      vehicle: { item_id: camp?.id },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as TripCheckInResponse;
    const eventId = body.check_in.id;
    expect(body.trip?.now).toMatchObject([
      { user_id: bob.userId, state: 'arrived', place: { name: 'Ridge stand' }, back_by: '2026-09-01T22:30:00.000Z' },
    ]);
    const place = { lat: 31.4159, lon: -85.2718, accuracy_m: 8.4 };
    const placePath = `${path}/check-ins/${String(eventId)}/place`;
    expect((await as(ann, placePath, { method: 'PUT', json: place })).status).toBe(404);
    const saved = await as(bob, placePath, { method: 'PUT', json: place });
    expect(await saved.json()).toEqual({ saved: true });
    expect((await as(bob, placePath, { method: 'PUT', json: place })).status).toBe(409);
    for (const who of [ann, bob]) {
      for (const url of [path, `${path}/changes?after=0`, '/api/trips', '/api/me']) {
        const text = await (await as(who, url)).text();
        expect(text, url).not.toContain('31.4159');
        expect(text, url).not.toContain('85.2718');
      }
    }
    // Ann may not see the stand: she reads that Bob is at a private spot, and sees his vehicle at the camp.
    const changes = (await (await as(ann, `${path}/changes?after=${String(before)}`)).json()) as TripChangesResponse;
    expect(changes).toMatchObject({ plan_changed: false, removed: [], events: [{ id: eventId, kind: 'arrived' }] });
    expect(changes.events[0]?.text).toContain('has arrived at a private spot');
    expect((await trip(ann))?.now[0]).toMatchObject({
      place: { kind: 'private', name: null, item_id: null },
      vehicle: { place: { name: 'Upper camp' } },
    });
    expect((await me(bob))?.trip_now).toMatchObject({ id: tripId, state: 'arrived', place: 'Ridge stand' });
    expect((await me(bob))?.phone_trips).toContainEqual({ id: tripId, rev: (await trip(bob))?.rev });
    expect((await as(bob, `${path}/check-ins/${String(eventId)}`, { method: 'DELETE' })).status).toBe(200);
    expect((await trip(ann))?.now).toEqual([]);
  });

  it('takes a check-in that waited for a signal, with where the phone was, and says so', async () => {
    const path = `/api/trips/${String(tripId)}`;
    const now = Date.now();
    const json = {
      client_id: 'waited-01',
      what: 'arrived',
      where: { words: 'the creek' },
      at: new Date(now - 2 * 60 * 60_000).toISOString(),
      sent_at: new Date(now).toISOString(),
      phone: { lat: 31.6543, lon: -85.1234, accuracy_m: 12.6, at: new Date(now - 2 * 60 * 60_000).toISOString() },
    };
    const res = await as(bob, `${path}/check-ins`, { json });
    expect(res.status).toBe(200);
    const { trip: answer, check_in: line } = (await res.json()) as TripCheckInResponse;
    expect(answer?.now[0]?.received_at).toEqual(expect.any(String));
    const changes = (await (await as(ann, `${path}/changes?after=0`)).json()) as TripChangesResponse;
    expect(changes.events.at(-1)?.received_at).toBe(answer?.now[0]?.received_at);
    for (const who of [ann, bob]) {
      for (const url of [path, `${path}/changes?after=0`, '/api/me']) {
        expect(await (await as(who, url)).text(), url).not.toContain('31.6543');
      }
    }
    // It has its place now, and home safe never has one.
    const place = { method: 'PUT', json: { lat: 31, lon: -85 } };
    expect((await as(bob, `${path}/check-ins/${String(line.id)}/place`, place)).status).toBe(409);
    const home = { client_id: 'waited-02', what: 'home', at: json.at, phone: json.phone };
    expect((await as(bob, `${path}/check-ins`, { json: home })).status).toBe(400);
    expect((await as(bob, `${path}/check-ins/${String(line.id)}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('marks someone home, holds them to the trip while out, and puts a vehicle on the map', async () => {
    const path = `/api/trips/${String(tripId)}`;
    const out = { client_id: 'client-02', what: 'leaving', at: '2026-09-01T12:00:00Z' };
    expect((await as(bob, `${path}/check-ins`, { json: out })).status).toBe(200);
    expect((await as(bob, `${path}/me`, { method: 'PUT', json: { status: 'left' } })).status).toBe(409);
    const vehicle = await as(bob, `${path}/me/vehicle`, {
      method: 'PUT',
      json: { spot: { lat: 33.0, lon: -84.0 }, note: 'By the gate' },
    });
    expect(vehicle.status).toBe(200);
    expect((await trip(ann))?.now[0]?.vehicle).toMatchObject({ spot: { lat: 33, lon: -84 }, note: 'By the gate' });
    const heard = (who: Person, json: object) => as(who, `${path}/people/${bob.userId}/heard`, { json });
    expect((await heard(dan, { client_id: 'client-03', how: 'home' })).status).toBe(404);
    expect((await heard(bob, { client_id: 'client-03', how: 'home' })).status).toBe(400);
    expect((await heard(ann, { client_id: 'client-03', how: 'home' })).status).toBe(200);
    expect((await trip(bob))?.now[0]).toMatchObject({
      state: 'home',
      heard: { by: { id: ann.userId } },
      vehicle: null,
    });
    const log = (await (await as(bob, `${path}/changes?after=0`)).json()) as TripChangesResponse;
    expect(log.events.at(-1)?.text).toMatch(/ says .* is home safe\.$/);
  });

  it('leaves a name that says where the trip is out of the invite email', async () => {
    const mailFor = async (name: string) => {
      vi.setSystemTime(Date.now() + 1_000);
      const sent = tripMails().length;
      const json = { name, from: '2026-10-08', to: '2026-10-20', hunts: [{ hunt_id: archery }], invite: [bob.userId] };
      expect((await as(ann, '/api/trips', { json })).status).toBe(200);
      return tripMails()[sent]?.text ?? '';
    };
    const told = await mailFor('Near WMA with Dad');
    expect(told).toContain('invited you on a trip, from Oct 8, 2026');
    expect(told).not.toContain('with Dad');
    expect(await mailFor('Opening week')).toContain('invited you on “Opening week”');
  });

  it('says on /api/me which trip is on today', async () => {
    expect((await me(ann))?.trip_now).toBeNull();
    const today = await as(dan, '/api/trips', { json: { name: 'Today', from: '2026-09-01', to: '2026-09-02' } });
    const id = ((await today.json()) as TripResponse).trip?.id ?? 0;
    expect((await me(dan))?.trip_now).toEqual({
      id,
      name: 'Today',
      from: '2026-09-01',
      to: '2026-09-02',
      state: null,
      place: null,
      back_by: null,
      question: null,
    });
    expect((await as(dan, `/api/trips/${String(id)}`, { method: 'DELETE' })).status).toBe(200);
    expect((await me(dan))?.trip_now).toBeNull();
  });

  it('passes the trip on when its maker deletes their account', async () => {
    const del = await as(ann, '/api/auth/delete-user', { method: 'POST', json: { password: PASSWORD } });
    expect(del.status).toBe(200);
    // The emailed link confirms it.
    const link = new URL(ctx.mailer.sent.at(-1)?.text.match(/https?:\/\/\S+delete-user\S*/)?.[0] ?? 'http://x/none');
    await ctx.request(`${link.pathname}${link.search}`, { cookie: ann.cookie });
    expect(await (await ctx.request('/api/auth/get-session', { cookie: ann.cookie })).json()).toBeNull();
    const left = await trip(bob);
    expect(left?.me.role).toBe('maker');
    expect(left?.people.map((p) => p.user.id)).toEqual([bob.userId]);
    expect(left?.plans.every((p) => p.added_by === bob.userId)).toBe(true);
    // Nor does the change history keep her address.
    const { entries } = await ctx.stores.audit.list({ limit: 500 });
    expect(entries.filter((e) => e.entityId === ann.userId).map((e) => e.action)).toContain('user.delete');
    expect(JSON.stringify(entries)).not.toContain('ann@example.org');
    expect(JSON.stringify(entries)).toContain('bob@example.org');
  });
});

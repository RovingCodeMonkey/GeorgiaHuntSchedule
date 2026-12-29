/**
 * Trip conversation messages: HTTP routes, idempotency, rate limit, removal, read cursors (`seen_rev`), mute,
 * pagination, followers privacy, push-only notifications (5 s hold, tag replacement, never emailed), and check-in isolation.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FollowResponse,
  MeResponse,
  TripChangesResponse,
  TripCheckInResponse,
  TripDto,
  TripFollowerAddedResponse,
  TripMessageResponse,
  TripResponse,
  TripSeenResponse,
} from '../../src/http/rpc.js';
import { TRIP_USER_HEADER } from '../../src/domain/trip-user.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { noticeTexts } from '../../src/infra/push/notice-texts.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { memoryPusher, subscription, vapidEnv } from '../helpers/push.js';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('trip conversation messages', () => {
  const pusher = memoryPusher();
  const logger = createLogger('error');
  const vapid = vapidEnv();
  let ctx: AuthApp;
  let sender: OutboxSender;
  let sam: Person;
  let dale: Person;
  let marcus: Person;
  let eve: Person;
  let day = 0;
  let start = 0;
  let tripId = 0;
  let seq = 0;

  const at = (ms: number) => new Date(start + ms).toISOString();
  const go = (ms: number) => vi.setSystemTime(start + ms);
  const path = () => `/api/trips/${String(tripId)}`;
  const as = (who: Person, url: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(url, { ...init, cookie: who.cookie });
  const trip = async (who: Person): Promise<TripDto> => {
    const res = await as(who, path());
    expect(res.status).toBe(200);
    const body = (await res.json()) as TripResponse;
    if (!body.trip) throw new Error('no trip');
    return body.trip;
  };
  const say = async (who: Person, text: string, over: Record<string, unknown> = {}) => {
    const client_id = typeof over.client_id === 'string' ? over.client_id : `message-${String(++seq).padStart(4, '0')}`;
    return as(who, `${path()}/messages`, {
      json: { client_id, text, at: new Date().toISOString(), ...over },
    });
  };
  const changes = async (who: Person, query = 'after=0') => {
    const res = await as(who, `${path()}/changes?${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as TripChangesResponse;
  };
  const flush = async () => {
    for (const id of await ctx.stores.tripDue.waiting(new Date(), 100)) {
      await ctx.stores.tripDue.takeStep(id, new Date());
    }
    await sender.flush();
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T19:00:00Z') });
    ctx = authApp(vapid, { pusher });
    if (!ctx.config.auth) throw new Error('auth config missing');
    const links = noticeLinks(ctx.config.auth);
    sender = outboxSender({
      outbox: ctx.stores.outbox,
      mailer: ctx.mailer,
      write: (facts, now) => tripNoticeEmail(facts, links, now),
      push: { pusher, write: noticeTexts(ctx.config.auth), devices: ctx.stores.devices },
      logger,
    });
    const people = [];
    for (const name of ['sam', 'dale', 'marcus', 'eve']) {
      people.push(await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' }));
    }
    [sam, dale, marcus, eve] = people as [Person, Person, Person, Person];
    for (const friend of [dale, marcus]) {
      await ctx.stores.friends.request(sam.userId, friend.userId);
      await ctx.stores.friends.accept(friend.userId, sam.userId);
    }
    for (const [who, name] of [
      [sam, 'sam-phone'],
      [dale, 'dale-phone'],
      [marcus, 'marcus-phone'],
    ] as const) {
      const res = await as(who, '/api/me/notifications/device', { method: 'PUT', json: subscription(name) });
      expect(res.status).toBe(200);
    }
  });

  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });

  beforeEach(async () => {
    start = Date.parse('2026-12-27T19:00:00Z') + day++ * DAY;
    go(0);
    // Drain notices left over from earlier tests before clearing recorded sends.
    await sender.flush();
    pusher.sent.length = 0;
    ctx.mailer.sent.length = 0;
    const today = at(0).slice(0, 10);
    ({ id: tripId } = await ctx.stores.trips.create(
      sam.userId,
      {
        name: 'Lake weekend',
        from: today,
        to: at(2 * DAY).slice(0, 10),
        hunts: [],
        invite: [dale.userId, marcus.userId],
        note: '',
      },
      today,
    ));
    await ctx.stores.trips.setMe(tripId, dale.userId, { status: 'going' });
    await ctx.stores.trips.setMe(tripId, marcus.userId, { status: 'going' });
  });

  it('sends messages, enforces 2000-char limit, stays idempotent on client_id, and hides from non-members', async () => {
    expect((await say(eve, 'hi')).status).toBe(404);
    expect((await say(sam, '   ')).status).toBe(400);
    expect((await say(sam, 'x'.repeat(2_001))).status).toBe(400);

    const first = await say(dale, 'On my way back to camp', { client_id: 'duplicate-0001' });
    expect(first.status).toBe(200);
    const body1 = (await first.json()) as TripMessageResponse;
    expect(body1.message.id).toBeGreaterThan(0);

    // Same client_id returns same message without creating a duplicate.
    const replay = await say(dale, 'On my way back to camp', { client_id: 'duplicate-0001' });
    expect(replay.status).toBe(200);
    const body2 = (await replay.json()) as TripMessageResponse;
    expect(body2.message).toEqual(body1.message);

    // Same client_id on a different trip conflicts (409).
    const today = at(0).slice(0, 10);
    const { id: otherId } = await ctx.stores.trips.create(
      dale.userId,
      { name: 'Other', from: today, to: today, hunts: [], invite: [], note: '' },
      today,
    );
    const cross = await as(dale, `/api/trips/${String(otherId)}/messages`, {
      json: { client_id: 'duplicate-0001', text: 'wrong trip', at: at(0) },
    });
    expect(cross.status).toBe(409);

    const log = await changes(sam);
    expect(log.events).toHaveLength(1);
    expect(log.events[0]).toMatchObject({ kind: 'message', text: 'On my way back to camp', removed: false });
    expect(await trip(dale)).toMatchObject({ unread: 0 });
    expect(await trip(sam)).toMatchObject({ unread: 1 });
  });

  it('removes messages in place for author and maker, refusing other members', async () => {
    const res = await say(dale, 'Oops wrong stand');
    const { message } = (await res.json()) as TripMessageResponse;

    // Marcus is neither author nor maker.
    expect((await as(marcus, `${path()}/messages/${String(message.id)}`, { method: 'DELETE' })).status).toBe(403);
    // Maker (Sam) can remove Dale's message.
    const removed = await as(sam, `${path()}/messages/${String(message.id)}`, { method: 'DELETE' });
    expect(removed.status).toBe(200);

    const log = await changes(marcus);
    expect(log.removed).toEqual([]);
    expect(log.events).toHaveLength(1);
    expect(log.events[0]).toMatchObject({ id: message.id, kind: 'message', text: '', removed: true });
    // Removed messages do not count as unread.
    expect((await trip(marcus)).unread).toBe(0);

    // Author can also remove their own message.
    const own = (await (await say(dale, 'Mine')).json()) as TripMessageResponse;
    expect((await as(dale, `${path()}/messages/${String(own.message.id)}`, { method: 'DELETE' })).status).toBe(200);
  });

  it('updates seen_rev without bumping trips.rev, and mute-only updates do not bump trips.rev', async () => {
    await say(dale, 'First');
    const before = await trip(sam);
    expect(before.unread).toBe(1);

    const seenRes = await as(sam, `${path()}/seen`, { method: 'PUT', json: { rev: before.rev } });
    expect(seenRes.status).toBe(200);
    expect((await seenRes.json()) as TripSeenResponse).toEqual({ seen_rev: before.rev });

    const afterSeen = await trip(sam);
    expect(afterSeen.rev).toBe(before.rev);
    expect(afterSeen.unread).toBe(0);
    expect(afterSeen.me.seen_rev).toBe(before.rev);

    const muteRes = await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'going', muted: true } });
    expect(muteRes.status).toBe(200);
    const afterMute = await trip(sam);
    expect(afterMute.rev).toBe(before.rev);
    expect(afterMute.muted).toBe(true);
  });

  it('takes a sender’s own message for seen, never what others wrote before it: that still notifies', async () => {
    await say(dale, 'Truck is stuck, need a hand');
    // Sam's phone sends one that waited for signal, with nobody looking at it.
    await say(sam, 'Running late');
    expect((await trip(sam)).unread).toBe(1);
    go(10 * SECOND);
    await flush();
    const toSam = pusher.sent.filter((p) => p.to === 'sam-phone').map((p) => p.message.body);
    expect(toSam).toEqual(['dale: Truck is stuck, need a hand']);

    // Caught up, Sam's own next one counts as seen.
    await as(sam, `${path()}/seen`, { method: 'PUT', json: { rev: (await trip(sam)).rev } });
    await say(sam, 'On my way');
    const now = await trip(sam);
    expect(now).toMatchObject({ unread: 0, me: { seen_rev: now.rev } });
  });

  it('keeps messages out of followers views', async () => {
    const added = await as(sam, `${path()}/followers`, { json: { name: 'Mom' } });
    const { trip: t, follower } = (await added.json()) as TripFollowerAddedResponse;
    const key = t?.followers.find((f) => f.id === follower.id)?.key ?? '';
    await say(dale, 'Secret group chat');
    const removed = (await (await say(sam, 'Removed secret')).json()) as TripMessageResponse;
    await as(sam, `${path()}/messages/${String(removed.message.id)}`, { method: 'DELETE' });

    const followRes = await ctx.request('/api/follow', { json: { key } });
    expect(followRes.status).toBe(200);
    const { follow } = (await followRes.json()) as FollowResponse;
    expect(follow.events.filter((e) => e.kind === 'message')).toEqual([]);
    const raw = JSON.stringify(follow);
    expect(raw).not.toContain('Secret group chat');
    expect(raw).not.toContain('Removed secret');
  });

  it('sends push-only notifications after 5 s hold, replaces tag, respects mute, never silences overdue, and never emails', async () => {
    // Turning off check-in push does NOT silence messages.
    await as(marcus, '/api/me/notifications/choices', { method: 'PUT', json: { check_ins: false } });
    await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'going', muted: true } });

    await say(dale, 'On my way back to camp');
    go(4 * SECOND);
    await flush();
    expect(pusher.sent).toEqual([]);

    // Marcus hasn't seen it after 5 s -> gets 1 push; Sam is muted -> gets none.
    go(6 * SECOND);
    await flush();
    expect(ctx.mailer.sent).toEqual([]);
    expect(pusher.sent).toHaveLength(1);
    expect(pusher.sent[0]?.to).toBe('marcus-phone');
    expect(pusher.sent[0]?.message).toMatchObject({
      title: 'Lake weekend',
      body: 'dale: On my way back to camp',
      path: `/trips/${String(tripId)}?tab=messages`,
      tag: `trip-${String(tripId)}-msg`,
      urgent: false,
    });

    // 2 more messages before Marcus reads -> "3 new messages".
    pusher.sent.length = 0;
    await say(dale, 'Second');
    await say(dale, 'Third');
    go(15 * SECOND);
    await flush();
    expect(pusher.sent.at(-1)?.message.body).toBe('3 new messages');
    expect(pusher.sent.at(-1)?.message.tag).toBe(`trip-${String(tripId)}-msg`);
    expect(ctx.mailer.sent).toEqual([]);

    // A message already seen within 5 s sends NO push.
    pusher.sent.length = 0;
    const msgRes = (await (await say(dale, 'Already read')).json()) as TripMessageResponse;
    await as(marcus, `${path()}/seen`, { method: 'PUT', json: { rev: msgRes.message.rev } });
    go(25 * SECOND);
    await flush();
    expect(pusher.sent).toEqual([]);

    // Mute NEVER silences overdue notices.
    pusher.sent.length = 0;
    await ctx.stores.trips.checkIn(tripId, dale.userId, {
      clientId: 'ci-overdue',
      what: 'arrived',
      where: { words: 'Camp' },
      at: new Date().toISOString(),
      sentAt: null,
      backBy: at(HOUR),
      vehicle: null,
      note: '',
      phone: null,
    });
    go(HOUR);
    await flush();
    go(2 * HOUR);
    await flush();
    go(4 * HOUR);
    await flush();
    expect(pusher.sent.some((p) => p.to === 'sam-phone' && p.message.urgent)).toBe(true);
    expect(ctx.mailer.sent.some((m) => m.to === sam.email)).toBe(true);
  });

  it('paginates changes with limit, before, and has_more', async () => {
    const ids: number[] = [];
    for (let i = 1; i <= 5; i++) {
      go(i * SECOND);
      const body = (await (await say(dale, `m${String(i)}`)).json()) as TripMessageResponse;
      ids.push(body.message.id);
    }
    const page1 = await changes(sam, 'after=0&limit=2');
    expect(page1.has_more).toBe(true);
    expect(page1.events.map((e) => e.text)).toEqual(['m4', 'm5']);

    const page2 = await changes(sam, `after=0&limit=2&before=${String(ids[3])}`);
    expect(page2.has_more).toBe(true);
    expect(page2.events.map((e) => e.text)).toEqual(['m2', 'm3']);

    const page3 = await changes(sam, `after=0&limit=2&before=${String(ids[1])}`);
    expect(page3.has_more).toBe(false);
    expect(page3.events.map((e) => e.text)).toEqual(['m1']);
  });

  it('refuses what a page sends for someone who isn’t the one signed in, and stores none of it (401)', async () => {
    const now = new Date().toISOString();
    // Dale's own, whose place the last request would fill in.
    const out = await as(dale, `${path()}/check-ins`, {
      json: { client_id: 'dale-out-0001', what: 'arrived', where: { words: 'the ridge' }, at: now },
    });
    const own = ((await out.json()) as TripCheckInResponse).check_in?.id ?? 0;
    const before = await changes(sam);

    const requests: readonly [string, string, unknown][] = [
      ['POST', 'check-ins', { client_id: 'sam-waits-001', what: 'home', at: now }],
      ['POST', 'due', { client_id: 'sam-waits-002', answer: 'back', at: now }],
      ['POST', 'messages', { client_id: 'sam-waits-003', text: 'I am at the truck', at: now }],
      ['PUT', `check-ins/${String(own)}/place`, { lat: 33.5, lon: -84.5 }],
    ];
    // Sam's page was left open, and Dale has signed in since.
    const fromSamsPage = (method: string, rest: string, json: unknown, named: string) =>
      ctx.request(`${path()}/${rest}`, {
        method,
        json,
        cookie: dale.cookie,
        headers: { [TRIP_USER_HEADER]: named },
      });
    for (const [method, rest, json] of requests) {
      const res = await fromSamsPage(method, rest, json, sam.userId);
      expect(res.status, rest).toBe(401);
      expect(await res.text()).not.toContain(dale.userId);
    }
    expect(await changes(sam)).toEqual(before);

    // In Dale's own name the same goes.
    expect((await fromSamsPage('POST', 'messages', requests[2]?.[2], dale.userId)).status).toBe(200);
  });

  it('rate limits messages to 30 per minute per person', async () => {
    for (let i = 0; i < 30; i++) {
      expect((await say(marcus, `msg ${String(i)}`)).status).toBe(200);
    }
    expect((await say(marcus, 'too fast')).status).toBe(429);
  });

  it('keeps messages separate from check-ins, trip end, trip_now, and trip deletion', async () => {
    await say(sam, 'Packing gear');
    const me = (await (await as(sam, '/api/me')).json()) as MeResponse;
    expect(me.user?.trip_now?.state).toBeNull();
    // No check-in yet, so deleting the trip is still allowed.
    expect((await as(sam, path(), { method: 'DELETE' })).status).toBe(200);
  });
});

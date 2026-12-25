/**
 * Sam's phone says by itself that it got home: who may say so, what it does to the trip, whom it tells, and the way back.
 * Emails and notifications go to memory; nothing leaves this process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newHomeToken } from '../../src/domain/home-shortcut.js';
import type {
  HomeShortcutResponse,
  NewHomeShortcutResponse,
  TripChangesResponse,
  TripDto,
  TripFollowerAddedResponse,
  TripResponse,
} from '../../src/http/rpc.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { noticeTexts } from '../../src/infra/push/notice-texts.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { memoryPusher, subscription } from '../helpers/push.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PHONE_URL = '/api/trips/home-shortcut';

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('home safe from a phone', () => {
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let sender: OutboxSender;
  const pusher = memoryPusher();
  let day = 0;
  let start = 0;
  let tripId = 0;
  let campId = 0;
  let sent = 0;

  /** 6:30 PM on the test's own day, which starts at 2:48 PM; the others are told at 9:30 PM. */
  const DUE = 3 * HOUR + 42 * MINUTE;
  const at = (ms: number) => new Date(start + ms).toISOString();
  const go = (ms: number) => vi.setSystemTime(start + ms);
  const path = () => `/api/trips/${String(tripId)}`;
  const as = (who: Person, url: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(url, { ...init, cookie: who.cookie });
  const trip = async (who: Person): Promise<TripDto> => {
    const body = (await (await as(who, path())).json()) as TripResponse;
    if (!body.trip) throw new Error('no trip');
    return body.trip;
  };
  const samNow = async () => (await trip(dale)).now.find((s) => s.user_id === sam.userId);
  const log = async (who: Person) =>
    ((await (await as(who, `${path()}/changes?after=0`)).json()) as TripChangesResponse).events;
  const checkIn = (
    who: Person,
    what: 'arrived' | 'leaving' | 'home',
    over: { where?: { itemId: number } | { home: true }; backBy?: string; tripId?: number } = {},
  ) =>
    ctx.stores.trips.checkIn(over.tripId ?? tripId, who.userId, {
      clientId: `client-${String(++sent)}`,
      what,
      where: over.where ?? null,
      at: new Date().toISOString(),
      sentAt: null,
      backBy: over.backBy ?? null,
      vehicle: null,
      note: '',
      phone: null,
    });

  /** What the timer does and sends at this time. */
  const passAt = async (ms: number) => {
    go(ms);
    pusher.sent.length = 0;
    ctx.mailer.sent.length = 0;
    for (const id of await ctx.stores.tripDue.waiting(new Date(), 100)) {
      await ctx.stores.tripDue.takeStep(id, new Date());
    }
    await sender.flush();
    return {
      phones: pusher.sent.map((s) => `${s.to}: ${s.message.title}`).sort(),
      emails: ctx.mailer.sent.map((m) => `${m.to.split('@')[0] ?? ''}: ${m.subject}`).sort(),
    };
  };
  const mailTo = (name: string) => ctx.mailer.sent.find((m) => m.to.startsWith(name))?.text ?? '';
  const pushTo = (name: string) => pusher.sent.find((s) => s.to === name)?.message;

  /** A new key for Sam, by the account page. */
  const newKey = async (who = sam) => {
    const res = await as(who, '/api/me/home-shortcut', { method: 'POST' });
    expect(res.status, await res.clone().text()).toBe(201);
    return (await res.json()) as NewHomeShortcutResponse;
  };
  let key = '';
  /** As a phone's automation sends it: no origin, no cookie, no body. */
  const phone = (token = key, headers: Record<string, string> = {}, body?: string) =>
    ctx.app.request(PHONE_URL, { method: 'POST', headers: { Authorization: `Bearer ${token}`, ...headers }, body });
  const phoneHomeAt = async (ms: number) => {
    go(ms);
    const res = await phone();
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ received: true });
  };
  const notHome = async () => {
    const said = (await trip(sam)).phone_said_home;
    return as(sam, `${path()}/check-ins/${String(said?.check_in_id)}`, { method: 'DELETE' });
  };
  const momFollows = async () => {
    const res = await as(sam, `${path()}/followers`, { json: { name: 'Mom', email: 'mom@example.org' } });
    expect(res.status, await res.clone().text()).toBe(200);
    return ((await res.json()) as TripFollowerAddedResponse).follower.id;
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T19:48:00Z') });
    ctx = authApp();
    if (!ctx.config.auth) throw new Error('auth config missing');
    const links = noticeLinks(ctx.config.auth);
    sender = outboxSender({
      outbox: ctx.stores.outbox,
      mailer: ctx.mailer,
      write: (facts, now) => tripNoticeEmail(facts, links, now),
      push: { pusher, write: noticeTexts(ctx.config.auth), devices: ctx.stores.devices },
      logger: createLogger('error'),
    });
    sam = await signedInUser(ctx, { email: 'sam@example.org', role: 'user' });
    dale = await signedInUser(ctx, { email: 'dale@example.org', role: 'user' });
    await ctx.stores.friends.request(dale.userId, sam.userId);
    await ctx.stores.friends.accept(sam.userId, dale.userId);
    for (const [name, who] of Object.entries({ sam, dale })) {
      const session = await ctx.auth.getSession(new Headers({ Cookie: who.cookie }));
      const { endpoint, keys } = subscription(name);
      await ctx.stores.devices.add(who.userId, session?.sessionId ?? '', { endpoint, ...keys });
    }
  });
  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });

  beforeEach(async () => {
    if (tripId !== 0) {
      vi.setSystemTime(Date.now() + HOUR);
      for (const who of [sam, dale]) await checkIn(who, 'home');
      await ctx.stores.trips.remove(tripId, dale.userId);
    }
    start = Date.parse('2026-12-27T19:48:00Z') + day++ * 2 * DAY;
    go(0);
    // A request keeps them signed in.
    for (const who of [sam, dale]) await as(who, '/api/me');
    const today = at(0).slice(0, 10);
    const plan = { name: 'Seminole', from: today, to: at(DAY).slice(0, 10), hunts: [], note: '' };
    ({ id: tripId } = await ctx.stores.trips.create(dale.userId, { ...plan, invite: [sam.userId] }, today));
    await ctx.stores.trips.setMe(tripId, sam.userId, { status: 'going', phone: '+14045550142' });
    const spot = { lat: 30.9411, lon: -84.8722, radiusM: null, publicLandId: null, county: 'Seminole' };
    const pin = { people: [], note: '', days: null, audience: 'everyone', seenBy: 'trip' } as const;
    campId = await ctx.stores.trips.addItem(tripId, dale.userId, { ...pin, kind: 'tent', name: 'Camp', spot });
    ({ token: key } = await newKey());
  });

  /** Sam is at camp until 6:30 PM. */
  const samAtCamp = () => checkIn(sam, 'arrived', { where: { itemId: campId }, backBy: at(DUE) });
  const told = async () => {
    await samAtCamp();
    await passAt(DUE);
    await passAt(DUE + HOUR);
    return passAt(DUE + 3 * HOUR);
  };

  describe('the key', () => {
    it('is shown once, replaced by a new one, and turned off', async () => {
      const get = async () => (await (await as(sam, '/api/me/home-shortcut')).json()) as HomeShortcutResponse;
      expect(await get()).toEqual({ shortcut: { created_at: at(0), last_used_at: null } });
      await phoneHomeAt(MINUTE);
      const used = await as(sam, '/api/me/home-shortcut');
      expect(used.headers.get('Cache-Control')).toBe('no-store');
      const text = await used.text();
      expect(JSON.parse(text)).toEqual({ shortcut: { created_at: at(0), last_used_at: at(MINUTE) } });
      expect(text).not.toContain('gahome_');

      const old = key;
      const next = await newKey();
      expect(next.token).not.toBe(old);
      expect(next.shortcut).toEqual({ created_at: at(MINUTE), last_used_at: null });
      expect((await phone(old)).status).toBe(401);
      expect((await phone(next.token)).status).toBe(200);

      const off = await as(sam, '/api/me/home-shortcut', { method: 'DELETE' });
      expect(await off.json()).toEqual({ shortcut: null });
      expect(await get()).toEqual({ shortcut: null });
      expect((await phone(next.token)).status).toBe(401);
    });

    it('is its owner’s to make, signed in and from the site', async () => {
      expect((await ctx.request('/api/me/home-shortcut')).status).toBe(401);
      expect((await ctx.request('/api/me/home-shortcut', { method: 'POST' })).status).toBe(401);
      const elsewhere = { method: 'POST', headers: { Cookie: sam.cookie, Origin: 'https://evil.example' } };
      expect((await ctx.app.request('/api/me/home-shortcut', elsewhere)).status).toBe(403);
    });

    it('is refused in one way, whatever is wrong with it', async () => {
      const answers = [];
      for (const authorization of ['', 'Bearer', `Bearer ${newHomeToken()}`, `Bearer ${key}x`, `Basic ${key}`]) {
        const res = await ctx.app.request(PHONE_URL, { method: 'POST', headers: { Authorization: authorization } });
        expect(res.status).toBe(401);
        answers.push(((await res.json()) as { message?: string; error?: { message: string } }).error?.message ?? '');
      }
      expect(new Set(answers).size).toBe(1);
      // A session is no key, and a key in the address isn't read.
      expect((await ctx.request(PHONE_URL, { method: 'POST', cookie: sam.cookie })).status).toBe(401);
      expect((await ctx.app.request(`${PHONE_URL}?key=${key}`, { method: 'POST' })).status).toBe(401);
    });

    it('stops working with its owner’s account', async () => {
      const marcus = await signedInUser(ctx, { email: `marcus${String(day)}@example.org`, role: 'user' });
      const { token } = await newKey(marcus);
      expect((await phone(token)).status).toBe(200);
      const admin = await signedInUser(ctx, { totp: true });
      const url = `/api/admin/users/${marcus.userId}/disable`;
      expect((await as(admin, url, { json: { reason: 'Left' } })).status).toBe(200);
      expect((await phone(token)).status).toBe(401);
    });

    it('is taken with a body of any kind and without one, but not over and over', async () => {
      for (const [type, body] of [
        ['application/json', '{}'],
        ['application/x-www-form-urlencoded', 'a=b'],
        ['multipart/form-data; boundary=x', '--x--'],
        ['text/plain', 'home'],
      ] as const) {
        expect((await phone(key, { 'Content-Type': type }, body)).status, type).toBe(200);
      }
      const codes = [];
      for (let i = 0; i < 17; i++) codes.push((await phone()).status);
      expect(codes.slice(0, 16)).toEqual(Array(16).fill(200));
      expect(codes[16]).toBe(429);
    });
  });

  it('marks Sam home safe on the trip, once, and tells everyone after a moment', async () => {
    await momFollows();
    await passAt(1_000);
    await samAtCamp();
    await passAt(MINUTE);
    await phoneHomeAt(2 * HOUR);
    await phoneHomeAt(2 * HOUR + 1_000);
    expect(await samNow()).toMatchObject({ state: 'home', by_phone: true, late: null });
    const lines = await log(dale);
    expect(lines.map((e) => [e.kind, e.text])).toEqual([
      ['arrived', expect.any(String)],
      ['home', 'sam is home safe, noticed by sam’s phone.'],
    ]);
    expect((await trip(sam)).phone_said_home).toEqual({ check_in_id: lines[1]?.id, at: at(2 * HOUR) });
    // Only Sam is asked.
    expect((await trip(dale)).phone_said_home).toBeNull();

    // They could still be stopped at the door.
    expect(await passAt(2 * HOUR + 10_000)).toEqual({ phones: [], emails: [] });
    const { phones, emails } = await passAt(2 * HOUR + 20_000);
    expect(phones).toEqual(['dale: sam is home safe', 'sam: We told everyone you’re home. Not home?']);
    expect(emails).toContain('mom: sam is home safe');
    expect(emails).toContain('sam: We told everyone you’re home. Not home?');
    expect(pushTo('dale')?.body).toContain('Noticed by sam’s phone at 4:48 PM');
    expect(mailTo('mom')).toContain('sam’s phone noticed it at 4:48 PM');
    // Nothing more is asked at 6:30 PM.
    expect(await passAt(DUE)).toEqual({ phones: [], emails: [] });
  });

  it('does nothing for someone who isn’t out, and answers the same', async () => {
    await phoneHomeAt(MINUTE);
    expect(await log(dale)).toEqual([]);
    await checkIn(sam, 'arrived', { where: { itemId: campId } });
    go(HOUR);
    await checkIn(sam, 'home');
    await phoneHomeAt(HOUR + MINUTE);
    expect((await log(dale)).map((e) => e.kind)).toEqual(['arrived', 'home']);
    expect((await trip(sam)).phone_said_home).toBeNull();
    expect(await samNow()).toMatchObject({ state: 'home', by_phone: false });
  });

  it('is home on every trip Sam is out on, and on no other', async () => {
    await samAtCamp();
    const today = at(0).slice(0, 10);
    const plan = { name: 'Other', from: today, to: today, hunts: [], invite: [], note: '' };
    const { id: second } = await ctx.stores.trips.create(sam.userId, plan, today);
    const { id: third } = await ctx.stores.trips.create(sam.userId, plan, today);
    await checkIn(sam, 'arrived', { tripId: second });
    await phoneHomeAt(HOUR);
    const stateOf = async (id: number) =>
      ((await (await as(sam, `/api/trips/${String(id)}`)).json()) as TripResponse).trip?.now.find(
        (s) => s.user_id === sam.userId,
      )?.state;
    expect([await stateOf(tripId), await stateOf(second), await stateOf(third)]).toEqual(['home', 'home', undefined]);
    // Nobody else is on the second one.
    await passAt(HOUR + MINUTE);
    expect(pusher.sent.map((s) => s.message.title)).toContain('We marked you home safe. Not home?');
    for (const id of [second, third]) await ctx.stores.trips.remove(id, sam.userId);
  });

  it('only asks soon after Sam left', async () => {
    await checkIn(sam, 'leaving', { where: { itemId: campId } });
    await phoneHomeAt(20 * MINUTE);
    await phoneHomeAt(25 * MINUTE);
    expect((await log(dale)).map((e) => e.kind)).toEqual(['leaving']);
    expect(await passAt(26 * MINUTE)).toEqual({
      phones: ['dale: sam is on the way', 'sam: Are you home?'],
      emails: ['sam: Are you home?'],
    });
    expect(pushTo('sam')).toMatchObject({ question: null, body: expect.stringContaining('tap to check in') as string });
    // They were home by then.
    expect(await passAt(30 * MINUTE)).toEqual({ phones: [], emails: [] });
  });

  it('answers "Are you back?" while only Sam was asked', async () => {
    await samAtCamp();
    await passAt(DUE);
    await passAt(DUE + HOUR);
    expect((await samNow())?.late).not.toBeNull();
    await phoneHomeAt(DUE + 2 * HOUR);
    expect(await samNow()).toMatchObject({ state: 'home', late: null });
    expect((await trip(sam)).question).toBeNull();
    expect((await passAt(DUE + 3 * HOUR)).phones).toEqual([
      'dale: sam is home safe',
      'sam: We told everyone you’re home. Not home?',
    ]);
  });

  describe('once the others were told that Sam is overdue', () => {
    it('says where the phone is, and leaves the alarm on until a person ends it', async () => {
      await momFollows();
      await passAt(1_000);
      await told();
      await phoneHomeAt(DUE + 4 * HOUR);
      await phoneHomeAt(DUE + 4 * HOUR + MINUTE);
      const status = await samNow();
      expect(status).toMatchObject({ state: 'arrived', by_phone: false });
      expect(status?.late).toMatchObject({ told_at: at(DUE + 3 * HOUR), phone_home_at: at(DUE + 4 * HOUR) });
      expect(status?.late?.search).not.toBeNull();
      expect((await trip(sam)).question?.step).toBe(3);
      expect((await trip(sam)).phone_said_home).toBeNull();
      expect((await log(dale)).at(-1)?.text).toBe('sam’s phone got home, but nobody has heard from sam.');

      const { phones, emails } = await passAt(DUE + 4 * HOUR + 2 * MINUTE);
      expect(phones).toEqual(['dale: sam’s phone got home', 'sam: Your phone got home. Are you OK?']);
      expect(emails).toEqual([
        'dale: sam’s phone got home, but not a word from sam',
        'mom: sam’s phone got home, but not a word from sam',
        'sam: Your phone got home. Are you OK?',
      ]);
      expect(mailTo('dale')).toContain('sam’s phone got home at 10:30 PM');
      expect(mailTo('dale')).toContain('Call or text sam: (404) 555-0142.');
      // The question was about camp, so "I'm home" can't answer it.
      expect(pushTo('sam')?.question).toBeNull();
      expect(mailTo('sam')).toContain(`/trips/${String(tripId)}`);

      go(DUE + 5 * HOUR);
      await checkIn(sam, 'home');
      expect((await samNow())?.late).toBeNull();
      expect((await passAt(DUE + 5 * HOUR + MINUTE)).phones).toEqual(['dale: sam is home safe']);
    });

    it('lets Sam answer from the notification when home is what was asked', async () => {
      await checkIn(sam, 'leaving', { where: { home: true }, backBy: at(DUE) });
      await passAt(DUE);
      await passAt(DUE + HOUR);
      await passAt(DUE + 3 * HOUR);
      await phoneHomeAt(DUE + 4 * HOUR);
      await passAt(DUE + 4 * HOUR + MINUTE);
      const question = pushTo('sam')?.question;
      expect(question?.buttons).toEqual([{ answer: 'back', label: 'I’m home' }]);
      expect(mailTo('sam')).toContain('/t/answer#');
      const json = { key: question?.key, client_id: 'answer-from-push', answer: 'back', at: new Date().toISOString() };
      expect((await ctx.request('/api/answers', { json })).status).toBe(200);
      expect(await samNow()).toMatchObject({ state: 'home', by_phone: false, late: null });
    });

    it('drops the notice when Sam checks in before it goes', async () => {
      await told();
      await phoneHomeAt(DUE + 4 * HOUR);
      await checkIn(sam, 'home');
      expect((await passAt(DUE + 4 * HOUR + MINUTE)).phones).toEqual(['dale: sam is home safe']);
    });
  });

  describe('"I’m not home"', () => {
    it('right away undoes it, and nobody hears of it', async () => {
      await samAtCamp();
      await passAt(MINUTE);
      await phoneHomeAt(2 * HOUR);
      go(2 * HOUR + 5_000);
      expect((await notHome()).status).toBe(200);
      expect(await samNow()).toMatchObject({ state: 'arrived', by_phone: false });
      expect((await log(dale)).map((e) => e.kind)).toEqual(['arrived']);
      expect(await passAt(2 * HOUR + MINUTE)).toEqual({ phones: [], emails: [] });
      expect((await passAt(DUE)).phones).toEqual(['sam: Are you back at Camp?']);
    });

    it('later tells whoever heard it, and watches the time again', async () => {
      await momFollows();
      await passAt(1_000);
      await samAtCamp();
      await passAt(MINUTE);
      await phoneHomeAt(2 * HOUR);
      await passAt(2 * HOUR + MINUTE);
      go(3 * HOUR);
      expect((await notHome()).status).toBe(200);
      expect(await samNow()).toMatchObject({ state: 'arrived', place: { name: 'Camp' }, by_phone: false });
      expect((await trip(sam)).phone_said_home).toBeNull();
      expect((await log(dale)).map((e) => e.text).at(-1)).toBe('sam isn’t home yet. sam’s phone said so too early.');
      const { phones, emails } = await passAt(3 * HOUR + MINUTE);
      expect(phones).toEqual(['dale: sam isn’t home yet']);
      // Dale got "home safe" on the phone and by email.
      expect(emails).toContain('mom: sam isn’t home yet');
      expect(mailTo('mom')).toContain('sam says that’s wrong: they aren’t home yet.');
      expect((await passAt(DUE)).phones).toEqual(['sam: Are you back at Camp?']);
    });

    it('starts from the top when it took the place of a question', async () => {
      await samAtCamp();
      await passAt(DUE);
      await passAt(DUE + HOUR);
      await phoneHomeAt(DUE + 2 * HOUR);
      await passAt(DUE + 2 * HOUR + MINUTE);
      go(DUE + 3 * HOUR);
      expect((await notHome()).status).toBe(200);
      // Not at once "3 hours overdue": Sam was here a moment ago.
      const { phones } = await passAt(DUE + 3 * HOUR + MINUTE);
      expect(phones).toEqual(['dale: sam isn’t home yet', 'sam: Are you back at Camp?']);
      expect((await trip(sam)).question?.step).toBe(1);
    });

    it('opens a trip that this had ended', async () => {
      await samAtCamp();
      await checkIn(dale, 'home');
      await phoneHomeAt(HOUR);
      expect((await trip(dale)).ended_at).not.toBeNull();
      go(2 * HOUR);
      expect((await notHome()).status).toBe(200);
      expect((await trip(dale)).ended_at).toBeNull();
    });

    it('is refused after a later word, after a day, and for what Sam tapped', async () => {
      await samAtCamp();
      await phoneHomeAt(HOUR);
      const id = String((await trip(sam)).phone_said_home?.check_in_id);
      expect((await as(dale, `${path()}/check-ins/${id}`, { method: 'DELETE' })).status).toBe(404);
      go(2 * HOUR);
      const own = await checkIn(sam, 'arrived', { where: { itemId: campId } });
      go(2 * HOUR + MINUTE);
      for (const line of [id, String(own)]) {
        expect((await as(sam, `${path()}/check-ins/${line}`, { method: 'DELETE' })).status).toBe(409);
      }
      await phoneHomeAt(3 * HOUR);
      go(28 * HOUR);
      await as(sam, '/api/me');
      expect((await notHome()).status).toBe(409);
    });
  });
});

/**
 * Notifications on phones: turning a browser on and off, and who on a trip gets which one. They go to memory
 * (`memoryPusher`), as the emails do; nothing leaves this process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerSavedResponse, MeResponse, NotificationsResponse } from '../../src/http/rpc.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { noticeTexts } from '../../src/infra/push/notice-texts.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { authApp, cookiesFrom, PASSWORD, signedInUser, type AuthApp } from '../helpers/auth.js';
import { memoryPusher, subscription, vapidEnv } from '../helpers/push.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-27T19:48:00Z');
const URL = '/api/me/notifications';

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('notifications on phones', () => {
  const pusher = memoryPusher();
  const logger = createLogger('error');
  const vapid = vapidEnv();
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let eve: Person;

  const as = (who: Pick<Person, 'cookie'>, url: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(url, { ...init, cookie: who.cookie });
  const turnOn = async (who: Pick<Person, 'cookie'>, name: string) => {
    const res = await as(who, `${URL}/device`, { method: 'PUT', json: subscription(name) });
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as NotificationsResponse;
  };
  const isOn = async (who: Pick<Person, 'cookie'>) =>
    ((await (await as(who, '/api/me')).json()) as MeResponse).user?.push?.on;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: START });
    ctx = authApp(vapid, { pusher });
    const people = [];
    for (const name of ['sam', 'dale', 'eve']) {
      people.push(await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' }));
    }
    [sam, dale, eve] = people as [Person, Person, Person];
    for (const friend of [dale, eve]) {
      await ctx.stores.friends.request(sam.userId, friend.userId);
      await ctx.stores.friends.accept(friend.userId, sam.userId);
    }
  });
  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });
  beforeEach(() => {
    pusher.answer = () => Promise.resolve('sent');
    pusher.sent.length = 0;
  });

  describe('turning a browser on and off', () => {
    it('gives the site’s key, turns this browser on, and off again', async () => {
      const me = (await (await as(sam, '/api/me')).json()) as MeResponse;
      expect(me.user?.push).toEqual({ key: vapid.VAPID_PUBLIC_KEY, on: false });
      expect(await (await as(sam, URL)).json()).toEqual({ on_since: null, check_ins: true });

      expect(await turnOn(sam, 'sam-phone')).toEqual({ on_since: new Date().toISOString(), check_ins: true });
      expect(await isOn(sam)).toBe(true);
      const res = await as(sam, URL);
      expect(res.headers.get('cache-control')).toBe('no-store');
      // Its address is as good as a way to write to that phone.
      expect(await res.text()).not.toContain('sam-phone');

      expect((await as(sam, `${URL}/device`, { method: 'DELETE' })).status).toBe(200);
      expect(await isOn(sam)).toBe(false);
    });

    it('takes only the push services of browsers, so that nobody can make this server call another address', async () => {
      const put = async (json: object) => (await as(sam, `${URL}/device`, { method: 'PUT', json })).status;
      for (const host of [
        'web.push.apple.com',
        'updates.push.services.mozilla.com',
        'db5p.notify.windows.com',
        'fcm.googleapis.com',
      ]) {
        expect(await put(subscription('x', host)), host).toBe(200);
      }
      const good = subscription('x');
      for (const endpoint of [
        'http://fcm.googleapis.com/x',
        'https://fcm.googleapis.com:8443/x',
        'https://me@fcm.googleapis.com/x',
        'https://fcm.googleapis.com.example.org/x',
        'https://example.org/fcm.googleapis.com',
        'https://evilpush.apple.com/x',
        'https://127.0.0.1/x',
        'https://localhost/x',
        'not an address',
      ]) {
        expect(await put({ ...good, endpoint }), endpoint).toBe(400);
      }
      expect(await put({ ...good, keys: { ...good.keys, auth: 'short' } })).toBe(400);
      expect(await put({ ...good, keys: { ...good.keys, p256dh: '../../x' } })).toBe(400);
      await as(sam, `${URL}/device`, { method: 'DELETE' });
    });

    it('goes with the sign-in: signing out turns that browser off, and only that one', async () => {
      const signIn = await ctx.request('/api/auth/sign-in/email', { json: { email: sam.email, password: PASSWORD } });
      const tablet = { cookie: cookiesFrom(signIn) };
      await turnOn(sam, 'phone');
      await turnOn(tablet, 'tablet');
      expect((await as(tablet, '/api/auth/sign-out', { json: {} })).status).toBe(200);
      expect(await isOn(sam)).toBe(true);
      const { devices } = ctx.stores;
      await as(sam, `${URL}/test`, { method: 'POST' });
      expect(pusher.sent.map((s) => s.to)).toEqual(['phone']);

      // Someone else signs in on the same browser: it is theirs from then on.
      await as(dale, `${URL}/device`, { method: 'PUT', json: subscription('phone') });
      expect(await isOn(sam)).toBe(false);
      expect(await isOn(dale)).toBe(true);
      await as(dale, `${URL}/device`, { method: 'DELETE' });
      expect(await devices.choices(dale.userId)).toEqual({ checkIns: true });
    });

    it('sends a test to this browser, and turns it off when it takes no more', async () => {
      expect((await as(sam, `${URL}/test`, { method: 'POST' })).status).toBe(409);
      await turnOn(sam, 'phone');
      expect((await as(sam, `${URL}/test`, { method: 'POST' })).status).toBe(200);
      expect(pusher.sent[0]?.message.title).toBe('Notifications work');
      pusher.answer = () => Promise.reject(new Error('down'));
      expect((await as(sam, `${URL}/test`, { method: 'POST' })).status).toBe(502);
      expect(await isOn(sam)).toBe(true);
      pusher.answer = () => Promise.resolve('gone');
      expect((await as(sam, `${URL}/test`, { method: 'POST' })).status).toBe(409);
      expect(await isOn(sam)).toBe(false);
      // The one of the test before counts too.
      expect((await as(sam, `${URL}/test`, { method: 'POST' })).status).toBe(429);
    });

    it('needs a sign-in, and doesn’t exist without keys', async () => {
      expect((await ctx.request(URL)).status).toBe(401);
      expect((await ctx.request(`${URL}/device`, { method: 'PUT', json: subscription('x') })).status).toBe(401);
      const without = authApp({}, {}, ctx.database);
      const res = await without.request(URL, { cookie: sam.cookie });
      expect(res.status).toBe(404);
      const me = (await (await without.request('/api/me', { cookie: sam.cookie })).json()) as MeResponse;
      expect(me.user).toMatchObject({ push: null });
    });
  });

  describe('on a trip', () => {
    /** 6:30 PM on the first day. */
    const DUE = 3 * HOUR + 42 * MINUTE;
    let sender: OutboxSender;
    let start = 0;
    let day = 1;
    let tripId = 0;
    let campId = 0;
    let standId = 0;
    let sent = 0;

    const at = (ms: number) => new Date(start + ms).toISOString();
    const go = (ms: number) => vi.setSystemTime(start + ms);
    const makeSender = (push = true) => {
      if (!ctx.config.auth) throw new Error('auth config missing');
      const links = noticeLinks(ctx.config.auth);
      return outboxSender({
        outbox: ctx.stores.outbox,
        mailer: ctx.mailer,
        write: (facts, now) => tripNoticeEmail(facts, links, now),
        push: push ? { pusher, write: noticeTexts(ctx.config.auth), devices: ctx.stores.devices } : null,
        logger,
      });
    };
    const checkIn = (
      who: Person,
      what: 'arrived' | 'leaving' | 'home',
      itemId: number | null = null,
      backBy: string | null = null,
      byWhen = new Date().toISOString(),
    ) =>
      ctx.stores.trips.checkIn(tripId, who.userId, {
        clientId: `push-client-${String(++sent)}`,
        what,
        where: itemId === null ? null : { itemId },
        at: byWhen,
        sentAt: null,
        backBy,
        vehicle: null,
        note: '',
        phone: null,
      });
    /** Takes what is due at this time and sends it: who gets which notification, and which email. */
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
    const message = (to: string) => {
      const found = pusher.sent.find((s) => s.to === to)?.message;
      if (!found) throw new Error(`nothing for ${to}`);
      return found;
    };
    const sessionOf = async (who: Person) =>
      (await ctx.auth.getSession(new Headers({ Cookie: who.cookie })))?.sessionId ?? '';
    /** Not by the page, whose limits count in real time. */
    const phone = async (who: Person, name: string) => {
      const { endpoint, keys } = subscription(name);
      await ctx.stores.devices.add(who.userId, await sessionOf(who), { endpoint, ...keys });
    };
    const eveFollows = async () => {
      const res = await as(sam, `/api/trips/${String(tripId)}/followers`, { json: { user_id: eve.userId } });
      expect(res.status, await res.clone().text()).toBe(200);
      await passAt(1_000);
    };

    beforeEach(async () => {
      if (tripId !== 0) {
        // Everyone home and the last test's trip gone, so that nothing of it is due in this one.
        vi.setSystemTime(Date.now() + HOUR);
        for (const who of [sam, dale]) await checkIn(who, 'home');
        await ctx.stores.trips.remove(tripId, dale.userId);
      }
      start = START + day++ * DAY;
      go(0);
      vi.restoreAllMocks();
      sender = makeSender();
      const today = at(0).slice(0, 10);
      const { trips, devices } = ctx.stores;
      for (const who of [sam, dale, eve]) {
        await devices.removeOfSession(await sessionOf(who));
        await devices.setChoices(who.userId, { checkIns: true });
      }
      await phone(sam, 'sam');
      await phone(dale, 'dale');
      const plan = { name: 'Bucks at Dale’s place', from: today, to: at(DAY).slice(0, 10), hunts: [], note: '' };
      ({ id: tripId } = await trips.create(dale.userId, { ...plan, invite: [sam.userId] }, today));
      await trips.setMe(tripId, sam.userId, { status: 'going', phone: '+14045550142', tag: 'ABC 1234' });
      const pin = { people: [], note: '', days: null, audience: 'everyone', seenBy: 'trip' } as const;
      const spot = { lat: 30.9411, lon: -84.8722, radiusM: null, publicLandId: null, county: 'Seminole' };
      campId = await trips.addItem(tripId, dale.userId, { ...pin, kind: 'tent', name: 'Camp, site 14', spot });
      standId = await trips.addItem(tripId, dale.userId, { ...pin, kind: 'spot', name: 'Creek side', spot });
    });

    it('tells the others’ phones of every check-in, in place of the email', async () => {
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(MINUTE)).toEqual({ phones: ['dale: sam has arrived at Camp, site 14'], emails: [] });
      expect(message('dale')).toMatchObject({
        body: 'Expected by 6:30 PM · Bucks at Dale’s place',
        path: `/trips/${String(tripId)}`,
        question: null,
        urgent: false,
      });
      // Never worth an email.
      await checkIn(sam, 'leaving', standId, at(DUE));
      expect((await passAt(2 * MINUTE)).phones).toEqual(['dale: sam is on the way']);
      await checkIn(sam, 'arrived', standId, at(DUE));
      expect((await passAt(3 * MINUTE)).phones).toEqual(['dale: sam has arrived at Creek side']);
      // The same one again says nothing new, and Dale can switch them off.
      await ctx.stores.devices.setChoices(dale.userId, { checkIns: false });
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(4 * MINUTE)).toEqual({ phones: [], emails: [] });
    });

    it('emails about check-ins again once the phone is off', async () => {
      await ctx.stores.devices.removeOfSession(await sessionOf(dale));
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(MINUTE)).toEqual({ phones: [], emails: ['dale: sam has arrived at Camp, site 14'] });
    });

    it('asks on the phone with a button that answers, and tells the others at 3 hours both ways', async () => {
      await checkIn(sam, 'arrived', standId, at(DUE));
      await passAt(MINUTE);
      expect(await passAt(DUE)).toEqual({
        phones: ['sam: Are you back at Camp, site 14?'],
        emails: ['sam: Are you back?'],
      });
      expect(message('sam')).toMatchObject({
        body: 'You said 6:30 PM. Tap to check in.',
        urgent: true,
        question: {
          buttons: [
            { answer: 'back', label: 'I’m back' },
            { answer: 'later', label: '1 more hour' },
          ],
        },
      });
      expect((await passAt(DUE + HOUR)).phones).toEqual(['sam: You’re overdue. Are you OK?']);
      expect(message('sam').body).toBe('Check in, or we tell the others at 9:30 PM.');
      expect(await passAt(DUE + 3 * HOUR)).toEqual({
        phones: ['dale: sam is 3 hours overdue', 'sam: You’re 3 hours overdue. Are you OK?'],
        emails: ['dale: sam is 3 hours overdue', 'sam: You’re 3 hours overdue. Are you OK?'],
      });
      const late = message('dale');
      expect(late.body).toMatch(/^Can you check on sam\? Last heard from at Creek side at \d+:\d\d PM\.$/);
      // On a locked screen: no number, no tag, no coordinates.
      expect(JSON.stringify(late)).not.toMatch(/555|ABC|30\.9|-84/);
      // The newest word about someone takes the place of the last one.
      expect(late.tag).toBe(`trip-${String(tripId)}-${sam.userId}`);

      const key = message('sam').question?.key ?? '';
      const now = DUE + 3 * HOUR + MINUTE;
      go(now);
      const res = await ctx.request('/api/answers', {
        json: { key, client_id: 'from-a-button', answer: 'later', at: at(now) },
      });
      expect(res.status, await res.clone().text()).toBe(200);
      expect(((await res.json()) as AnswerSavedResponse).back_by).toBe(at(now + HOUR));
      expect(await passAt(now + MINUTE)).toEqual({ phones: ['dale: sam is OK'], emails: ['dale: sam is OK'] });
      expect(message('dale').urgent).toBe(true);
    });

    it('tells someone that they were marked home, also when check-ins are off', async () => {
      await ctx.stores.devices.setChoices(sam.userId, { checkIns: false });
      await checkIn(sam, 'arrived', campId);
      await passAt(MINUTE);
      const res = await as(dale, `/api/trips/${String(tripId)}/people/${sam.userId}/heard`, {
        json: { client_id: 'marked-by-dale', how: 'home' },
      });
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await passAt(2 * MINUTE)).toEqual({
        phones: ['sam: dale says you’re home safe'],
        emails: ['sam: dale says you’re home safe'],
      });
    });

    it('sends a friend who follows to their own phone, never the member’s, and not the trip’s name', async () => {
      await phone(eve, 'eve');
      await eveFollows();
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(MINUTE)).toEqual({
        phones: ['dale: sam has arrived at Camp, site 14', 'eve: sam has arrived at Camp, site 14'],
        emails: [],
      });
      expect(message('eve').body).toBe('Expected by 6:30 PM');
      expect(JSON.stringify(message('eve'))).not.toMatch(/Bucks|dale/i);

      // Stopping the emails leaves the phone.
      const { followers } = (await ctx.stores.trips.get(tripId, sam.userId)) ?? {};
      await ctx.stores.followers.stopEmails(followers?.[0]?.id ?? 0, new Date());
      await passAt(DUE);
      await passAt(DUE + HOUR);
      const told = await passAt(DUE + 3 * HOUR);
      expect(told.phones).toContain('eve: sam is 3 hours overdue');
      expect(told.emails).not.toContain('eve: sam is 3 hours overdue');
      await checkIn(sam, 'home');
      expect((await passAt(DUE + 3 * HOUR + MINUTE)).phones).toEqual([
        'dale: sam is home safe',
        'eve: sam is home safe',
      ]);
    });

    it('emails instead when the phone turns out to be gone, and tries again when its service is down', async () => {
      pusher.answer = () => Promise.resolve('gone');
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(MINUTE)).toEqual({ phones: [], emails: ['dale: sam has arrived at Camp, site 14'] });
      expect(await isOn(dale)).toBe(false);

      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
      const secret = 'https://fcm.googleapis.com/fcm/send/sam';
      pusher.answer = () => Promise.reject(Object.assign(new Error(secret), { statusCode: 503, endpoint: secret }));
      expect((await passAt(DUE)).phones).toEqual([]);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0]?.[1]).toMatchObject({ channel: 'push', statusCode: 503, tries: 1 });
      expect(JSON.stringify(warn.mock.calls)).not.toContain('fcm');
      pusher.answer = () => Promise.resolve('sent');
      expect(await passAt(DUE + 2 * MINUTE)).toEqual({ phones: ['sam: Are you back at Camp, site 14?'], emails: [] });
    });

    it('sends only emails while the server has no keys, whatever was turned on before', async () => {
      sender = makeSender(false);
      await checkIn(sam, 'arrived', campId, at(DUE));
      expect(await passAt(MINUTE)).toEqual({ phones: [], emails: ['dale: sam has arrived at Camp, site 14'] });
      expect(await passAt(DUE)).toEqual({ phones: [], emails: ['sam: Are you back?'] });
    });

    it('says when the phone had no signal, and drops what is no longer the latest word', async () => {
      await checkIn(sam, 'arrived', standId, at(DUE));
      await passAt(MINUTE);
      go(HOUR);
      await checkIn(sam, 'arrived', campId, null, at(20 * MINUTE));
      expect((await passAt(HOUR + MINUTE)).phones).toEqual(['dale: sam has arrived at Camp, site 14']);
      expect(message('dale').body).toBe('Checked in at 3:08 PM, without signal · Bucks at Dale’s place');
      await checkIn(sam, 'leaving', null, at(DUE));
      go(HOUR + MINUTE + 2_000);
      await checkIn(sam, 'home');
      expect((await passAt(HOUR + 2 * MINUTE)).phones).toEqual(['dale: sam is home safe']);
    });
  });
});

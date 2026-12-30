/**
 * Someone at home follows Sam's trip, by a private link or as a friend: what they can open, say and stop, and the emails
 * they get. Emails go to memory (`memoryMailer`); nothing leaves this process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '../../src/domain/mail.js';
import type {
  FollowHeardResponse,
  FollowResponse,
  TripChangesResponse,
  TripDto,
  TripFollowerAddedResponse,
  TripFollowingResponse,
  TripResponse,
  TripsResponse,
} from '../../src/http/rpc.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { APP_URL, authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { forged } from '../helpers/link-key.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('following a trip from home', () => {
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let eve: Person;
  let sender: OutboxSender;
  let day = 0;
  let start = 0;
  let tripId = 0;
  let campId = 0;
  let hiddenId = 0;
  let sent = 0;

  const at = (ms: number) => new Date(start + ms).toISOString();
  /** 6:30 PM; the others are told at 9:30 PM. */
  const DUE = 3 * HOUR + 42 * MINUTE;
  const go = (ms: number) => vi.setSystemTime(start + ms);
  const path = () => `/api/trips/${String(tripId)}`;
  const as = (who: Person, url: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(url, { ...init, cookie: who.cookie });
  const trip = async (who: Person): Promise<TripDto> => {
    const body = (await (await as(who, path())).json()) as TripResponse;
    if (!body.trip) throw new Error('no trip');
    return body.trip;
  };
  const log = async (who: Person) =>
    ((await (await as(who, `${path()}/changes?after=0`)).json()) as TripChangesResponse).events;
  const checkIn = (who: Person, what: 'arrived' | 'home', itemId: number | null = null, backBy: string | null = null) =>
    ctx.stores.trips.checkIn(tripId, who.userId, {
      clientId: `client-${String(++sent)}`,
      what,
      where: itemId === null ? null : { itemId },
      at: new Date().toISOString(),
      sentAt: null,
      backBy,
      vehicle: null,
      note: 'a note for the trip',
      phone: null,
    });
  const pass = async (): Promise<MailMessage[]> => {
    const before = ctx.mailer.sent.length;
    for (const id of await ctx.stores.tripDue.waiting(new Date(), 100))
      await ctx.stores.tripDue.takeStep(id, new Date());
    await sender.flush();
    return ctx.mailer.sent.slice(before);
  };
  const passAt = (ms: number) => {
    go(ms);
    return pass();
  };
  const to = (mails: readonly MailMessage[]) => mails.map((m) => `${m.to.split('@')[0] ?? ''}: ${m.subject}`).sort();

  const add = async (json: object, who = sam) => as(who, `${path()}/followers`, { json });
  /** Mom follows Sam; her link's key. */
  const mom = async (email?: string) => {
    const res = await add({ name: 'Mom', ...(email ? { email } : {}) });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()) as TripFollowerAddedResponse;
    const follower = body.trip?.followers.find((f) => f.id === body.follower.id);
    return { id: body.follower.id, key: follower?.key ?? '' };
  };
  /** A request without a sign-in. */
  const send = (url: string, json: object) => ctx.request(`/api/follow${url}`, { json });
  const follow = async (key: string) => ((await (await send('', { key })).json()) as FollowResponse).follow;
  const heard = (key: string, json: object = { how: 'home' }) =>
    send('/heard', { key, client_id: `client-${String(++sent)}`, ...json });
  const told = async () => {
    await checkIn(sam, 'arrived', campId, at(DUE));
    await passAt(DUE);
    await passAt(DUE + HOUR);
    return passAt(DUE + 3 * HOUR);
  };
  const eveFollows = async () => {
    const res = await add({ user_id: eve.userId });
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
      logger: createLogger('error'),
    });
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

  beforeEach(async () => {
    // Everyone home and the last test's trip gone, so that nothing of it is due in this one.
    if (tripId !== 0 && (await ctx.stores.trips.get(tripId, dale.userId))) {
      vi.setSystemTime(Date.now() + MINUTE);
      for (const who of [sam, dale]) await checkIn(who, 'home');
      await ctx.stores.trips.remove(tripId, dale.userId);
    }
    start = Date.parse('2026-12-27T19:48:00Z') + day++ * DAY;
    go(0);
    for (const who of [sam, dale, eve]) await as(who, '/api/me');
    ctx.mailer.sent.length = 0;
    const { trips } = ctx.stores;
    const today = at(0).slice(0, 10);
    const plan = { name: 'Bucks at Dale’s place', from: today, to: at(DAY).slice(0, 10), hunts: [], note: '' };
    ({ id: tripId } = await trips.create(dale.userId, { ...plan, invite: [sam.userId] }, today));
    await trips.setMe(tripId, sam.userId, {
      status: 'going',
      phone: '+14045550142',
      vehicle: 'White Ford F-150',
      tag: 'ABC 1234',
    });
    const pin = { people: [], note: 'ask Dale for the key', days: null } as const;
    const spot = { lat: 30.9411, lon: -84.8722, radiusM: null, publicLandId: null, county: 'Seminole' };
    const camp = { ...pin, kind: 'tent', audience: 'everyone', name: 'Camp, site 14', spot, seenBy: 'trip' } as const;
    campId = await trips.addItem(tripId, dale.userId, camp);
    hiddenId = await trips.addItem(tripId, sam.userId, {
      ...pin,
      kind: 'spot',
      audience: 'one',
      name: 'Honey hole',
      spot: { ...spot, lat: 30.8888 },
      seenBy: 'me',
    });
  });

  it('shows Mom Sam’s part of the trip by the link, without signing in, and nothing of anyone else', async () => {
    await checkIn(sam, 'arrived', campId, at(DUE));
    const { key } = await mom();
    const res = await send('', { key });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect((JSON.parse(text) as FollowResponse).follow).toMatchObject({
      person: 'sam',
      you: 'Mom',
      status: { state: 'arrived', place: { name: 'Camp, site 14' }, back_by: at(DUE) },
      contact: { phone: '+14045550142', vehicle: 'White Ford F-150', tag: 'ABC 1234' },
      counties: ['Seminole'],
      private_areas: [null],
      events: [{ kind: 'arrived', text: 'sam has arrived at Camp, site 14. Back by 6:30 PM.' }],
      can_say_heard: false,
      gets_notices: false,
    });
    for (const secret of ['dale', 'Dale', 'Bucks', 'Honey hole', '30.8888', 'note', sam.userId]) {
      expect(text, secret).not.toContain(secret);
    }
    // Only Sam hears that anyone follows.
    expect((await trip(sam)).followers).toMatchObject([{ name: 'Mom', friend: null, email: null, key }]);
    expect((await trip(dale)).followers).toEqual([]);
  });

  it('marks the page opened when Mom opens it, not when Sam looks at it', async () => {
    const { key } = await mom();
    const opened = async () => (await trip(sam)).followers[0]?.opened_at;
    expect((await ctx.request('/api/follow', { json: { key }, cookie: sam.cookie })).status).toBe(200);
    expect(await opened()).toBeNull();
    const before = (await trip(sam)).rev;
    await follow(key);
    expect(await opened()).toBe(at(0));
    // Sam's open page looks again; Mom's next look changes nothing.
    expect((await trip(sam)).rev).toBe(before + 1);
    go(MINUTE);
    await follow(key);
    expect(await opened()).toBe(at(0));
    expect((await trip(sam)).rev).toBe(before + 1);
  });

  it('answers a wrong key, one for something else and one turned off the same way', async () => {
    const { id, key } = await mom('mom@example.org');
    const [mail] = await pass();
    const stop = /\/t\/stop#(\S+)/.exec(mail?.text ?? '')?.[1] ?? '';
    expect(stop).not.toBe('');
    // Dale is on the trip, but the link isn't theirs to turn off.
    expect((await as(dale, `${path()}/followers/${String(id)}`, { method: 'DELETE' })).status).toBe(404);
    expect((await send('', { key })).status).toBe(200);
    expect((await as(sam, `${path()}/followers/${String(id)}`, { method: 'DELETE' })).status).toBe(200);
    const answers = new Set<string>();
    for (const bad of [key, stop, 'x', `999999.${'a'.repeat(43)}`, forged(key)]) {
      const res = await send('', { key: bad });
      expect(res.status).toBe(404);
      answers.add(((await res.json()) as { error: { message: string } }).error.message);
    }
    expect([...answers]).toEqual(['This link has stopped working']);
    expect((await trip(sam)).followers).toEqual([]);
  });

  it('emails Mom when asked to, at camp, home and overdue, each with a way to stop it', async () => {
    await mom('Mom@Example.org');
    const first = await pass();
    expect(to(first)).toEqual(['mom: Follow sam’s trip']);
    expect(first[0]?.text).toMatch(/sam is going on a trip from \w+, Dec \d+ to \w+, \w+ \d+, and asked us to email/);
    expect(first[0]?.text).toContain('sam asked us to email you about this trip.');
    expect(await pass()).toEqual([]);

    await checkIn(sam, 'arrived', campId, at(DUE));
    const arrived = (await passAt(MINUTE)).filter((m) => m.to === 'mom@example.org');
    expect(to(arrived)).toEqual(['mom: sam has arrived at Camp, site 14']);
    expect(arrived[0]?.text).toContain('We’ll email you again when sam heads home, gets home, or is overdue.');

    // Sam is told who hears next, as they would be.
    const asked = await passAt(DUE);
    expect(to(asked)).toEqual(['sam: Are you back?']);
    expect(asked[0]?.text).toContain('At 9:30 PM we tell dale and Mom.');
    await passAt(DUE + HOUR);
    const late = await passAt(DUE + 3 * HOUR);
    expect(to(late)).toEqual([
      'dale: sam is 3 hours overdue',
      'mom: sam is 3 hours overdue',
      'sam: You’re 3 hours overdue. Are you OK?',
    ]);
    const mail = late.find((m) => m.to.startsWith('mom'));
    expect(mail?.text).toContain('Call or text sam first: (404) 555-0142.');
    expect(mail?.text).toContain('call 911 and say it’s for Seminole County, Georgia.');

    go(DUE + 4 * HOUR);
    await checkIn(sam, 'home');
    const safe = (await passAt(DUE + 4 * HOUR + MINUTE)).filter((m) => m.to.startsWith('mom'));
    expect(to(safe)).toEqual(['mom: sam is home safe']);
    expect(safe[0]?.text).toContain('That’s the last email about this trip, unless sam checks in again.');

    for (const m of ctx.mailer.sent.filter((x) => x.to === 'mom@example.org')) {
      expect(`${m.subject}${m.text}${m.html}`).not.toMatch(/30\.9|84\.8|ABC 1234|dale|Dale|Bucks/);
      expect(m.text).toMatch(/\/t#\d+\.[\w-]{43}/);
      expect(m.text).toMatch(/Stop these emails: http\S+\/t\/stop#/);
      expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    }
  });

  it('stops the emails from the page and from a mail program, and leaves the link working', async () => {
    const { key } = await mom('mom@example.org');
    const [mail] = await pass();
    const url = /<(.+)>/.exec(mail?.headers?.['List-Unsubscribe'] ?? '')?.[1] ?? '';
    expect(url.startsWith(`${APP_URL}/api/follow/unsubscribe?key=`)).toBe(true);
    const address = url.slice(APP_URL.length);

    // Opening it only leads to the page with the button.
    const opened = await ctx.request(address);
    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toMatch(/^\/t\/stop#\d+\.[\w-]{43}$/);
    expect((await trip(sam)).followers[0]?.emails_stopped).toBe(false);

    // As a mail program posts it: a form, from nowhere.
    const post = (path: string) =>
      ctx.app.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      });
    expect((await post(`/api/follow/unsubscribe?key=${key}`)).status).toBe(404);
    expect((await post(address)).status).toBe(200);
    expect((await post(address)).status).toBe(200);
    expect((await trip(sam)).followers[0]?.emails_stopped).toBe(true);
    expect((await send('/stop', { key: address.split('key=')[1] ?? '' })).status).toBe(200);

    expect(to(await told())).toEqual(['dale: sam is 3 hours overdue', 'sam: You’re 3 hours overdue. Are you OK?']);
    expect((await follow(key)).status?.late?.told_at).not.toBeNull();
  });

  it('lets Mom say they heard from Sam once told, tells Sam, and takes it back', async () => {
    const { key } = await mom('mom@example.org');
    await checkIn(sam, 'arrived', campId, at(DUE));
    await passAt(DUE);
    expect((await heard(key)).status).toBe(409);
    await passAt(DUE + HOUR);
    await passAt(DUE + 3 * HOUR);
    expect((await follow(key)).can_say_heard).toBe(true);

    go(DUE + 4 * HOUR);
    const said = (await (await heard(key, { how: 'out', back_by: at(DUE + 5 * HOUR) })).json()) as FollowHeardResponse;
    expect(said.follow).toMatchObject({ can_say_heard: false, status: { late: null, heard: { name: 'Mom' } } });
    expect((await log(dale)).at(-1)).toMatchObject({ by: null, text: 'Mom says sam is OK. Back by 11:30 PM.' });
    // Not anyone else's to take back.
    expect((await as(sam, `${path()}/check-ins/${String(said.check_in.id)}`, { method: 'DELETE' })).status).toBe(404);
    const undone = (await (await send('/undo', { key, check_in_id: said.check_in.id })).json()) as FollowResponse;
    expect(undone.follow.can_say_heard).toBe(true);
    expect(await passAt(DUE + 4 * HOUR + MINUTE)).toEqual([]);

    const once = { how: 'home', client_id: 'client-mom-1' };
    const ids = [];
    for (let n = 0; n < 2; n++) ids.push(((await (await heard(key, once)).json()) as FollowHeardResponse).check_in.id);
    expect(ids[0]).toBe(ids[1]);
    // Mom said so, and knows.
    const mails = await passAt(DUE + 4 * HOUR + 2 * MINUTE);
    expect(to(mails)).toEqual(['dale: sam is home safe', 'sam: Mom says you’re home safe']);
    expect((await heard(key)).status).toBe(409);
  });

  it('keeps what Mom said once the link is off, without the name', async () => {
    const { id, key } = await mom();
    await told();
    expect((await heard(key, { how: 'out' })).status).toBe(200);
    await ctx.stores.followers.remove(tripId, sam.userId, id);
    expect((await log(dale)).at(-1)?.text).toBe('Someone following from home says sam is OK.');
  });

  it('shows a friend the same page at the trip, in their list, and by email', async () => {
    expect((await as(eve, `${path()}/following`)).status).toBe(404);
    const id = await eveFollows();
    expect(to(await pass())).toEqual(['eve: Follow sam’s trip']);
    const list = (await (await as(eve, '/api/trips')).json()) as TripsResponse;
    expect(list.following).toMatchObject([{ trip_id: tripId, person: { name: 'sam' }, home: false, overdue: false }]);
    expect((await as(eve, path())).status).toBe(404);
    const page = (await (await as(eve, `${path()}/following`)).json()) as TripFollowingResponse;
    expect(page.following).toMatchObject([{ id, person: 'sam', you: 'eve' }]);
    expect((await trip(sam)).followers).toMatchObject([
      { name: 'eve', friend: { id: eve.userId }, key: null, opened_at: at(0) },
    ]);

    expect(to(await told())).toContain('eve: sam is 3 hours overdue');
    const url = `${path()}/following/${String(id)}/heard`;
    // Only the follower's own.
    expect((await as(dale, url, { json: { client_id: 'client-eve-0', how: 'home' } })).status).toBe(404);
    const said = await as(eve, url, { json: { client_id: 'client-eve-1', how: 'home' } });
    const { check_in, follow: after } = (await said.json()) as FollowHeardResponse;
    expect(after.status?.state).toBe('home');
    expect((await log(dale)).at(-1)?.text).toBe('eve says sam is home safe.');
    expect((await as(eve, `${url}/${String(check_in.id)}`, { method: 'DELETE' })).status).toBe(200);

    expect((await as(eve, `${path()}/following/${String(id)}`, { method: 'DELETE' })).status).toBe(200);
    expect((await as(eve, `${path()}/following`)).status).toBe(404);
  });

  it('ends for a friend who isn’t one any more, and for one who comes along', async () => {
    await eveFollows();
    await ctx.stores.friends.remove(eve.userId, sam.userId);
    expect((await as(eve, `${path()}/following`)).status).toBe(404);
    expect((await trip(sam)).followers).toEqual([]);
    expect(await pass()).toEqual([]);
    await ctx.stores.friends.request(sam.userId, eve.userId);
    await ctx.stores.friends.accept(eve.userId, sam.userId);
    expect((await as(eve, `${path()}/following`)).status).toBe(200);

    await ctx.stores.friends.request(dale.userId, eve.userId);
    await ctx.stores.friends.accept(eve.userId, dale.userId);
    await ctx.stores.trips.invite(tripId, dale.userId, [eve.userId]);
    await ctx.stores.trips.setMe(tripId, eve.userId, { status: 'going' });
    expect((await as(eve, `${path()}/following`)).status).toBe(404);
    expect((await add({ user_id: eve.userId })).status).toBe(409);
    await ctx.stores.trips.setMe(tripId, eve.userId, { status: 'left' });
  });

  it('refuses strangers, doubles, an eleventh follower and a sixth address in a day', async () => {
    const eleven = Array.from({ length: 11 }, (_, n) => `Aunt ${String(n)}`);
    expect((await add({ name: 'Mom' }, eve)).status).toBe(404);
    expect((await add({ user_id: 'nobody' })).status).toBe(400);
    await mom('mom@example.org');
    expect((await add({ name: 'Mother', email: 'MOM@example.org' })).status).toBe(409);
    for (let n = 0; n < 3; n++) expect((await add({ name: 'Aunt', email: `aunt${String(n)}@a.org` })).status).toBe(200);
    const sixth = await add({ name: 'Uncle', email: 'uncle@example.org' });
    expect(sixth.status).toBe(429);
    expect(await sixth.text()).toContain('5 email addresses a day');
    const statuses = [];
    for (const name of eleven)
      statuses.push(
        await ctx.stores.followers.add(tripId, sam.userId, { label: name, email: null }).then(
          () => 200,
          () => 409,
        ),
      );
    expect(statuses.filter((s) => s === 200)).toHaveLength(6);
  });

  it('goes with whoever leaves the trip', async () => {
    const { key } = await mom('mom@example.org');
    await ctx.stores.trips.setMe(tripId, sam.userId, { status: 'left' });
    expect((await send('', { key })).status).toBe(404);
    expect(await pass()).toEqual([]);
    await ctx.stores.trips.invite(tripId, dale.userId, [sam.userId]);
    await ctx.stores.trips.setMe(tripId, sam.userId, { status: 'going' });
    expect((await trip(sam)).followers).toEqual([]);
  });

  it('never names the plan Sam keeps to themself, also when they check in there', async () => {
    const { key } = await mom('mom@example.org');
    await checkIn(sam, 'arrived', hiddenId, at(DUE));
    expect((await follow(key)).status?.place).toMatchObject({ kind: 'private', name: null });
    await passAt(DUE);
    await passAt(DUE + HOUR);
    await passAt(DUE + 3 * HOUR);
    const mail = ctx.mailer.sent.filter((m) => m.to.startsWith('mom')).at(-1);
    expect(mail?.text).toContain('Last heard from at a private spot');
    expect(mail?.text).not.toContain('Honey hole');
  });

  // Last: a week on, nobody is signed in any more.
  it('works until a week after everyone is home, and then the name and address go', async () => {
    const { key } = await mom('mom@example.org');
    go(HOUR);
    for (const who of [sam, dale]) await checkIn(who, 'home');
    const home = Date.now();
    expect(await follow(key)).toMatchObject({ status: { state: 'home' }, contact: null });
    const { outbox } = ctx.stores;
    expect((await outbox.clearOldTrips(new Date(home + 6 * DAY))).followers).toBe(0);
    vi.setSystemTime(home + 7 * DAY);
    expect((await send('', { key })).status).toBe(404);
    // Of this trip, and of the one of the test before.
    expect((await outbox.clearOldTrips(new Date())).followers).toBeGreaterThan(0);
    expect(await ctx.stores.trips.get(tripId, sam.userId)).toMatchObject({ followers: [] });
  });
});

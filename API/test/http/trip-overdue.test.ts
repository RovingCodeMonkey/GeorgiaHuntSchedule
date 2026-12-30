/**
 * Someone misses their time, from the first question to the all-clear, as each person on the trip gets it: the page, the
 * log and the emails. Emails go to memory (`memoryMailer`); nothing leaves this process.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '../../src/domain/mail.js';
import type {
  AnswerQuestionResponse,
  AnswerSavedResponse,
  MeResponse,
  TripChangesResponse,
  TripCheckInResponse,
  TripDto,
  TripResponse,
} from '../../src/http/rpc.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { forged } from '../helpers/link-key.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('someone on a trip is overdue', () => {
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let marcus: Person;
  let eve: Person;
  let sender: OutboxSender;
  let failing: Error | null = null;
  const logged: unknown[] = [];

  let day = 0;
  /** 2:48 PM in Georgia on the test's own day. */
  let start = 0;
  let tripId = 0;
  let campId = 0;
  let standId = 0;
  let sent = 0;

  const at = (ms: number) => new Date(start + ms).toISOString();
  /** 6:30 PM. */
  const due = () => at(3 * HOUR + 42 * MINUTE);
  const go = (ms: number) => vi.setSystemTime(start + ms);
  const path = () => `/api/trips/${String(tripId)}`;
  const as = (who: Person, url: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(url, { ...init, cookie: who.cookie });
  const trip = async (who: Person): Promise<TripDto> => {
    const body = (await (await as(who, path())).json()) as TripResponse;
    if (!body.trip) throw new Error('no trip');
    return body.trip;
  };
  const seen = async (who: Person, of: Person) => (await trip(who)).now.find((s) => s.user_id === of.userId);
  const log = async (who: Person) =>
    ((await (await as(who, `${path()}/changes?after=0`)).json()) as TripChangesResponse).events;
  const checkIn = async (who: Person, json: object) => {
    const res = await as(who, `${path()}/check-ins`, {
      json: { client_id: `client-${String(++sent)}`, at: new Date().toISOString(), ...json },
    });
    expect(res.status, await res.clone().text()).toBe(200);
    return ((await res.json()) as TripCheckInResponse).check_in.id;
  };
  const answer = (who: Person, what: string, json: object = {}) =>
    as(who, `${path()}/due`, {
      json: { client_id: `client-${String(++sent)}`, answer: what, at: new Date().toISOString(), ...json },
    });
  const heard = (who: Person, of: Person, json: object) =>
    as(who, `${path()}/people/${of.userId}/heard`, { json: { client_id: `client-${String(++sent)}`, ...json } });

  const marcusWantsEmails = (emailNotices: boolean) =>
    ctx.stores.friends.setProfile(marcus.userId, {
      phone: null,
      findableByName: false,
      shareMarks: false,
      emailNotices,
      allowNearbyAsks: false,
      receiveNearbyAsks: false,
    });

  /** One pass of the timer, and the emails it sends. */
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
  const keyIn = (mail: MailMessage | undefined) => /\/t\/answer#(\S+)/.exec(mail?.text ?? '')?.[1] ?? '';

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T19:48:00Z') });
    ctx = authApp();
    if (!ctx.config.auth) throw new Error('auth config missing');
    const links = noticeLinks(ctx.config.auth);
    const logger = createLogger('error');
    for (const level of ['warn', 'error'] as const) {
      vi.spyOn(logger, level).mockImplementation((...args) => void logged.push(args));
    }
    sender = outboxSender({
      outbox: ctx.stores.outbox,
      mailer: { send: (m) => (failing ? Promise.reject(failing) : ctx.mailer.send(m)) },
      write: (facts, now) => tripNoticeEmail(facts, links, now),
      logger,
    });
    const people = [];
    for (const name of ['sam', 'dale', 'marcus', 'eve']) {
      people.push(await signedInUser(ctx, { email: `${name}@example.org`, role: 'user' }));
    }
    [sam, dale, marcus, eve] = people as [Person, Person, Person, Person];
    for (const friend of [sam, marcus]) {
      await ctx.stores.friends.request(dale.userId, friend.userId);
      await ctx.stores.friends.accept(friend.userId, dale.userId);
    }
  });
  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
  });

  beforeEach(async () => {
    start = Date.parse('2026-12-27T19:48:00Z') + day++ * DAY;
    go(0);
    // A request a day keeps them signed in.
    for (const who of [sam, dale, marcus, eve]) await as(who, '/api/me');
    await marcusWantsEmails(true);
    const today = at(0).slice(0, 10);
    const { trips } = ctx.stores;
    const invite = [sam.userId, marcus.userId];
    const plan = { name: 'Seminole', from: today, to: at(DAY).slice(0, 10), hunts: [], invite, note: '' };
    ({ id: tripId } = await trips.create(dale.userId, plan, today));
    for (const who of invite) await trips.setMe(tripId, who, { status: 'going' });
    const pin = { people: [], seenBy: 'trip', note: '', days: null } as const;
    const spot = { lat: 30.9411, lon: -84.8722, radiusM: null, publicLandId: null, county: 'Seminole' };
    campId = await trips.addItem(tripId, dale.userId, {
      ...pin,
      kind: 'tent',
      audience: 'everyone',
      name: 'Camp, site 14',
      spot,
    });
    standId = await trips.addItem(tripId, sam.userId, {
      ...pin,
      kind: 'spot',
      audience: 'one',
      name: 'Food plot stand',
      spot: { ...spot, lat: 30.9522 },
    });
  });
  afterEach(async () => {
    failing = null;
    logged.length = 0;
    // Everyone home, and the trip gone, so that nothing of it is due in the next test. Not by request: the limit on
    // changes counts in real time, for all of these tests together.
    vi.setSystemTime(Date.now() + MINUTE);
    const home = {
      what: 'home',
      where: null,
      sentAt: null,
      backBy: null,
      vehicle: null,
      note: '',
      phone: null,
    } as const;
    for (const who of [sam, dale, marcus]) {
      const clientId = `client-${String(++sent)}`;
      await ctx.stores.trips.checkIn(tripId, who.userId, { ...home, clientId, at: new Date().toISOString() });
    }
    await ctx.stores.trips.remove(tripId, dale.userId);
    ctx.mailer.sent.length = 0;
  });

  /** Sam gives how to be reached, checks in at the stand until 6:30 PM, and the phone sends where it is. */
  const samAtStand = async () => {
    const contact = { phone: '(404) 555-0142', vehicle: 'White Ford F-150', tag: 'ABC 1234' };
    expect((await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'going', ...contact } })).status).toBe(200);
    const id = await checkIn(sam, { what: 'arrived', where: { item_id: standId }, back_by: due() });
    const place = { lat: 30.9533, lon: -84.8744, accuracy_m: 9 };
    const saved = await as(sam, `${path()}/check-ins/${String(id)}/place`, { method: 'PUT', json: place });
    expect(saved.status).toBe(200);
    return id;
  };
  const asked = async () => {
    await samAtStand();
    return passAt(3 * HOUR + 42 * MINUTE);
  };
  const told = async () => {
    await asked();
    await passAt(4 * HOUR + 42 * MINUTE);
    return passAt(6 * HOUR + 42 * MINUTE);
  };

  /** Reads every answer each person can get now. The result says who finds the phone's place, a number or a tag in theirs. */
  const answersNow = async () => {
    const answers: { readonly from: string; readonly text: string }[] = [];
    for (const [name, who] of Object.entries({ sam, dale, marcus, eve })) {
      for (const url of [path(), `${path()}/changes?after=0`, '/api/trips', '/api/me']) {
        const res = await as(who, url);
        answers.push({ from: `${name} ${url.replace(path(), 'trip')}`, text: await res.text() });
      }
    }
    return (secret: string) => answers.filter((a) => a.text.includes(secret)).map((a) => a.from);
  };

  it('asks at the time, again an hour later, and tells the others 2 hours after that', async () => {
    await samAtStand();
    expect(await passAt(3 * HOUR + 41 * MINUTE)).toEqual([]);
    expect((await trip(sam)).question).toBeNull();

    const first = await passAt(3 * HOUR + 42 * MINUTE);
    expect(to(first)).toEqual(['sam: Are you back?']);
    expect(first[0]?.text).toContain('You said you’d be back at Camp, site 14 by 6:30 PM today (Sun, Dec 27)');
    expect(first[0]?.text).toContain('shows you as overdue at 7:30 PM. At 9:30 PM we tell dale and marcus.');
    expect(first[0]?.headers).toEqual({ 'Auto-Submitted': 'auto-generated' });
    expect((await trip(sam)).question).toMatchObject({
      what: 'back',
      place: { name: 'Camp, site 14' },
      step: 1,
      tells_at: at(6 * HOUR + 42 * MINUTE),
      can_say_not_going: false,
    });
    const me = ((await (await as(sam, '/api/me')).json()) as MeResponse).user;
    expect(me?.trip_now?.question).toMatchObject({ what: 'back', place: 'Camp, site 14', step: 1 });
    // The others see nothing yet, not even that Sam was asked.
    expect((await seen(dale, sam))?.late).toBeNull();
    expect((await trip(dale)).question).toBeNull();
    expect((await log(dale)).map((e) => e.kind)).toEqual(['arrived']);
    expect((await log(sam)).map((e) => e.kind)).toEqual(['arrived', 'asked']);
    expect(await pass()).toEqual([]);

    const second = await passAt(4 * HOUR + 42 * MINUTE);
    expect(to(second)).toEqual(['sam: You’re overdue. Are you OK?']);
    expect(await seen(dale, sam)).toMatchObject({ late: { what: 'back', at: due(), told_at: null, search: null } });
    expect((await log(dale)).at(-1)?.text).toBe('sam is overdue. Due at Camp, site 14 by 6:30 PM.');

    const third = await passAt(6 * HOUR + 42 * MINUTE);
    expect(to(third)).toEqual([
      'dale: sam is 3 hours overdue',
      'marcus: sam is 3 hours overdue',
      'sam: You’re 3 hours overdue. Are you OK?',
    ]);
    expect((await seen(marcus, sam))?.late).toMatchObject({
      told_at: at(6 * HOUR + 42 * MINUTE),
      search: {
        phone: { lat: 30.9533, lon: -84.8744, accuracy_m: 9 },
        counties: ['Seminole'],
        contact: { phone: '+14045550142', vehicle: 'White Ford F-150', tag: 'ABC 1234' },
      },
    });
    expect((await log(dale)).at(-1)?.text).toBe('sam is 3 hours overdue. Last heard from at Food plot stand.');
    // It stops there: only a tap ends it.
    expect(await passAt(30 * HOUR)).toEqual([]);
    expect((await seen(marcus, sam))?.late?.told_at).not.toBeNull();
  });

  it('tells the others what they need, and puts no coordinates in any email', async () => {
    await told();
    const mail = ctx.mailer.sent.find((m) => m.to.startsWith('dale'));
    expect(mail?.text).toContain('We asked sam at 6:30 PM and 7:30 PM and got no answer.');
    expect(mail?.text).toContain('Last heard from at Food plot stand at 2:48 PM.');
    expect(mail?.text).toContain('Call or text sam first: (404) 555-0142.');
    expect(mail?.text).toContain('call 911 and say it’s for Seminole County, Georgia. You don’t have to wait to call.');
    expect(mail?.text).toContain(`/trips/${String(tripId)}`);
    for (const m of ctx.mailer.sent) {
      expect(`${m.subject}${m.text}${m.html}`).not.toMatch(/30\.9|84\.8|ABC 1234/);
      expect(m.text).not.toMatch(/\bis at\b/);
    }
  });

  it('shows where the phone was, the number and the tag to the others only, and only while they are told', async () => {
    const secrets = ['30.9533', '84.8744', '4045550142', 'ABC 1234'];
    const nobody = async (step: string) => {
      const whoSees = await answersNow();
      for (const secret of secrets) {
        // Sam's own number and tag come back to Sam alone, to change them.
        const own = secret === '4045550142' || secret === 'ABC 1234' ? ['sam trip'] : [];
        expect(whoSees(secret), `${step}: ${secret}`).toEqual(own);
      }
    };
    await samAtStand();
    await nobody('checked in');
    await passAt(3 * HOUR + 42 * MINUTE);
    await nobody('asked');
    await passAt(4 * HOUR + 42 * MINUTE);
    await nobody('overdue');
    await passAt(6 * HOUR + 42 * MINUTE);
    const whoSees = await answersNow();
    expect(whoSees('30.9533')).toEqual(['dale trip', 'marcus trip']);
    expect(whoSees('ABC 1234')).toEqual(['sam trip', 'dale trip', 'marcus trip']);
    expect((await as(eve, path())).status).toBe(404);
    go(7 * HOUR);
    expect((await answer(sam, 'back')).status).toBe(200);
    await nobody('answered');
  });

  it('sends one all-clear to everyone who was told, once the answer can’t be taken back', async () => {
    await told();
    go(7 * HOUR);
    expect((await answer(sam, 'back')).status).toBe(200);
    expect(await seen(dale, sam)).toMatchObject({ state: 'arrived', place: { name: 'Camp, site 14' }, late: null });
    expect(await pass()).toEqual([]);
    const clear = await passAt(7 * HOUR + 17_000);
    expect(to(clear)).toEqual(['dale: sam is OK', 'marcus: sam is OK']);
    expect(clear[0]?.text).toContain('sam has arrived at Camp, site 14.');
    expect(await passAt(8 * HOUR)).toEqual([]);
  });

  it('puts the alarm back when the answer is taken back, and tells nobody of it', async () => {
    await told();
    go(7 * HOUR);
    const res = (await (await answer(sam, 'back')).json()) as TripCheckInResponse;
    go(7 * HOUR + 5_000);
    const undone = await as(sam, `${path()}/check-ins/${String(res.check_in.id)}`, { method: 'DELETE' });
    expect(undone.status).toBe(200);
    expect((await seen(dale, sam))?.late).toMatchObject({ told_at: at(6 * HOUR + 42 * MINUTE), search: {} });
    expect((await trip(sam)).question?.step).toBe(3);
    expect(await passAt(8 * HOUR)).toEqual([]);
  });

  it('gives an hour more from the tap, and then starts from the top', async () => {
    await asked();
    go(3 * HOUR + 50 * MINUTE);
    const res = (await (await answer(sam, 'later')).json()) as TripCheckInResponse;
    expect(res.trip?.question).toBeNull();
    expect(res.trip?.now[0]).toMatchObject({ state: 'arrived', back_by: at(4 * HOUR + 50 * MINUTE), heard: null });
    expect((await log(dale)).at(-1)?.text).toBe('sam is OK. Back by 7:38 PM.');
    expect(await passAt(4 * HOUR + 42 * MINUTE)).toEqual([]);
    expect(to(await passAt(4 * HOUR + 50 * MINUTE))).toEqual(['sam: Are you back?']);
    expect((await seen(dale, sam))?.late).toBeNull();
    expect(to(await passAt(5 * HOUR + 50 * MINUTE))).toEqual(['sam: You’re overdue. Are you OK?']);
    expect(await passAt(6 * HOUR + 50 * MINUTE)).toEqual([]);
    expect(to(await passAt(7 * HOUR + 50 * MINUTE))).toHaveLength(3);
  });

  it('keeps both lines when two people hear from someone at once, and sends one all-clear', async () => {
    await told();
    go(7 * HOUR);
    const both = await Promise.all([
      heard(dale, sam, { how: 'out', back_by: at(9 * HOUR) }),
      heard(marcus, sam, { how: 'out', back_by: at(9 * HOUR) }),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const lines = (await log(sam)).slice(-2);
    // Either request can be handled first.
    const [first, second] = lines.map((e) => e.by?.name);
    expect([first, second].sort()).toEqual(['dale', 'marcus']);
    expect(lines.map((e) => e.text)).toEqual([
      `${String(first)} says sam is OK. Back by 11:48 PM.`,
      `${String(second)} says sam is OK. Back by 11:48 PM.`,
    ]);
    // Whoever said it first knows, so only the other needs to hear; Sam hears once that someone answered for them.
    expect(to(await passAt(7 * HOUR + 17_000))).toEqual([
      `${String(second)}: sam is OK`,
      `sam: ${String(second)} says you’re OK`,
    ]);
    expect(to(await passAt(9 * HOUR))).toEqual(['sam: Are you back?']);
  });

  it('says when someone else marked a person home, and how to put that right', async () => {
    await told();
    go(7 * HOUR);
    expect((await heard(dale, sam, { how: 'home' })).status).toBe(200);
    const mails = await passAt(7 * HOUR + 17_000);
    expect(to(mails)).toEqual(['marcus: sam is home safe', 'sam: dale says you’re home safe']);
    expect(mails.find((m) => m.to.startsWith('sam'))?.text).toContain('Not home? Check in');
  });

  it('doesn’t take a check-in from before the time, arriving after it, for an answer', async () => {
    await asked();
    go(3 * HOUR + 55 * MINUTE);
    await checkIn(sam, { what: 'leaving', where: { item_id: campId }, at: at(2 * HOUR), back_by: at(3 * HOUR) });
    expect((await trip(sam)).question?.step).toBe(1);
    expect(to(await passAt(4 * HOUR + 42 * MINUTE))).toEqual(['sam: You’re overdue. Are you OK?']);
    // Home safe always ends it.
    await checkIn(sam, { what: 'home' });
    expect((await trip(sam)).question).toBeNull();
  });

  it('keeps the alarm when that check-in gave no time at all, and ends it when it says they were back at camp', async () => {
    await told();
    go(7 * HOUR);
    await checkIn(sam, { what: 'leaving', where: { item_id: campId }, at: at(3 * HOUR) });
    expect((await trip(sam)).question?.step).toBe(3);
    expect(await passAt(7 * HOUR + MINUTE)).toEqual([]);
    await checkIn(sam, { what: 'arrived', where: { item_id: campId }, at: at(3 * HOUR + 20 * MINUTE) });
    expect((await trip(sam)).question).toBeNull();
    expect(to(await passAt(7 * HOUR + 2 * MINUTE))).toEqual(['dale: sam is OK', 'marcus: sam is OK']);
  });

  it('asks whether someone who left for a stand is back at camp, not at the stand', async () => {
    await checkIn(sam, { what: 'leaving', where: { item_id: standId }, back_by: due() });
    const [mail] = await passAt(3 * HOUR + 42 * MINUTE);
    expect(mail?.text).toContain('You said you’d be back at Camp, site 14 by 6:30 PM');
    expect((await answer(sam, 'back')).status).toBe(200);
    expect(await seen(dale, sam)).toMatchObject({ state: 'arrived', place: { name: 'Camp, site 14' } });
  });

  it('still tells those who were told when “1 more hour” arrives after that hour, or the person leaves', async () => {
    await told();
    go(9 * HOUR);
    expect((await answer(sam, 'later', { at: at(7 * HOUR + 50 * MINUTE) })).status).toBe(200);
    // Asked again before the all-clear may go out.
    expect(to(await passAt(9 * HOUR + 5_000))).toEqual(['sam: Are you back?']);
    expect(to(await passAt(9 * HOUR + 20_000))).toEqual(['dale: sam is OK', 'marcus: sam is OK']);

    await passAt(10 * HOUR + MINUTE);
    await passAt(12 * HOUR + 2 * MINUTE);
    go(13 * HOUR);
    await checkIn(sam, { what: 'home' });
    expect((await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'left' } })).status).toBe(200);
    const clear = await passAt(13 * HOUR + MINUTE);
    expect(to(clear)).toEqual(['dale: sam is home safe', 'marcus: sam is home safe']);
    // Back on the trip, for the clean-up after each test.
    await ctx.stores.trips.invite(tripId, dale.userId, [sam.userId]);
    await ctx.stores.trips.setMe(tripId, sam.userId, { status: 'going' });
  });

  it('sends a notice that was dropped meanwhile, when the tap that ended the alarm is taken back', async () => {
    await asked();
    await passAt(4 * HOUR + 42 * MINUTE);
    failing = new Error('down');
    await passAt(6 * HOUR + 42 * MINUTE);
    failing = null;
    go(6 * HOUR + 43 * MINUTE - 4_000);
    const res = (await (await heard(dale, sam, { how: 'home' })).json()) as TripCheckInResponse;
    expect(await passAt(6 * HOUR + 43 * MINUTE)).toEqual([]);
    const undone = await as(dale, `${path()}/check-ins/${String(res.check_in.id)}`, { method: 'DELETE' });
    expect(undone.status).toBe(200);
    expect(to(await pass())).toEqual([
      'dale: sam is 3 hours overdue',
      'marcus: sam is 3 hours overdue',
      'sam: You’re 3 hours overdue. Are you OK?',
    ]);
  });

  it('moves the time to be home with the trip, so nobody is reported overdue on the old day', async () => {
    const home = await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'going', home_by: due() } });
    expect(home.status).toBe(200);
    const week = (ms: number) => at(7 * DAY + ms).slice(0, 10);
    const rev = (await trip(dale)).rev;
    const moved = await as(dale, path(), { method: 'PATCH', json: { rev, from: week(0), to: week(DAY) } });
    expect(moved.status).toBe(200);
    expect((await trip(sam)).home_by).toBe(at(7 * DAY + 3 * HOUR + 42 * MINUTE));
    expect(await passAt(3 * HOUR + 42 * MINUTE)).toEqual([]);
    // One's own last day takes it along too.
    const own = { status: 'going', from: week(0), to: week(2 * DAY) };
    expect((await as(sam, `${path()}/me`, { method: 'PUT', json: own })).status).toBe(200);
    expect((await trip(sam)).home_by).toBe(at(8 * DAY + 3 * HOUR + 42 * MINUTE));
  });

  it('says that someone was asked and didn’t answer, when the site went down after the question', async () => {
    await asked();
    const late = await passAt(8 * HOUR);
    const mail = late.find((m) => m.to.startsWith('dale'));
    expect(mail?.text).toContain('We asked sam at 6:30 PM and got no answer, and asked again at 10:48 PM.');
    expect(mail?.text).not.toContain('only just been asked');
  });

  it('after an outage asks first and also tells the others right away', async () => {
    await samAtStand();
    const late = await passAt(8 * HOUR);
    expect(to(late)).toEqual([
      'dale: sam is overdue, and this site was down',
      'marcus: sam is overdue, and this site was down',
      'sam: Are you back?',
    ]);
    expect(late.find((m) => m.to.startsWith('dale'))?.text).toContain('(404) 555-0142');
    expect(to(await passAt(9 * HOUR))).toEqual(['sam: You’re overdue. Are you OK?']);
    go(9 * HOUR + MINUTE);
    expect((await answer(sam, 'back')).status).toBe(200);
    expect(to(await passAt(9 * HOUR + 2 * MINUTE))).toEqual(['dale: sam is OK', 'marcus: sam is OK']);
  });

  it('drops what is no longer true when it goes out', async () => {
    await samAtStand();
    go(3 * HOUR + 42 * MINUTE);
    failing = Object.assign(new Error('421 sam@example.org try later'), { code: 'ECONNECTION', responseCode: 421 });
    await pass();
    failing = null;
    go(3 * HOUR + 42 * MINUTE + 20_000);
    await checkIn(sam, { what: 'home' });
    // Only the news about home safe: the question that failed is over.
    expect(to(await passAt(3 * HOUR + 44 * MINUTE))).toEqual(['dale: sam is home safe', 'marcus: sam is home safe']);
    expect(JSON.stringify(logged)).toContain('421');
    expect(JSON.stringify(logged)).not.toContain('example.org');
  });

  it('tries an email that failed again, and gives up after a day with an error', async () => {
    failing = new Error('down');
    await asked();
    failing = null;
    expect(await passAt(3 * HOUR + 42 * MINUTE + 50_000)).toEqual([]);
    expect(to(await passAt(3 * HOUR + 43 * MINUTE))).toEqual(['sam: Are you back?']);
    expect(await passAt(3 * HOUR + 50 * MINUTE)).toEqual([]);
  });

  it('answers from the email without signing in; looking changes nothing', async () => {
    const key = keyIn((await asked())[0]);
    const send = (url: string, json: object) => ctx.request(url, { json });
    const look = await send('/api/answers/look', { key });
    expect(look.headers.get('cache-control')).toBe('no-store');
    const body = (await look.json()) as AnswerQuestionResponse;
    expect(body).toMatchObject({ question: { place: { name: 'Camp, site 14' }, step: 1 }, others: ['dale', 'marcus'] });
    expect(JSON.stringify(body)).not.toMatch(/30\.9|Food plot|Seminole/);
    expect((await trip(sam)).question?.step).toBe(1);

    const reply = { key, client_id: 'client-email-1', answer: 'later', at: new Date().toISOString() };
    const saved = await send('/api/answers', reply);
    expect((await saved.json()) as AnswerSavedResponse).toEqual({
      answered: 'later',
      back_by: at(4 * HOUR + 42 * MINUTE),
    });
    // The same tap again (no signal) is fine; the question is over for any other.
    expect((await send('/api/answers', reply)).status).toBe(200);
    expect((await send('/api/answers', { ...reply, client_id: 'client-email-2' })).status).toBe(409);
    expect((await send('/api/answers/look', { key })).status).toBe(404);
    // The next question has its own link, and the old one doesn't answer it.
    const next = keyIn((await passAt(4 * HOUR + 42 * MINUTE))[0]);
    expect(next).not.toBe(key);
    expect((await send('/api/answers/look', { key: next })).status).toBe(200);
    expect((await send('/api/answers', { ...reply, client_id: 'client-email-3' })).status).toBe(409);
    expect((await trip(sam)).question?.step).toBe(1);
  });

  it('answers every key that is wrong the same way', async () => {
    const key = keyIn((await asked())[0]);
    const texts = new Set<string>();
    for (const bad of ['x', '999999.' + 'a'.repeat(43), forged(key)]) {
      const res = await ctx.request('/api/answers/look', { json: { key: bad } });
      expect(res.status).toBe(404);
      texts.add(((await res.json()) as { error: { message: string } }).error.message);
    }
    expect([...texts]).toEqual(['This link has stopped working. Sign in and open your trip to check in.']);
  });

  it('watches the time to be home of someone who never checked in, who can say they didn’t go', async () => {
    const homeBy = await as(sam, `${path()}/me`, { method: 'PUT', json: { status: 'going', home_by: due() } });
    expect(homeBy.status).toBe(200);
    expect(to(await passAt(3 * HOUR + 42 * MINUTE))).toEqual(['sam: Are you home?']);
    expect((await trip(sam)).question).toMatchObject({ what: 'home', can_say_not_going: true });
    // It can't be made to go away by moving the time, or by leaving.
    for (const change of [{ status: 'going', home_by: null }, { status: 'left' }]) {
      expect((await as(sam, `${path()}/me`, { method: 'PUT', json: change })).status).toBe(409);
    }
    expect((await as(dale, `${path()}/people/${sam.userId}`, { method: 'DELETE' })).status).toBe(409);
    expect((await as(dale, path(), { method: 'DELETE' })).status).toBe(409);
    await passAt(4 * HOUR + 42 * MINUTE);
    expect(await seen(dale, sam)).toMatchObject({ state: null, late: { what: 'home' } });
    expect((await answer(sam, 'not_going')).status).toBe(200);
    expect((await log(dale)).at(-1)?.text).toBe('sam didn’t go.');
    expect(await passAt(12 * HOUR)).toEqual([]);
  });

  it('refuses “I didn’t go” after a check-in, and an answer nobody asked for', async () => {
    await samAtStand();
    expect((await answer(sam, 'back')).status).toBe(409);
    await passAt(3 * HOUR + 42 * MINUTE);
    expect((await answer(sam, 'not_going')).status).toBe(409);
    expect((await answer(dale, 'back')).status).toBe(409);
    expect((await answer(eve, 'back')).status).toBe(404);
  });

  it('emails check-ins at a place to stay to those who want them, and overdue ones to everyone', async () => {
    await marcusWantsEmails(false);
    await checkIn(sam, { what: 'arrived', where: { item_id: campId } });
    expect(to(await passAt(MINUTE))).toEqual(['dale: sam has arrived at Camp, site 14']);
    // A stand is nobody's news; leaving camp is.
    go(HOUR);
    await checkIn(sam, { what: 'leaving', where: { item_id: standId }, back_by: due() });
    expect(to(await passAt(HOUR + MINUTE))).toEqual(['dale: sam is on the way']);
    go(2 * HOUR);
    await checkIn(sam, { what: 'arrived', where: { item_id: standId }, back_by: due() });
    expect(await passAt(2 * HOUR + MINUTE)).toEqual([]);
    // Taken back in time, it was never sent.
    go(3 * HOUR);
    const id = await checkIn(sam, { what: 'home' });
    await as(sam, `${path()}/check-ins/${String(id)}`, { method: 'DELETE' });
    expect(await passAt(3 * HOUR + MINUTE)).toEqual([]);
    await passAt(3 * HOUR + 42 * MINUTE);
    await passAt(4 * HOUR + 42 * MINUTE);
    expect(to(await passAt(6 * HOUR + 42 * MINUTE))).toContain('marcus: sam is 3 hours overdue');
  });

  it('keeps a place hidden from the others in the emails too', async () => {
    const rev = (await trip(sam)).plans.find((p) => p.id === standId)?.rev ?? 0;
    await ctx.stores.trips.updateItem(tripId, standId, sam.userId, { rev, seenBy: 'me' });
    await told();
    for (const m of ctx.mailer.sent.filter((x) => !x.to.startsWith('sam'))) {
      expect(m.text).toContain('Last heard from at a private spot at 2:48 PM.');
      expect(m.text).not.toContain('Food plot');
    }
    expect((await log(dale)).at(-1)?.text).toBe('sam is 3 hours overdue. Last heard from at a private spot.');
  });

  it('reminds the maker and those home of who isn’t marked home, without anyone being bulk-marked', async () => {
    await checkIn(sam, { what: 'arrived', where: { item_id: campId } });
    await checkIn(marcus, { what: 'home' });
    await passAt(MINUTE);
    const morning = (n: number) => new Date(start + n * DAY);
    // The trip's last day is tomorrow: nothing before the day after.
    expect(await ctx.stores.outbox.remindNotHome(morning(1).toISOString().slice(0, 10))).toBe(0);
    vi.setSystemTime(morning(2).getTime() - 13 * HOUR);
    const today = morning(2).toISOString().slice(0, 10);
    expect(await ctx.stores.outbox.remindNotHome(today)).toBe(2);
    expect(await ctx.stores.outbox.remindNotHome(today)).toBe(0);
    expect(await pass()).toEqual([]);
    vi.setSystemTime(morning(2));
    const mails = await pass();
    expect(to(mails)).toEqual(['dale: Is sam home?', 'marcus: Is sam home?']);
    expect(mails[0]?.text).toContain('sam hasn’t checked in as home safe');
  });

  it('deletes the log, the notices and how to reach people 90 days after everyone is home', async () => {
    await told();
    go(7 * HOUR);
    for (const who of [sam, dale, marcus]) await checkIn(who, { what: 'home' });
    const ended = Date.now();
    expect((await trip(dale)).ended_at).not.toBeNull();
    expect(await ctx.stores.outbox.clearOldTrips(new Date(ended + 89 * DAY))).toEqual({
      events: 0,
      people: 0,
      followers: 0,
      photos: 0,
    });
    const cleared = await ctx.stores.outbox.clearOldTrips(new Date(ended + 91 * DAY));
    expect(cleared.events).toBeGreaterThan(3);
    expect(cleared.people).toBe(1);
    expect(await log(dale)).toEqual([]);
    expect((await trip(sam)).contact).toEqual({ phone: '', vehicle: '', tag: '' });
    expect((await trip(sam)).ended_at).not.toBeNull();
    expect(await ctx.stores.outbox.waiting(new Date(ended + 91 * DAY), 10)).toEqual([]);
  });

  it('fills how to reach someone in from their last trip', async () => {
    await samAtStand();
    const today = at(0).slice(0, 10);
    const next = await ctx.stores.trips.create(
      sam.userId,
      { name: 'Next', from: today, to: today, hunts: [], invite: [], note: '' },
      today,
    );
    const mine = (await (await as(sam, `/api/trips/${String(next.id)}`)).json()) as TripResponse;
    expect(mine.trip?.contact).toEqual({ phone: '+14045550142', vehicle: 'White Ford F-150', tag: 'ABC 1234' });
    await ctx.stores.trips.remove(next.id, sam.userId);
  });
});

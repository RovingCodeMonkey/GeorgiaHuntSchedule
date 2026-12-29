/** Sending the check-ins that wait on the phone: their order, what stops them, and what is left when the site answers. */
import { TRIP_USER_HEADER } from '@ga-hunts/api/trip-user';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { WaitingCheckIn } from '../../src/trips/core/waitingItem';
import { keepCheckIn, waitingCheckIns } from '../../src/trips/phoneStore';
import { addPhone, onCheckInNews, sendWaiting } from '../../src/trips/sendWaiting';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { SAM, samTrip } from '../msw/trips';

const PHONE = { lat: 30.7612, lon: -84.8701, accuracy_m: 12, at: '2026-12-27T23:10:00.000Z' };

/** One tapped `minute` minutes past 6 PM. */
function waiting(id: string, minute: number, over: Partial<WaitingCheckIn> = {}): WaitingCheckIn {
  return {
    client_id: id,
    user_id: SAM.id,
    trip_id: 5,
    at: new Date(Date.now() - (60 - minute) * 60_000).toISOString(),
    said: { draft: { what: 'arrived', where: { item_id: 10 } } },
    shown: { state: 'arrived', place: null, back_by: null },
    phone: null,
    tried: false,
    by_itself: false,
    refused: null,
    ...over,
  };
}

const posts: { readonly path: string; readonly body: Record<string, unknown> }[] = [];
/** The site's answer to a check-in, by its id; it takes it when there is none. */
let answers: Partial<Record<string, () => Response>> = {};
const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  posts.length = 0;
  named.length = 0;
  answers = {};
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
});

function useSite(): void {
  const take = async ({ request }: { request: Request }): Promise<Response> => {
    const body = (await request.json()) as Record<string, unknown>;
    posts.push({ path: new URL(request.url).pathname, body });
    const given = answers[String(body.client_id)]?.();
    return given ?? HttpResponse.json({ trip: samTrip(), check_in: { id: 30 + posts.length } });
  };
  server.use(
    http.post('*/api/trips/:id/check-ins', take),
    http.post('*/api/trips/:id/due', take),
    http.post('*/api/trips/:id/messages', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      posts.push({ path: new URL(request.url).pathname, body });
      const given = answers[String(body.client_id)]?.();
      return given ?? HttpResponse.json({ trip: samTrip(), message: { id: 60 + posts.length, rev: 4, photos: [] } });
    }),
    http.put('*/api/trips/:id/check-ins/:event/place', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      posts.push({ path: new URL(request.url).pathname, body });
      return HttpResponse.json({ saved: true });
    }),
  );
}

/** Whom each request that came said it was for, in order. */
const named: (string | null)[] = [];
server.events.on('request:start', ({ request }) => {
  if (request.method !== 'GET') named.push(request.headers.get(TRIP_USER_HEADER));
});

const refuse =
  (status: number, message = 'No.') =>
  (): Response =>
    HttpResponse.json({ error: { code: 'REFUSED', message } }, { status });
const sentIds = (): unknown[] => posts.map((p) => p.body.client_id);

it('sends them in the order they were tapped, and tells every page', async () => {
  useSite();
  await keepCheckIn(waiting('second', 20));
  await keepCheckIn(waiting('first', 10, { said: { answer: 'back', home: false } }));
  const news: string[] = [];
  const stop = onCheckInNews((n) => {
    if (n) news.push(`${n.item.client_id} ${n.kind}`);
  });
  expect(await sendWaiting(SAM.id)).toBe(0);
  stop();
  expect(posts.map((p) => [p.path, p.body.client_id])).toEqual([
    ['/api/trips/5/due', 'first'],
    ['/api/trips/5/check-ins', 'second'],
  ]);
  expect(news).toEqual(['first sent', 'second sent']);
  expect(await waitingCheckIns()).toEqual([]);
});

it('says whose each one is, also where the phone was, whoever’s sign-in the browser has by then', async () => {
  useSite();
  await keepCheckIn(waiting('dues', 10, { said: { answer: 'back', home: false } }));
  await keepCheckIn(waiting('tap', 20));
  await keepCheckIn(waiting('words', 30, { said: { message: 'At the truck' } }));
  expect(await sendWaiting(SAM.id)).toBe(0);
  await addPhone('tap', PHONE);
  await vi.waitFor(() => {
    expect(posts.at(-1)?.path).toMatch(/place$/);
  });
  expect(named).toEqual([SAM.id, SAM.id, SAM.id, SAM.id]);
});

describe('stops at the first that can’t go, so none overtakes another', () => {
  it.each([401, 408, 429, 500, 503])('an answer of %i', async (status) => {
    useSite();
    answers.first = refuse(status);
    await keepCheckIn(waiting('first', 10));
    await keepCheckIn(waiting('second', 20));
    expect(await sendWaiting(SAM.id)).toBe(2);
    expect(sentIds()).toEqual(['first']);
    expect((await waitingCheckIns()).map((i) => [i.client_id, i.tried, i.refused])).toEqual([
      ['first', true, null],
      ['second', false, null],
    ]);
  });

  it('no answer, or a sign-in page of a camp’s Wi-Fi', async () => {
    useSite();
    await keepCheckIn(waiting('first', 10));
    for (const answer of [() => HttpResponse.error(), () => HttpResponse.html('<h1>Welcome to the Wi-Fi</h1>')]) {
      answers.first = answer;
      expect(await sendWaiting(SAM.id)).toBe(1);
    }
    expect((await waitingCheckIns())[0]?.refused).toBeNull();
  });
});

describe('a check-in never waits for a message', () => {
  const message = (id: string, minute: number): WaitingCheckIn =>
    waiting(id, minute, { said: { message: `Words of ${id}` }, shown: { state: null, place: null, back_by: null } });

  it.each([429, 500])('goes although an earlier message is answered %i', async (status) => {
    useSite();
    answers.chat = refuse(status);
    await keepCheckIn(message('chat', 10));
    await keepCheckIn(waiting('home-safe', 20, { said: { draft: { what: 'home' } } }));
    expect(await sendWaiting(SAM.id)).toBe(1);
    expect(sentIds()).toEqual(['home-safe', 'chat']);
    expect((await waitingCheckIns()).map((i) => i.client_id)).toEqual(['chat']);
  });

  it('goes next when it is tapped while messages are being sent, also after one that has to wait', async () => {
    useSite();
    answers.first = () => {
      void keepCheckIn(waiting('tapped-now', 30));
      return HttpResponse.json({ trip: samTrip(), message: { id: 61, rev: 4, photos: [] } });
    };
    answers.second = () => {
      void keepCheckIn(waiting('tapped-later', 40));
      return refuse(429)();
    };
    for (const [i, id] of ['first', 'second', 'third'].entries()) await keepCheckIn(message(id, 10 + i));
    expect(await sendWaiting(SAM.id)).toBe(2);
    expect(sentIds()).toEqual(['first', 'tapped-now', 'second', 'tapped-later']);
  });

  it('and no message goes past a check-in that has to wait', async () => {
    useSite();
    answers['home-safe'] = refuse(503);
    await keepCheckIn(message('chat', 10));
    await keepCheckIn(waiting('home-safe', 20));
    expect(await sendWaiting(SAM.id)).toBe(2);
    expect(sentIds()).toEqual(['home-safe']);
  });
});

it('one the site refuses stays with why, and the next goes', async () => {
  useSite();
  answers.first = refuse(400, 'That time has passed.');
  await keepCheckIn(waiting('first', 10));
  await keepCheckIn(waiting('second', 20));
  expect(await sendWaiting(SAM.id)).toBe(0);
  expect((await waitingCheckIns()).map((i) => [i.client_id, i.refused])).toEqual([['first', 'That time has passed.']]);
  // It isn't sent again.
  await sendWaiting(SAM.id);
  expect(sentIds()).toEqual(['first', 'second']);
});

it('a pin that is gone: the check-in goes without it, as the same one', async () => {
  useSite();
  let asked = 0;
  answers.first = () => {
    asked += 1;
    return asked === 1 ? refuse(404)() : HttpResponse.json({ trip: samTrip(), check_in: { id: 31 } });
  };
  await keepCheckIn(waiting('first', 10));
  expect(await sendWaiting(SAM.id)).toBe(0);
  expect(sentIds()).toEqual(['first', 'first']);
  expect(posts[1]?.body.where).toEqual({ words: 'a pin no longer on the trip' });
  expect(await waitingCheckIns()).toEqual([]);
});

it('two that send at once don’t send one twice', async () => {
  useSite();
  await keepCheckIn(waiting('first', 10));
  await Promise.all([sendWaiting(SAM.id), sendWaiting(SAM.id)]);
  expect(sentIds()).toEqual(['first']);
});

describe('whose they are', () => {
  it('without a page, the site says who is signed in, and only theirs go', async () => {
    useSite();
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ id: SAM.id }) }));
    await keepCheckIn(waiting('other', 5, { user_id: 'u9' }));
    await keepCheckIn(waiting('first', 10));
    expect(await sendWaiting()).toBe(0);
    expect(sentIds()).toEqual(['first']);
    expect((await waitingCheckIns()).map((i) => i.client_id)).toEqual(['other']);
  });

  it('signed out, all of them wait on', async () => {
    useSite();
    server.use(meHandler());
    await keepCheckIn(waiting('first', 10));
    expect(await sendWaiting()).toBe(1);
    expect(posts).toEqual([]);
  });
});

it('asks nothing while the browser says it is offline', async () => {
  useSite();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await keepCheckIn(waiting('first', 10));
  expect(await sendWaiting(SAM.id)).toBe(1);
  expect(posts).toEqual([]);
});

it('one tapped more than a month ago is given up', async () => {
  useSite();
  await keepCheckIn(waiting('old', 10, { at: new Date(Date.now() - 31 * 86_400_000).toISOString() }));
  expect(await sendWaiting(SAM.id)).toBe(0);
  expect(posts).toEqual([]);
  expect(await waitingCheckIns()).toEqual([]);
});

describe('where the phone was', () => {
  it('goes with the check-in when it is known before that', async () => {
    useSite();
    await keepCheckIn(waiting('with-place', 10));
    await addPhone('with-place', PHONE);
    await sendWaiting(SAM.id);
    expect(posts.map((p) => p.body.phone)).toEqual([PHONE]);
  });

  it('follows it when it is known only after', async () => {
    useSite();
    await keepCheckIn(waiting('place-later', 10));
    await sendWaiting(SAM.id);
    await addPhone('place-later', PHONE);
    await vi.waitFor(() => {
      expect(posts[1]).toEqual({ path: '/api/trips/5/check-ins/31/place', body: PHONE });
    });
  });
});

/** The service worker's notifications: what shows, where a tap goes, and answering the question from its button. */
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addNoticeListeners, tellOutcomes, type NoticeWorker } from '../../src/sw/notices';
import type { WaitingCheckIn } from '../../src/trips/core/waitingItem';
import type { Outcome } from '../../src/trips/sendWaiting';
import { samTrip } from '../msw/trips';

const HERE = 'https://hunts.test';
const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

interface Shown {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly data: { readonly path: string; readonly key: string | null };
  readonly actions: readonly { readonly action: string; readonly title: string }[];
}

/** A service worker with these pages open, and the events a browser would send it. */
function worker({
  pages = [],
  subscribed = true,
}: { readonly pages?: readonly { path: string; visible?: boolean }[]; readonly subscribed?: boolean } = {}) {
  const shown: Shown[] = [];
  const went: string[] = [];
  /** What open pages were told. */
  const told: unknown[] = [];
  const listeners = new Map<string, (event: never) => void>();
  const sw = {
    registration: {
      showNotification: (title: string, options: Omit<Shown, 'title'>) => {
        shown.push({ title, ...options });
        return Promise.resolve();
      },
      pushManager: { getSubscription: () => Promise.resolve(subscribed ? {} : null) },
    },
    clients: {
      matchAll: () =>
        Promise.resolve(
          pages.map(({ path, visible = false }) => ({
            url: `${HERE}${path}`,
            visibilityState: visible ? 'visible' : 'hidden',
            postMessage: (message: unknown) => {
              told.push(message);
            },
            focus: () => {
              went.push(`focus ${path}`);
              return Promise.resolve();
            },
          })),
        ),
      openWindow: (path: string) => {
        went.push(`open ${path}`);
        return Promise.resolve();
      },
    },
    addEventListener: (type: string, listener: (event: never) => void) => listeners.set(type, listener),
  } as unknown as NoticeWorker;
  addNoticeListeners(sw);
  const fire = async (type: string, event: object): Promise<void> => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) } as never);
    await work;
  };
  return {
    sw,
    shown,
    went,
    told,
    arrive: (text: string) => fire('push', { data: { json: (): unknown => JSON.parse(text) } }),
    arriveEmpty: () => fire('push', { data: null }),
    /** Taps the newest one, or a button on it. */
    tap: async (action = '') => {
      const close = vi.fn();
      const last = shown.at(-1);
      await fire('notificationclick', { action, notification: { data: last?.data, tag: last?.tag, close } });
      expect(close).toHaveBeenCalledOnce();
    },
  };
}

const CHECK_IN = {
  title: 'Dale is home safe',
  body: 'Ocmulgee weekend',
  tag: 'trip-5',
  path: '/trips/5',
  question: null,
};
const QUESTION = {
  title: 'Are you back at Camp?',
  body: 'You said 6:00 PM.',
  tag: 'trip-5-question',
  path: '/trips/5',
  question: {
    key: 'one-question-key',
    buttons: [
      { answer: 'back', label: 'I’m back' },
      { answer: 'later', label: 'Ask me in an hour' },
    ],
  },
};

describe('what arrives', () => {
  it('shows, and a tap opens its page', async () => {
    const { arrive, shown, tap, went } = worker();
    await arrive(JSON.stringify(CHECK_IN));
    expect(shown).toMatchObject([{ title: 'Dale is home safe', body: 'Ocmulgee weekend', tag: 'trip-5', actions: [] }]);
    await tap();
    expect(went).toEqual(['open /trips/5']);
  });

  it('brings the page to the front where it is open', async () => {
    const { arrive, tap, went } = worker({ pages: [{ path: '/calendar' }, { path: '/trips/5' }] });
    await arrive(JSON.stringify(CHECK_IN));
    await tap();
    expect(went).toEqual(['focus /trips/5']);
  });

  it('finds the trip’s page whichever of its tabs is open, and tells it which one was asked for', async () => {
    const path = '/trips/5?tab=messages';
    for (const open of ['/trips/5', '/trips/5?tab=plan']) {
      const { arrive, tap, told, went } = worker({ pages: [{ path: open }] });
      await arrive(JSON.stringify({ ...CHECK_IN, path }));
      await tap();
      expect(went).toEqual([`focus ${open}`]);
      expect(told).toEqual([{ type: 'opened-by-notice', path }]);
    }
  });

  it.each([
    ['no text', null],
    ['text that isn’t ours', 'hello'],
    ['nothing in it', 'null'],
    ['another site’s address', JSON.stringify({ ...CHECK_IN, path: 'https://elsewhere.test/' })],
    ['another site’s address without its scheme', JSON.stringify({ ...CHECK_IN, path: '//elsewhere.test/' })],
  ])('always shows something: %s', async (_, text) => {
    const { arrive, arriveEmpty, shown, tap, went } = worker();
    await (text === null ? arriveEmpty() : arrive(text));
    expect(shown).toMatchObject([{ title: 'News about a trip' }]);
    await tap();
    expect(went).toEqual(['open /trips']);
  });
});

describe('the buttons on “Are you back?”', () => {
  const answers = (respond: () => Response): Record<string, unknown>[] => {
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/answers', async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return respond();
      }),
    );
    return sent;
  };

  it('checks the person in without opening the site, and says so', async () => {
    const sent = answers(() => HttpResponse.json({ answered: 'back', back_by: null }));
    const { arrive, shown, tap, went } = worker();
    await arrive(JSON.stringify(QUESTION));
    expect(shown[0]?.actions).toEqual([
      { action: 'back', title: 'I’m back' },
      { action: 'later', title: 'Ask me in an hour' },
    ]);
    await tap('back');
    expect(sent).toEqual([
      {
        key: 'one-question-key',
        answer: 'back',
        client_id: expect.any(String) as string,
        at: expect.any(String) as string,
      },
    ]);
    // In the question's own place, and with nothing left to answer.
    expect(shown[1]).toMatchObject({
      title: 'You’re checked in',
      tag: 'trip-5-question',
      actions: [],
      data: { key: null },
    });
    expect(went).toEqual([]);
  });

  it('says in Georgia time when it asks again', async () => {
    answers(() => HttpResponse.json({ answered: 'later', back_by: '2026-12-28T00:10:00.000Z' }));
    const { arrive, shown, tap } = worker();
    await arrive(JSON.stringify(QUESTION));
    await tap('later');
    expect(shown[1]).toMatchObject({ title: 'Got it', body: 'We ask you again at 7:10 PM.' });
  });

  it.each([
    ['is over', 409, 'That question is over'],
    ['is gone', 404, 'That question is over'],
    ['meets a site that is down', 503, 'Your answer didn’t go out'],
  ])('never says it went when the question %s', async (_, status, title) => {
    answers(() => HttpResponse.json({ error: { code: 'NO', message: 'No.' } }, { status }));
    const { arrive, shown, tap, went } = worker();
    await arrive(JSON.stringify(QUESTION));
    await tap('back');
    expect(shown[1]).toMatchObject({ title });
    await tap();
    expect(went).toEqual(['open /trips/5']);
  });

  it('says when there was no signal', async () => {
    answers(() => HttpResponse.error());
    const { arrive, shown, tap } = worker();
    await arrive(JSON.stringify(QUESTION));
    await tap('back');
    expect(shown[1]).toMatchObject({ title: 'Your answer didn’t go out', data: { path: '/trips/5' } });
  });

  it('opens the trip when the notification itself is tapped', async () => {
    const { arrive, tap, went } = worker();
    await arrive(JSON.stringify(QUESTION));
    await tap();
    expect(went).toEqual(['open /trips/5']);
  });
});

describe('a check-in that waited for a signal', () => {
  const item: WaitingCheckIn = {
    client_id: 'tap-00001',
    user_id: 'u1',
    trip_id: 5,
    at: '2026-12-27T23:10:00.000Z',
    said: { draft: { what: 'home' } },
    shown: { state: 'home', place: null, back_by: null },
    phone: null,
    tried: false,
    by_itself: false,
    refused: null,
  };
  const outcomes: Outcome[] = [
    { kind: 'sent', item, event_id: 31, trip: samTrip() },
    { kind: 'refused', item: { ...item, client_id: 'tap-00002' }, message: 'You left this trip.' },
  ];

  it('is told once it went, and when the site refused it', async () => {
    const { sw, shown } = worker({ pages: [{ path: '/trips/5' }] });
    await tellOutcomes(sw, outcomes);
    expect(shown).toMatchObject([
      { title: 'Your check-in went out', body: 'The one you tapped at 6:10 PM.', data: { path: '/trips/5' } },
      { title: 'Your check-in didn’t go', body: 'You left this trip.', tag: 'check-in-tap-00002' },
    ]);
  });

  it('never calls a message a check-in: one that went is silent, a refused one opens the conversation', async () => {
    const { sw, shown } = worker();
    const said = outcomes.map((o) => ({ ...o, item: { ...o.item, said: { message: 'Running late' } } }));
    await tellOutcomes(sw, said);
    expect(shown).toMatchObject([
      { title: 'Your message didn’t go', body: 'You left this trip.', data: { path: '/trips/5?tab=messages' } },
    ]);
  });

  it('is left to a page that is in front, and to nobody without notifications', async () => {
    const open = worker({ pages: [{ path: '/trips', visible: true }] });
    await tellOutcomes(open.sw, outcomes);
    const off = worker({ subscribed: false });
    await tellOutcomes(off.sw, outcomes);
    expect([...open.shown, ...off.shown]).toEqual([]);
  });
});

/**
 * What the live hub refuses, with sockets that only write down what they are told: more connections than are allowed,
 * a flood of frames, a page that doesn't read, and anything from a connection that was ended but is still open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EndedSession, SignedInSession } from '../../src/domain/auth.js';
import type { Stores } from '../../src/domain/stores.js';
import {
  WS_CLOSE,
  WS_GOODBYE_MS,
  WS_MAX_BUFFERED_BYTES,
  WS_MAX_FRAMES_PER_MIN,
  WS_MAX_PER_USER,
} from '../../src/domain/trip-live.js';
import { createLogger } from '../../src/lib/logger.js';
import { createTripLiveHub, type LiveHandlers, type TripLiveHub } from '../../src/services/trips/live.js';

const TRIP = 7;

function socket() {
  const ws = {
    readyState: 1 as 0 | 1 | 2 | 3,
    bufferedAmount: 0,
    sent: [] as string[],
    closed: [] as (number | undefined)[],
    terminated: 0,
    send(data: string) {
      ws.sent.push(data);
    },
    /** As a real one whose other side never answers the goodbye: it stays half open. */
    close(code?: number) {
      ws.closed.push(code);
      ws.readyState = 2;
    },
    terminate() {
      ws.terminated++;
      ws.readyState = 3;
    },
  };
  return ws;
}

describe('the live hub', () => {
  let hub: TripLiveHub | null = null;
  const say = vi.fn<Stores['trips']['say']>();
  const markSeen = vi.fn<Stores['trips']['markSeen']>(() => Promise.resolve({ seenRev: 1 }));
  let signedIn = true;
  let endSession: (session: EndedSession) => void = () => undefined;

  const start = () => {
    const trips = {
      say,
      markSeen,
      setLastOnline: () => Promise.resolve(),
      get: (_trip: number, userId: string) =>
        Promise.resolve({ rev: 1, members: [{ user: { id: userId }, status: 'going', seenRev: 0 }] }),
    };
    hub = createTripLiveHub({
      stores: { trips } as unknown as Stores,
      auth: {
        getSession: (headers) =>
          Promise.resolve(signedIn ? ({ user: { id: headers.get('who') } } as unknown as SignedInSession) : null),
        onSessionEnded: (listen) => {
          endSession = listen;
        },
      },
      logger: createLogger('error'),
    });
    return hub;
  };
  const join = (live: TripLiveHub, userId: string, sessionId = `${userId}-1`) => {
    const ws = socket();
    const handlers: LiveHandlers = live.attach(TRIP, { userId, sessionId }, new Headers({ who: userId }), ws as never);
    return {
      ws,
      send: (data: unknown) => {
        handlers.onMessage(typeof data === 'string' ? data : JSON.stringify(data));
      },
    };
  };
  const settled = () => new Promise((resolve) => setImmediate(resolve));

  afterEach(async () => {
    await hub?.closeAll();
    signedIn = true;
    vi.clearAllMocks();
  });

  it('counts again when a connection opens: several can pass the first check together', () => {
    const live = start();
    const asked = Array.from({ length: WS_MAX_PER_USER + 3 }, () => live.canAccept('sam'));
    expect(asked.every(Boolean)).toBe(true);
    const all = asked.map(() => join(live, 'sam').ws);
    expect(all.filter((ws) => ws.closed.length === 0)).toHaveLength(WS_MAX_PER_USER);
    expect(all.slice(WS_MAX_PER_USER).map((ws) => ws.closed)).toEqual(Array(3).fill([WS_CLOSE.rateLimit]));
    expect(live.canAccept('dale')).toBe(true);
  });

  it.each([
    ['heartbeats', '{"type":"beat"}'],
    ['words that aren’t JSON', '{"type":'],
    ['frames it doesn’t know', '{"type":"admin","all":true}'],
    ['typing', '{"type":"typing","user_id":"sam"}'],
  ])('ends a connection that floods it with %s', (_what, frame) => {
    const { ws, send } = join(start(), 'sam');
    for (let i = 0; i < WS_MAX_FRAMES_PER_MIN; i++) send(frame);
    expect(ws.closed).toEqual([]);
    send(frame);
    expect(ws.closed).toEqual([WS_CLOSE.rateLimit]);
  });

  it('drops a page that doesn’t read, without waiting for it, and frees its place', async () => {
    const live = start();
    const all = Array.from({ length: WS_MAX_PER_USER }, () => join(live, 'sam'));
    await settled();
    expect(live.canAccept('sam')).toBe(false);
    const slow = all[0]?.ws;
    if (!slow) throw new Error('no socket');
    slow.bufferedAmount = WS_MAX_BUFFERED_BYTES + 1;
    const before = slow.sent.length;
    live.broadcastNews(TRIP, 2);
    expect(slow).toMatchObject({ terminated: 1, closed: [] });
    expect(slow.sent).toHaveLength(before);
    expect(live.canAccept('sam')).toBe(true);
  });

  it('cuts a socket whose other side doesn’t answer the goodbye, whichever way it ended', () => {
    vi.useFakeTimers();
    try {
      const live = start();
      const all = Array.from({ length: WS_MAX_PER_USER + 1 }, () => join(live, 'sam').ws);
      live.kickUser('sam');
      expect(all.map((ws) => [ws.closed.length, ws.terminated])).toEqual(all.map(() => [1, 0]));
      // One answered.
      const answered = all[0];
      if (answered) answered.readyState = 3;
      vi.advanceTimersByTime(WS_GOODBYE_MS);
      expect(all.map((ws) => ws.terminated)).toEqual(all.map((ws) => (ws === answered ? 0 : 1)));
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends the connections of a sign-in that is over, and no other', async () => {
    const live = start();
    const phone = join(live, 'sam', 'phone');
    const laptop = join(live, 'sam', 'laptop');
    const dale = join(live, 'dale', 'dale-1');
    await settled();
    endSession({ id: 'phone', userId: 'sam' });
    expect(phone.ws.closed).toEqual([WS_CLOSE.unauthorized]);
    expect([laptop.ws.closed, dale.ws.closed]).toEqual([[], []]);

    // Its other side can keep the socket half open: nothing it says counts, and nothing reaches it.
    phone.send({
      type: 'say',
      user_id: 'sam',
      client_id: 'after-the-end-1',
      text: 'Still here',
      at: new Date().toISOString(),
    });
    phone.send({ type: 'seen', rev: 1, user_id: 'sam' });
    phone.ws.sent.length = 0;
    phone.ws.readyState = 1;
    live.broadcastNews(TRIP, 3);
    await settled();
    expect(say).not.toHaveBeenCalled();
    expect(markSeen).not.toHaveBeenCalled();
    expect(phone.ws.sent).toEqual([]);
    expect(laptop.ws.sent.at(-1)).toBe('{"type":"news","rev":3}');
  });

  it('tells nothing to a sign-in that ended while its connection was being made', async () => {
    const live = start();
    signedIn = false;
    const { ws } = join(live, 'sam');
    await settled();
    expect(ws).toMatchObject({ closed: [WS_CLOSE.unauthorized], sent: [] });
  });
});

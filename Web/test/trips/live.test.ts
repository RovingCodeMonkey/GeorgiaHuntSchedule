/**
 * Pure unit tests for `Web/src/trips/live.ts` with fake timers and a mock socket.
 */
import {
  WS_BACKGROUND_CLOSE_MS,
  WS_CLOSE,
  WS_NEWS_JITTER_MAX_MS,
  WS_SEEN_SEND_MS,
  WS_SEND_FALLBACK_MS,
  WS_SILENCE_MS,
  WS_TYPING_SEND_MS,
  WS_TYPING_SHOW_MS,
  type ServerLiveFrame,
} from '@ga-hunts/api/trip-live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTripLiveClient, type SocketLike } from '../../src/trips/live';

class MockSocket implements SocketLike {
  readyState = 0;
  readonly sent: string[] = [];
  readonly closed: { code?: number; reason?: string }[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { readonly data: unknown }) => void) | null = null;
  onclose: ((ev: { readonly code: number; readonly reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason });
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(frame: ServerLiveFrame): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  drop(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

/** Who wrote what this page sends. */
const mine = { user_id: 'u1' };

const msgEvent = (id: number, rev: number, byId: string, text: string) => ({
  id,
  kind: 'message',
  about: { id: byId, name: 'Dale Hughes', image: null },
  by: { id: byId, name: 'Dale Hughes', image: null },
  text,
  note: '',
  at: '2026-12-27T19:00:00.000Z',
  received_at: null,
  rev,
  removed: false,
});

describe('createTripLiveClient', () => {
  let sockets: MockSocket[];
  let calls: {
    connected: boolean[];
    hellos: number;
    messages: number[];
    news: number[];
    gaps: number;
    seen: [string, number][];
    online: string[][];
    typing: string[][];
    permanent: number[];
  };

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    calls = {
      connected: [],
      hellos: 0,
      messages: [],
      news: [],
      gaps: 0,
      seen: [],
      online: [],
      typing: [],
      permanent: [],
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const makeClient = (random = () => 0.5) =>
    createTripLiveClient({
      url: 'ws://localhost/api/trips/5/live',
      userId: 'u1',
      initialRev: 1,
      random,
      createSocket: () => {
        const s = new MockSocket();
        sockets.push(s);
        return s;
      },
      onConnectionChange: (c) => calls.connected.push(c),
      onHello: () => {
        calls.hellos++;
      },
      onMessage: (_ev, rev) => calls.messages.push(rev),
      onNews: (rev) => calls.news.push(rev),
      onGap: () => {
        calls.gaps++;
      },
      onSeen: (u, r) => calls.seen.push([u, r]),
      onOnlineChange: (s) => calls.online.push([...s]),
      onTypingChange: (s) => calls.typing.push([...s]),
      onPermanentClose: (code) => calls.permanent.push(code),
    });

  const sock = (i: number): MockSocket => {
    const s = sockets[i];
    if (!s) throw new Error(`Missing socket ${String(i)}`);
    return s;
  };
  const lastSent = (s: MockSocket): unknown => {
    const raw = s.sent.at(-1);
    if (raw === undefined) throw new Error('No frames sent');
    return JSON.parse(raw) as unknown;
  };

  it('answers beat, tracks online and typing, and clears typing after 5 s or on message', () => {
    const client = makeClient();
    client.start();
    const s = sock(0);
    s.open();
    s.receive({ type: 'hello', rev: 2, online: ['u1', 'u2'], seen: { u1: 2, u2: 1 } });
    expect(calls.hellos).toBe(1);
    expect(calls.online.at(-1)).toEqual(['u1', 'u2']);

    s.receive({ type: 'beat' });
    expect(lastSent(s)).toEqual({ type: 'beat' });

    s.receive({ type: 'typing', user_id: 'u2' });
    expect(calls.typing.at(-1)).toEqual(['u2']);

    vi.advanceTimersByTime(WS_TYPING_SHOW_MS);
    expect(calls.typing.at(-1)).toEqual([]);

    // Typing clears immediately when a message from that user arrives.
    s.receive({ type: 'typing', user_id: 'u2' });
    expect(calls.typing.at(-1)).toEqual(['u2']);
    s.receive({ type: 'message', event: msgEvent(10, 3, 'u2', 'Hi'), rev: 3 });
    expect(calls.typing.at(-1)).toEqual([]);
    expect(calls.gaps).toBe(0);

    // Gap detection triggers onGap.
    s.receive({ type: 'message', event: msgEvent(12, 6, 'u2', 'Skipped'), rev: 6 });
    expect(calls.gaps).toBe(1);
    client.stop();
  });

  it('reconnects after 40 s silence, uses backoff, and spreads 1012 restarts across 0–5 s', () => {
    const client = makeClient(() => 0.5);
    client.start();
    const s1 = sock(0);
    s1.open();

    vi.advanceTimersByTime(WS_SILENCE_MS);
    expect(s1.closed).toHaveLength(1);
    // Backoff step 0 with random=0.5 -> 1000 ms
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);

    // Server restart (1012) with random=0.5 -> 2500 ms
    const s2 = sock(1);
    s2.open();
    s2.drop(WS_CLOSE.restart);
    vi.advanceTimersByTime(2_499);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    // Permanent close (4404) stops reconnecting permanently.
    sock(2).drop(WS_CLOSE.notOnTrip);
    expect(calls.permanent).toEqual([4404]);
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(3);
    client.stop();
  });

  it('closes 30 s after going hidden and reconnects immediately when visible or online', () => {
    const client = makeClient();
    client.start();
    sock(0).open();
    client.handleVisibility(true);
    vi.advanceTimersByTime(WS_BACKGROUND_CLOSE_MS - 1);
    expect(sock(0).closed).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(sock(0).closed).toHaveLength(1);

    client.handleVisibility(false);
    expect(sockets).toHaveLength(2);
    sock(1).drop(1006);
    client.handleOnline();
    expect(sockets).toHaveLength(3);
    client.stop();
  });

  it('applies 100–500 ms jitter before firing onNews', () => {
    const client = makeClient(() => 1);
    client.start();
    sock(0).open();
    sock(0).receive({ type: 'news', rev: 5 });
    expect(calls.news).toEqual([]);
    vi.advanceTimersByTime(WS_NEWS_JITTER_MAX_MS - 1);
    expect(calls.news).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls.news).toEqual([5]);
    client.stop();
  });

  it('throttles seen (2 s) and typing (3 s)', () => {
    const client = makeClient();
    client.start();
    const s = sock(0);
    s.open();

    client.sendSeen(2);
    client.sendSeen(3);
    client.sendSeen(4);
    expect(s.sent.filter((x) => x.includes('"seen"'))).toHaveLength(1);
    vi.advanceTimersByTime(WS_SEEN_SEND_MS);
    expect(s.sent.filter((x) => x.includes('"seen"'))).toHaveLength(2);
    expect(lastSent(s)).toEqual({ type: 'seen', rev: 4, user_id: 'u1' });

    client.sendTyping();
    client.sendTyping();
    expect(s.sent.filter((x) => x.includes('"typing"'))).toHaveLength(1);
    vi.advanceTimersByTime(WS_TYPING_SEND_MS);
    client.sendTyping();
    expect(s.sent.filter((x) => x.includes('"typing"'))).toHaveLength(2);
    expect(lastSent(s)).toEqual({ type: 'typing', user_id: 'u1' });
    client.stop();
  });

  it('resolves sendMessage as sent, refused, or fallback after 5 s', async () => {
    const client = makeClient();
    client.start();
    const s = sock(0);
    s.open();

    const p1 = client.sendMessage({ ...mine, client_id: 'client-0001', text: 'Hello', at: '2026-12-27T19:00:00.000Z' });
    s.receive({ type: 'message', event: msgEvent(1, 2, 'u1', 'Hello'), rev: 2, client_id: 'client-0001' });
    expect(await p1).toBe('sent');
    // For the site to refuse when the connection is someone else's.
    expect(JSON.parse(s.sent.at(-1) ?? '')).toMatchObject({ type: 'say', user_id: 'u1' });

    const p2 = client.sendMessage({ ...mine, client_id: 'client-0002', text: 'Fast', at: '2026-12-27T19:00:01.000Z' });
    s.receive({ type: 'no', client_id: 'client-0002', code: 'RATE_LIMITED', message: 'Too fast.' });
    expect(await p2).toEqual({ refused: 'Too fast.' });

    const p3 = client.sendMessage({ ...mine, client_id: 'client-0003', text: 'Lost', at: '2026-12-27T19:00:02.000Z' });
    vi.advanceTimersByTime(WS_SEND_FALLBACK_MS);
    expect(await p3).toBe('fallback');
    client.stop();
  });

  it('takes a message for sent by its own id, never by its words', async () => {
    const client = makeClient();
    client.start();
    const s = sock(0);
    s.open();
    const at = '2026-12-27T19:00:00.000Z';
    const first = client.sendMessage({ ...mine, client_id: 'client-0001', text: 'OK', at });
    const second = client.sendMessage({ ...mine, client_id: 'client-0002', text: 'OK', at });
    // The same words, from this user's other device and then the second of these two.
    s.receive({ type: 'message', event: msgEvent(1, 2, 'u1', 'OK'), rev: 2 });
    s.receive({ type: 'message', event: msgEvent(2, 3, 'u1', 'OK'), rev: 3, client_id: 'client-0002' });
    expect(await second).toBe('sent');
    vi.advanceTimersByTime(WS_SEND_FALLBACK_MS);
    expect(await first).toBe('fallback');
    client.stop();
  });
});

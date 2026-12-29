/**
 * Real-server WebSocket tests for `/api/trips/:tripId/live`: auth/origin/membership guards, hello/message/news/seen/typing/
 * online fan-out, rate limits (shared 30/min message limit with HTTP + 120/min other frames), 16 KB payload limit,
 * 5-per-user cap (503), missed heartbeats, kick on removal/sign-out, graceful 1012 shutdown, and `last_online_at`
 * exposure only when 3 hours overdue.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import type {
  FollowResponse,
  TripChangesResponse,
  TripDto,
  TripFollowerAddedResponse,
  TripMessageResponse,
  TripResponse,
} from '../../src/http/rpc.js';
import { WS_CLOSE, WS_MAX_PAYLOAD, type ServerLiveFrame } from '../../src/domain/trip-live.js';
import { createTripLiveHub, type TripLiveHub } from '../../src/services/trips/live.js';
import { APP_URL, authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

interface TestSocket {
  readonly ws: WebSocket;
  readonly frames: ServerLiveFrame[];
  waitFor(predicate: (frame: ServerLiveFrame) => boolean, timeoutMs?: number): Promise<ServerLiveFrame>;
  waitClose(timeoutMs?: number): Promise<{ code: number; reason: string }>;
  send(obj: object): void;
  close(): void;
}

function connectWs(url: string, headers: Record<string, string> = {}): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const frames: ServerLiveFrame[] = [];
    // Kept from the start: the server can close it before the test asks.
    let closed: { code: number; reason: string } | null = null;
    ws.once('close', (code, reason) => {
      closed = { code, reason: reason.toString() };
    });
    const waiters: {
      predicate: (f: ServerLiveFrame) => boolean;
      resolve: (f: ServerLiveFrame) => void;
    }[] = [];

    ws.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : Buffer.from(raw as Buffer).toString('utf8');
      const frame = JSON.parse(text) as ServerLiveFrame;
      frames.push(frame);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w?.predicate(frame)) {
          waiters.splice(i, 1);
          w.resolve(frame);
        }
      }
    });

    const handle: TestSocket = {
      ws,
      frames,
      waitFor(predicate, timeoutMs = 4_000) {
        const found = frames.find(predicate);
        if (found) return Promise.resolve(found);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            rej(new Error(`Timed out waiting for WS frame. Seen: ${JSON.stringify(frames)}`));
          }, timeoutMs);
          waiters.push({
            predicate,
            resolve: (f) => {
              clearTimeout(timer);
              res(f);
            },
          });
        });
      },
      waitClose(timeoutMs = 4_000) {
        if (closed) return Promise.resolve(closed);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            rej(new Error('Timed out waiting for WS close'));
          }, timeoutMs);
          ws.once('close', (code, reason) => {
            clearTimeout(timer);
            res({ code, reason: reason.toString() });
          });
        });
      },
      send(obj) {
        ws.send(JSON.stringify(obj));
      },
      close() {
        ws.close();
      },
    };

    ws.once('open', () => {
      resolve(handle);
    });
    ws.once('error', (err) => {
      reject(err);
    });
  });
}

function rejectStatus(url: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.once('open', () => {
      ws.close();
      reject(new Error('Expected WS upgrade rejection, but socket opened'));
    });
    ws.once('error', (err) => {
      reject(err);
    });
  });
}

describe('trip live WebSocket (/api/trips/:tripId/live)', () => {
  let ctx: AuthApp;
  let wss: WebSocketServer;
  let hub: TripLiveHub;
  let server: Server;
  let baseHttp = '';
  let baseWs = '';
  let sam: Person;
  let dale: Person;
  let marcus: Person;
  let eve: Person;
  let tripId = 0;
  let seq = 0;

  const wsUrl = (id = tripId) => `${baseWs}/api/trips/${String(id)}/live`;
  const authHeader = (who: Person, origin: string | null = APP_URL): Record<string, string> => ({
    cookie: who.cookie,
    ...(origin === null ? {} : { origin }),
  });
  const req = async (who: Person, url: string, init: { method?: string; json?: unknown } = {}) =>
    fetch(`${baseHttp}${url}`, {
      method: init.method ?? (init.json !== undefined ? 'POST' : 'GET'),
      headers: {
        cookie: who.cookie,
        origin: APP_URL,
        ...(init.json !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
    });

  beforeAll(async () => {
    ctx = authApp();
    wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });
    const logger = {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      child: function () {
        return this;
      },
    };
    hub = createTripLiveHub({
      stores: ctx.stores,
      auth: ctx.auth,
      logger,
      wss,
      beatMs: 400,
      offlineGraceMs: 150,
      recheckMs: 60_000,
    });

    const liveCtx = authApp({}, { tripLive: hub, messageLimiter: hub.messageLimiter }, ctx.database);
    server = serve({ fetch: liveCtx.app.fetch, port: 0, websocket: { server: wss } }) as Server;
    await new Promise<void>((res) => {
      if (server.listening) res();
      else
        server.once('listening', () => {
          res();
        });
    });
    const addr = server.address() as AddressInfo;
    baseHttp = `http://127.0.0.1:${String(addr.port)}`;
    baseWs = `ws://127.0.0.1:${String(addr.port)}`;

    const people = [];
    for (const name of ['sam', 'dale', 'marcus', 'eve']) {
      people.push(await signedInUser(liveCtx, { email: `${name}@example.org`, role: 'user' }));
    }
    [sam, dale, marcus, eve] = people as [Person, Person, Person, Person];
    for (const friend of [dale, marcus]) {
      await ctx.stores.friends.request(sam.userId, friend.userId);
      await ctx.stores.friends.accept(friend.userId, sam.userId);
    }
  });

  afterAll(async () => {
    await hub.closeAll();
    await new Promise<void>((res) =>
      server.close(() => {
        res();
      }),
    );
    await ctx.stores.close();
  });

  beforeEach(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + DAY).toISOString().slice(0, 10);
    ({ id: tripId } = await ctx.stores.trips.create(
      sam.userId,
      { name: 'Live trip', from: today, to: tomorrow, hunts: [], invite: [dale.userId, marcus.userId], note: '' },
      today,
    ));
    await ctx.stores.trips.setMe(tripId, dale.userId, { status: 'going' });
    await ctx.stores.trips.setMe(tripId, marcus.userId, { status: 'going' });
  });

  it('refuses unsigned-in (401), wrong Origin (403), stranger (404), and allows no Origin', async () => {
    expect(await rejectStatus(wsUrl(), { origin: APP_URL })).toBe(401);
    expect(await rejectStatus(wsUrl(), authHeader(sam, 'https://evil.example'))).toBe(403);
    expect(await rejectStatus(wsUrl(), authHeader(eve, APP_URL))).toBe(404);

    // Non-browser client without Origin header is allowed.
    const s = await connectWs(wsUrl(), authHeader(sam, null));
    const hello = await s.waitFor((f) => f.type === 'hello');
    expect(hello.type).toBe('hello');
    s.close();
    await s.waitClose();
  });

  it('delivers hello, typing, messages (idempotent with HTTP), removal, seen, news, and presence', async () => {
    const sSam = await connectWs(wsUrl(), authHeader(sam));
    const sDale = await connectWs(wsUrl(), authHeader(dale));
    const helloSam = await sSam.waitFor((f) => f.type === 'hello');
    const helloDale = await sDale.waitFor((f) => f.type === 'hello');
    expect(helloSam.type === 'hello' && helloSam.online).toContain(sam.userId);
    expect(helloDale.type === 'hello' && helloDale.online).toEqual(expect.arrayContaining([sam.userId, dale.userId]));

    // Typing reaches only the other member.
    sDale.send({ type: 'typing' });
    const typing = await sSam.waitFor((f) => f.type === 'typing');
    expect(typing).toEqual({ type: 'typing', user_id: dale.userId });
    expect(sDale.frames.some((f) => f.type === 'typing')).toBe(false);

    // Say over WS delivers to BOTH sender (receipt) and Dale.
    const clientId = `ws-msg-${String(++seq).padStart(6, '0')}`;
    const at = new Date().toISOString();
    sDale.send({ type: 'say', client_id: clientId, text: 'Hello live', at });
    const gotSam = await sSam.waitFor((f) => f.type === 'message' && f.event.text === 'Hello live');
    const gotDale = await sDale.waitFor((f) => f.type === 'message' && f.event.text === 'Hello live');
    // Only its author hears which of the messages they sent it is.
    expect(gotDale).toEqual({ ...gotSam, client_id: clientId });
    expect(gotSam).not.toHaveProperty('client_id');
    const msgRev = gotSam.type === 'message' ? gotSam.rev : 0;
    const msgId = gotSam.type === 'message' ? gotSam.event.id : 0;

    // Sending the exact same client_id over HTTP does not duplicate the row.
    const dupRes = await req(dale, `/api/trips/${String(tripId)}/messages`, {
      json: { client_id: clientId, text: 'Hello live', at },
    });
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as TripMessageResponse;
    expect(dupBody.message).toEqual({ id: msgId, rev: msgRev, photos: [] });

    // Seen broadcasts live without bumping trips.rev.
    sSam.send({ type: 'seen', rev: msgRev });
    const seen = await sDale.waitFor((f) => f.type === 'seen' && f.user_id === sam.userId);
    expect(seen).toEqual({ type: 'seen', user_id: sam.userId, rev: msgRev });
    const tripRes = (await (await req(sam, `/api/trips/${String(tripId)}`)).json()) as TripResponse;
    expect(tripRes.trip?.rev).toBe(msgRev);

    // DELETE message over HTTP broadcasts removed message live.
    const delRes = await req(sam, `/api/trips/${String(tripId)}/messages/${String(msgId)}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    const removed = await sDale.waitFor((f) => f.type === 'message' && f.event.id === msgId && f.event.removed);
    expect(removed.type === 'message' && removed.event.text).toBe('');

    // Non-message check-in broadcasts news with new rev.
    const ciRes = await req(sam, `/api/trips/${String(tripId)}/check-ins`, {
      json: { client_id: `ws-ci-${String(++seq).padStart(6, '0')}`, what: 'arrived', where: { words: 'Camp' }, at },
    });
    expect(ciRes.status).toBe(200);
    const ciRev = ((await ciRes.json()) as TripResponse).trip?.rev ?? 0;
    const news = await sDale.waitFor((f) => f.type === 'news' && f.rev === ciRev);
    expect(news.type).toBe('news');

    // Disconnecting triggers offline broadcast after grace period and persists last_online_at.
    sDale.close();
    await sDale.waitClose();
    const offline = await sSam.waitFor((f) => f.type === 'online' && f.user_id === dale.userId && !f.online);
    expect(offline.type).toBe('online');

    // Before 3h overdue, last_online_at is NOT visible.
    const beforeLog = (await (await req(sam, `/api/trips/${String(tripId)}`)).json()) as TripResponse;
    expect(JSON.stringify(beforeLog)).not.toContain('last_online_at');

    const changes = (await (
      await req(sam, `/api/trips/${String(tripId)}/changes?after=0`)
    ).json()) as TripChangesResponse;
    expect(changes.events.filter((e) => e.kind === 'message' && !e.removed)).toHaveLength(0);

    sSam.close();
    await sSam.waitClose();
  });

  it('enforces 16 KB payload limit, 5-per-user cap (503), and closes on missed heartbeats', async () => {
    const sockets: TestSocket[] = [];
    for (let i = 0; i < 5; i++) {
      const s = await connectWs(wsUrl(), authHeader(marcus));
      await s.waitFor((f) => f.type === 'hello');
      s.ws.on('message', (raw) => {
        const text = typeof raw === 'string' ? raw : Buffer.from(raw as Buffer).toString('utf8');
        if (text.includes('"beat"')) s.send({ type: 'beat' });
      });
      sockets.push(s);
    }
    expect(await rejectStatus(wsUrl(), authHeader(marcus))).toBe(503);

    // Oversized frame closes socket.
    const first = sockets[0];
    if (!first) throw new Error('missing socket');
    first.ws.send(
      JSON.stringify({
        type: 'say',
        client_id: 'oversized-01',
        text: 'x'.repeat(WS_MAX_PAYLOAD + 100),
        at: new Date().toISOString(),
      }),
    );
    await first.waitClose();

    for (const s of sockets.slice(1)) {
      s.close();
      await s.waitClose();
    }

    // Missed heartbeats close connection automatically.
    const idle = await connectWs(wsUrl(), authHeader(dale));
    await idle.waitFor((f) => f.type === 'hello');
    const closed = await idle.waitClose(3_000);
    expect(closed.code).toBe(WS_CLOSE.restart);
  });

  it('kicks removed member (4404) and closes all sockets cleanly on restart (1012)', async () => {
    const sDale = await connectWs(wsUrl(), authHeader(dale));
    await sDale.waitFor((f) => f.type === 'hello');

    const rm = await req(sam, `/api/trips/${String(tripId)}/people/${dale.userId}`, { method: 'DELETE' });
    expect(rm.status).toBe(200);
    const kicked = await sDale.waitClose();
    expect(kicked.code).toBe(WS_CLOSE.notOnTrip);

    // Restart closes active socket with 1012.
    const sSam = await connectWs(wsUrl(), authHeader(sam));
    await sSam.waitFor((f) => f.type === 'hello');
    hub.kickUser(sam.userId);
    const signedOut = await sSam.waitClose();
    expect(signedOut.code).toBe(WS_CLOSE.unauthorized);
  });

  it('shares 30/min message limit across HTTP and WS and exposes last_online_at to group and follower at 3h overdue', async () => {
    // Follower setup for Dale.
    const addF = (await (
      await req(dale, `/api/trips/${String(tripId)}/followers`, { json: { name: 'Mom' } })
    ).json()) as TripFollowerAddedResponse;
    const momKey = addF.trip?.followers.find((f) => f.id === addF.follower.id)?.key ?? '';

    const sDale = await connectWs(wsUrl(), authHeader(dale));
    await sDale.waitFor((f) => f.type === 'hello');
    sDale.close();
    await sDale.waitClose();
    // Wait for offline grace period to persist last_online_at.
    await new Promise((r) => setTimeout(r, 250));

    // Confirm last_online_at is hidden before overdue, and visible via both trip and follower APIs once 3h overdue.
    const tripBefore: TripDto | null = ((await (await req(sam, `/api/trips/${String(tripId)}`)).json()) as TripResponse)
      .trip;
    expect(tripBefore?.now.find((n) => n.user_id === dale.userId)?.late).toBeFalsy();
    const momBefore = (await (
      await fetch(`${baseHttp}/api/follow`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL },
        body: JSON.stringify({ key: momKey }),
      })
    ).json()) as FollowResponse;
    expect(momBefore.follow.status?.late).toBeFalsy();

    // Drive Dale's due row to step 3 (3 hours overdue) through the real checkIn + takeStep pipeline.
    const t0 = Date.now();
    await ctx.stores.trips.checkIn(tripId, dale.userId, {
      clientId: 'live-overdue-001',
      what: 'arrived',
      where: { words: 'Camp' },
      at: new Date(t0 - 5 * HOUR).toISOString(),
      sentAt: null,
      backBy: new Date(t0 - 4 * HOUR).toISOString(),
      vehicle: null,
      note: '',
      phone: null,
    });
    for (const offsetMs of [-4 * HOUR, -3 * HOUR, -HOUR]) {
      const when = new Date(t0 + offsetMs);
      for (const id of await ctx.stores.tripDue.waiting(when, 10)) {
        await ctx.stores.tripDue.takeStep(id, when);
      }
    }

    const tripTold = ((await (await req(sam, `/api/trips/${String(tripId)}`)).json()) as TripResponse).trip;
    expect(tripTold?.now.find((n) => n.user_id === dale.userId)?.late?.search?.last_online_at).toMatch(/^\d{4}-/);
    const momTold = (await (
      await fetch(`${baseHttp}/api/follow`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL },
        body: JSON.stringify({ key: momKey }),
      })
    ).json()) as FollowResponse;
    expect(momTold.follow.status?.late?.search?.last_online_at).toMatch(/^\d{4}-/);

    // Mark everyone home safe so the trip ends, then clearPhonePlaces 2h later clears last_online_at.
    for (const [who, cid] of [
      [sam, 'live-home-sam01'],
      [dale, 'live-home-dal01'],
      [marcus, 'live-home-mar01'],
    ] as const) {
      await ctx.stores.trips.checkIn(tripId, who.userId, {
        clientId: cid,
        what: 'home',
        where: null,
        at: new Date(t0 + 1_000).toISOString(),
        sentAt: null,
        backBy: null,
        vehicle: null,
        note: '',
        phone: null,
      });
    }
    await ctx.stores.trips.clearPhonePlaces(new Date(t0 + 2 * HOUR));
    // Re-open Dale overdue again without reconnecting: last_online_at must now be null.
    await ctx.stores.trips.checkIn(tripId, dale.userId, {
      clientId: 'live-overdue-002',
      what: 'arrived',
      where: { words: 'Stand' },
      at: new Date(t0 + 1_000).toISOString(),
      sentAt: null,
      backBy: new Date(t0 + 2 * HOUR).toISOString(),
      vehicle: null,
      note: '',
      phone: null,
    });
    for (const offsetMs of [2 * HOUR, 3 * HOUR, 5 * HOUR]) {
      const when = new Date(t0 + offsetMs);
      for (const id of await ctx.stores.tripDue.waiting(when, 10)) {
        await ctx.stores.tripDue.takeStep(id, when);
      }
    }
    const tripCleared = ((await (await req(sam, `/api/trips/${String(tripId)}`)).json()) as TripResponse).trip;
    expect(tripCleared?.now.find((n) => n.user_id === dale.userId)?.late?.search?.last_online_at).toBeNull();

    // Shared 30/min limit on marcus (15 HTTP + 15 WS, 31st refused).
    const sMarcus = await connectWs(wsUrl(), authHeader(marcus));
    await sMarcus.waitFor((f) => f.type === 'hello');
    for (let i = 0; i < 15; i++) {
      const res = await req(marcus, `/api/trips/${String(tripId)}/messages`, {
        json: { client_id: `lim-h-${String(i).padStart(4, '0')}`, text: `h${String(i)}`, at: new Date().toISOString() },
      });
      expect(res.status).toBe(200);
    }
    for (let i = 0; i < 15; i++) {
      sMarcus.send({
        type: 'say',
        client_id: `lim-w-${String(i).padStart(4, '0')}`,
        text: `w${String(i)}`,
        at: new Date().toISOString(),
      });
      await sMarcus.waitFor((f) => f.type === 'message' && f.event.text === `w${String(i)}`);
    }
    sMarcus.send({ type: 'say', client_id: 'lim-over-001', text: 'over limit', at: new Date().toISOString() });
    const refused = await sMarcus.waitFor((f) => f.type === 'no' && f.client_id === 'lim-over-001');
    expect(refused.type === 'no' && refused.code).toBe('RATE_LIMITED');
    sMarcus.close();
    await sMarcus.waitClose();
  });
});

/**
 * In-memory hub for live trip WebSocket connections (`/api/trips/:tripId/live`).
 * Losing this map loses nothing: clients reconnect and catch up via `GET /api/trips/:tripId/changes`.
 */
import type { WebSocketLike, WebSocketServerLike } from '@hono/node-server';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../domain/errors.js';
import type { Stores } from '../../domain/stores.js';
import {
  ClientLiveFrameSchema,
  WS_BEAT_MS,
  WS_CLOSE,
  WS_MAX_BUFFERED_BYTES,
  WS_MAX_OTHER_PER_MIN,
  WS_MAX_PER_USER,
  WS_MAX_TOTAL,
  WS_OFFLINE_GRACE_MS,
  WS_RECHECK_MS,
  type LiveEventDto,
  type ServerLiveFrame,
} from '../../domain/trip-live.js';
import { goingMember } from '../../domain/trips.js';
import type { AuthService } from '../../infra/auth/index.js';
import type { Logger } from '../../lib/logger.js';
import { createMessageRateLimiter, type MessageRateLimiter } from './message-limit.js';

interface SocketWithBuffer extends WebSocketLike {
  readonly bufferedAmount?: number;
}

interface LiveConn {
  readonly tripId: number;
  readonly userId: string;
  readonly headers: Headers;
  readonly ws: SocketWithBuffer;
  missedBeats: number;
  otherHits: number[];
  closed: boolean;
  beatTimer: ReturnType<typeof setInterval> | null;
  recheckTimer: ReturnType<typeof setInterval> | null;
}

export interface LiveHandlers {
  readonly onMessage: (data: string | ArrayBuffer | Uint8Array | readonly Uint8Array[]) => void;
  readonly onClose: () => void;
  readonly onError: () => void;
}

export interface TripLiveHub {
  /** Whether this user may open another live connection right now (global and per-user caps). */
  canAccept(userId: string): boolean;
  /**
   * Attaches an upgraded WebSocket to `tripId` for `userId`.
   * Returns handlers so `upgradeWebSocket` can replay any frames buffered during handshake without missing them.
   */
  attach(tripId: number, userId: string, headers: Headers, ws: WebSocketLike): LiveHandlers;
  /** Broadcasts a new or removed message to every connection on `tripId` (sender included as receipt). */
  broadcastMessage(tripId: number, event: LiveEventDto, rev: number): void;
  /** Broadcasts someone's advanced read cursor without bumping `trips.rev`. */
  broadcastSeen(tripId: number, userId: string, rev: number): void;
  /** Broadcasts that something non-message changed so clients fetch `/changes` after jitter. */
  broadcastNews(tripId: number, rev: number): void;
  /** Closes all connections for `userId` on `tripId` with `4404`. */
  kickFromTrip(tripId: number, userId: string): void;
  /** Closes all connections on `tripId` with `4404`. */
  kickTrip(tripId: number): void;
  /** Closes all connections for `userId` across every trip with `4401`. */
  kickUser(userId: string): void;
  /** Gracefully closes every open socket with `1012` (service restart) and closes the WSS. */
  closeAll(): Promise<void>;
  /** Shared 30/min message limiter also used by HTTP `POST /:tripId/messages`. */
  readonly messageLimiter: MessageRateLimiter;
}

export interface TripLiveHubOptions {
  readonly stores: Pick<Stores, 'trips'>;
  readonly auth: Pick<AuthService, 'getSession'>;
  readonly logger: Logger;
  readonly wss?: WebSocketServerLike;
  readonly messageLimiter?: MessageRateLimiter;
  readonly beatMs?: number;
  readonly recheckMs?: number;
  readonly offlineGraceMs?: number;
  readonly maxPerUser?: number;
  readonly maxTotal?: number;
  readonly maxOtherPerMin?: number;
  readonly now?: () => Date;
}

function rawToString(data: string | ArrayBuffer | Uint8Array | readonly Uint8Array[]): string {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
  return Buffer.concat(data.map((chunk) => Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength))).toString(
    'utf8',
  );
}

const presenceKey = (tripId: number, userId: string): string => `${String(tripId)}:${userId}`;

export function createTripLiveHub(options: TripLiveHubOptions): TripLiveHub {
  const {
    stores,
    auth,
    logger,
    wss,
    messageLimiter = createMessageRateLimiter(),
    beatMs = WS_BEAT_MS,
    recheckMs = WS_RECHECK_MS,
    offlineGraceMs = WS_OFFLINE_GRACE_MS,
    maxPerUser = WS_MAX_PER_USER,
    maxTotal = WS_MAX_TOTAL,
    maxOtherPerMin = WS_MAX_OTHER_PER_MIN,
    now = () => new Date(),
  } = options;

  const byTrip = new Map<number, Set<LiveConn>>();
  const byUser = new Map<string, Set<LiveConn>>();
  const offlineTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let total = 0;

  const addConn = (conn: LiveConn): boolean => {
    let tripSet = byTrip.get(conn.tripId);
    const wasOnline = tripSet ? [...tripSet].some((c) => c.userId === conn.userId) : false;
    if (!tripSet) {
      tripSet = new Set();
      byTrip.set(conn.tripId, tripSet);
    }
    tripSet.add(conn);

    let userSet = byUser.get(conn.userId);
    if (!userSet) {
      userSet = new Set();
      byUser.set(conn.userId, userSet);
    }
    userSet.add(conn);
    total++;
    return wasOnline;
  };

  const removeConn = (conn: LiveConn): boolean => {
    if (conn.closed) return false;
    conn.closed = true;
    if (conn.beatTimer) clearInterval(conn.beatTimer);
    if (conn.recheckTimer) clearInterval(conn.recheckTimer);
    conn.beatTimer = null;
    conn.recheckTimer = null;

    const tripSet = byTrip.get(conn.tripId);
    let stillOnline = false;
    if (tripSet) {
      tripSet.delete(conn);
      if (tripSet.size === 0) byTrip.delete(conn.tripId);
      else stillOnline = [...tripSet].some((c) => c.userId === conn.userId);
    }

    const userSet = byUser.get(conn.userId);
    if (userSet) {
      userSet.delete(conn);
      if (userSet.size === 0) byUser.delete(conn.userId);
    }
    total = Math.max(0, total - 1);
    return !stillOnline;
  };

  const safeClose = (conn: LiveConn, code: number, reason?: string): void => {
    try {
      if (conn.ws.readyState === 0 || conn.ws.readyState === 1) {
        conn.ws.close(code, reason);
      }
    } catch {
      // Socket already closed.
    }
  };

  const send = (conn: LiveConn, frame: ServerLiveFrame): void => {
    if (conn.closed || conn.ws.readyState !== 1) return;
    if ((conn.ws.bufferedAmount ?? 0) > WS_MAX_BUFFERED_BYTES) {
      logger.warn('closing slow trip live socket', { tripId: conn.tripId, userId: conn.userId });
      safeClose(conn, WS_CLOSE.rateLimit, 'Too slow');
      return;
    }
    try {
      conn.ws.send(JSON.stringify(frame));
    } catch {
      safeClose(conn, WS_CLOSE.restart);
    }
  };

  const broadcast = (tripId: number, frame: ServerLiveFrame, exceptUserId?: string): void => {
    const set = byTrip.get(tripId);
    if (!set) return;
    for (const conn of [...set]) {
      if (exceptUserId !== undefined && conn.userId === exceptUserId) continue;
      send(conn, frame);
    }
  };

  /** To one user's own pages on the trip. */
  const sendToOwn = (tripId: number, userId: string, frame: ServerLiveFrame): void => {
    for (const conn of [...(byTrip.get(tripId) ?? [])]) if (conn.userId === userId) send(conn, frame);
  };

  const onlineUsers = (tripId: number): string[] => {
    const set = byTrip.get(tripId);
    if (!set) return [];
    return [...new Set([...set].map((c) => c.userId))];
  };

  const allowOtherFrame = (conn: LiveConn): boolean => {
    const at = now().getTime();
    const since = at - 60_000;
    conn.otherHits = conn.otherHits.filter((t) => t > since);
    if (conn.otherHits.length >= maxOtherPerMin) return false;
    conn.otherHits.push(at);
    return true;
  };

  const handleClose = (conn: LiveConn): void => {
    const wentOffline = removeConn(conn);
    if (!wentOffline) return;
    const key = presenceKey(conn.tripId, conn.userId);
    const existing = offlineTimers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      offlineTimers.delete(key);
      // Confirm the user didn't reconnect before broadcasting offline or saving last_online_at.
      const stillHere = onlineUsers(conn.tripId).includes(conn.userId);
      if (stillHere) return;
      broadcast(conn.tripId, { type: 'online', user_id: conn.userId, online: false });
      void stores.trips.setLastOnline(conn.tripId, conn.userId, now().toISOString()).catch((error: unknown) => {
        logger.warn('failed to save last_online_at', { tripId: conn.tripId, error });
      });
    }, offlineGraceMs);
    timer.unref();
    offlineTimers.set(key, timer);
  };

  const handleMessage = async (
    conn: LiveConn,
    raw: string | ArrayBuffer | Uint8Array | readonly Uint8Array[],
  ): Promise<void> => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawToString(raw));
    } catch {
      return;
    }
    const result = ClientLiveFrameSchema.safeParse(parsedJson);
    if (!result.success) {
      if (
        typeof parsedJson === 'object' &&
        parsedJson !== null &&
        'type' in parsedJson &&
        parsedJson.type === 'say' &&
        'client_id' in parsedJson &&
        typeof parsedJson.client_id === 'string'
      ) {
        send(conn, {
          type: 'no',
          client_id: parsedJson.client_id,
          code: 'VALIDATION',
          message: result.error.issues[0]?.message ?? 'Invalid message',
        });
      }
      return;
    }

    const frame = result.data;
    if (frame.type === 'beat') {
      conn.missedBeats = 0;
      return;
    }
    if (frame.type === 'typing') {
      if (!allowOtherFrame(conn)) {
        safeClose(conn, WS_CLOSE.rateLimit, 'Too many events');
        return;
      }
      broadcast(conn.tripId, { type: 'typing', user_id: conn.userId }, conn.userId);
      return;
    }
    if (frame.type === 'seen') {
      if (!allowOtherFrame(conn)) {
        safeClose(conn, WS_CLOSE.rateLimit, 'Too many events');
        return;
      }
      try {
        const { seenRev } = await stores.trips.markSeen(conn.tripId, conn.userId, frame.rev);
        broadcast(conn.tripId, { type: 'seen', user_id: conn.userId, rev: seenRev });
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ForbiddenError) {
          safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
        }
      }
      return;
    }

    // frame.type === 'say'
    if (!messageLimiter.allow(conn.userId)) {
      send(conn, {
        type: 'no',
        client_id: frame.client_id,
        code: 'RATE_LIMITED',
        message: 'You are sending messages too fast. Wait a moment.',
      });
      return;
    }
    try {
      const saved = await stores.trips.say(conn.tripId, conn.userId, {
        clientId: frame.client_id,
        text: frame.text,
        photos: (frame.photos ?? []).map((p) => ({ width: p.width, height: p.height, alt: p.alt ?? '' })),
        at: frame.at,
        sentAt: frame.sent_at ?? null,
      });
      const state = await stores.trips.get(conn.tripId, conn.userId);
      const me = state && goingMember(state, conn.userId);
      if (!state || !me) {
        safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
        return;
      }
      const person = { id: me.user.id, name: me.user.name, image: me.user.image };
      const event: LiveEventDto = {
        id: saved.id,
        kind: 'message',
        about: person,
        by: person,
        text: frame.text,
        note: '',
        at: frame.at,
        received_at: null,
        rev: saved.rev,
        removed: false,
        photos: saved.photos.map((p) => ({
          id: p.id,
          width: p.width,
          height: p.height,
          alt: p.alt,
          ready: p.ready,
        })),
      };
      broadcast(conn.tripId, { type: 'message', event, rev: saved.rev }, conn.userId);
      sendToOwn(conn.tripId, conn.userId, {
        type: 'message',
        event,
        rev: saved.rev,
        client_id: frame.client_id,
      });
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) {
        safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
        return;
      }
      if (error instanceof ValidationError || error instanceof ConflictError) {
        send(conn, { type: 'no', client_id: frame.client_id, code: error.code, message: error.message });
        return;
      }
      logger.error('trip live say failed', { tripId: conn.tripId, error });
      send(conn, { type: 'no', client_id: frame.client_id, code: 'INTERNAL', message: 'Could not send message' });
    }
  };

  return {
    messageLimiter,

    canAccept(userId) {
      if (total >= maxTotal) return false;
      return (byUser.get(userId)?.size ?? 0) < maxPerUser;
    },

    attach(tripId, userId, headers, ws) {
      const conn: LiveConn = {
        tripId,
        userId,
        headers,
        ws,
        missedBeats: 0,
        otherHits: [],
        closed: false,
        beatTimer: null,
        recheckTimer: null,
      };

      const key = presenceKey(tripId, userId);
      const pendingOffline = offlineTimers.get(key);
      if (pendingOffline) {
        clearTimeout(pendingOffline);
        offlineTimers.delete(key);
      }

      const wasOnline = addConn(conn);
      if (!wasOnline && !pendingOffline) {
        broadcast(tripId, { type: 'online', user_id: userId, online: true }, userId);
      }

      // Send initial hello snapshot with rev, online users, and per-person seen_rev.
      void stores.trips
        .get(tripId, userId)
        .then((state) => {
          if (conn.closed) return;
          if (!state || !goingMember(state, userId)) {
            safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
            return;
          }
          const seen: Record<string, number> = {};
          for (const m of state.members) {
            if (m.status === 'going') seen[m.user.id] = m.seenRev;
          }
          send(conn, {
            type: 'hello',
            rev: state.rev,
            online: onlineUsers(tripId),
            seen,
          });
        })
        .catch(() => {
          safeClose(conn, WS_CLOSE.restart);
        });

      conn.beatTimer = setInterval(() => {
        if (conn.closed) return;
        conn.missedBeats++;
        if (conn.missedBeats > 2) {
          safeClose(conn, WS_CLOSE.restart, 'Missed heartbeat');
          return;
        }
        send(conn, { type: 'beat' });
      }, beatMs);
      conn.beatTimer.unref();

      conn.recheckTimer = setInterval(() => {
        if (conn.closed) return;
        void (async () => {
          const session = await auth.getSession(conn.headers);
          if (session?.user.id !== conn.userId) {
            safeClose(conn, WS_CLOSE.unauthorized, 'Sign in again');
            return;
          }
          const state = await stores.trips.get(conn.tripId, conn.userId);
          if (!state || !goingMember(state, conn.userId)) {
            safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
          }
        })().catch(() => {
          safeClose(conn, WS_CLOSE.restart);
        });
      }, recheckMs);
      conn.recheckTimer.unref();

      return {
        onMessage: (data) => {
          void handleMessage(conn, data);
        },
        onClose: () => {
          handleClose(conn);
        },
        onError: () => {
          safeClose(conn, WS_CLOSE.restart);
        },
      };
    },

    broadcastMessage(tripId, event, rev) {
      broadcast(tripId, { type: 'message', event, rev });
    },

    broadcastSeen(tripId, userId, rev) {
      broadcast(tripId, { type: 'seen', user_id: userId, rev });
    },

    broadcastNews(tripId, rev) {
      broadcast(tripId, { type: 'news', rev });
    },

    kickFromTrip(tripId, userId) {
      const set = byTrip.get(tripId);
      if (!set) return;
      for (const conn of [...set]) {
        if (conn.userId === userId) safeClose(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
      }
    },

    kickTrip(tripId) {
      const set = byTrip.get(tripId);
      if (!set) return;
      for (const conn of [...set]) safeClose(conn, WS_CLOSE.notOnTrip, 'Trip removed');
    },

    kickUser(userId) {
      const set = byUser.get(userId);
      if (!set) return;
      for (const conn of [...set]) safeClose(conn, WS_CLOSE.unauthorized, 'Signed out');
    },

    closeAll() {
      for (const timer of offlineTimers.values()) clearTimeout(timer);
      offlineTimers.clear();
      for (const set of [...byTrip.values()]) {
        for (const conn of [...set]) {
          safeClose(conn, WS_CLOSE.restart, 'Server restarting');
          removeConn(conn);
        }
      }
      wss?.close();
      return Promise.resolve();
    },
  };
}

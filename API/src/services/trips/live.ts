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
  WS_GOODBYE_MS,
  WS_MAX_BUFFERED_BYTES,
  WS_MAX_FRAMES_PER_MIN,
  WS_MAX_PER_USER,
  WS_MAX_TOTAL,
  WS_OFFLINE_GRACE_MS,
  WS_RECHECK_MS,
  type LiveEventDto,
  type ServerLiveFrame,
} from '../../domain/trip-live.js';
import { heardLateAt, type TripEventState } from '../../domain/trip-events.js';
import { goingMember, type TripState } from '../../domain/trips.js';
import type { AuthService } from '../../infra/auth/index.js';
import type { Logger } from '../../lib/logger.js';
import { createMessageRateLimiter, type MessageRateLimiter } from './message-limit.js';

interface LiveSocket extends WebSocketLike {
  readonly bufferedAmount?: number;
  /** Drops the connection without a goodbye (`ws`). */
  readonly terminate?: () => void;
}

/** Who connects: a socket ends with the sign-in it was opened with. */
export interface LiveUser {
  readonly userId: string;
  readonly sessionId: string;
}

interface LiveConn {
  readonly tripId: number;
  readonly userId: string;
  readonly sessionId: string;
  readonly headers: Headers;
  readonly ws: LiveSocket;
  missedBeats: number;
  frameHits: number[];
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
   * Attaches an upgraded WebSocket to `tripId` for this user, unless others took the last place since `canAccept`.
   * Returns handlers so `upgradeWebSocket` can replay any frames buffered during handshake without missing them.
   */
  attach(tripId: number, user: LiveUser, headers: Headers, ws: WebSocketLike): LiveHandlers;
  /** Broadcasts a message as it is stored now to every connection on `tripId` (sender included as receipt). */
  broadcastMessage(tripId: number, event: TripEventState): void;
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
  readonly auth: Pick<AuthService, 'getSession' | 'onSessionEnded'>;
  readonly logger: Logger;
  readonly wss?: WebSocketServerLike;
  readonly messageLimiter?: MessageRateLimiter;
  readonly beatMs?: number;
  readonly recheckMs?: number;
  readonly offlineGraceMs?: number;
  readonly maxPerUser?: number;
  readonly maxTotal?: number;
  readonly maxFramesPerMin?: number;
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

/** A message as everyone on the trip reads it, the same as in the log (`eventDto`). */
const messageDto = (e: TripEventState): LiveEventDto => ({
  id: e.id,
  kind: 'message',
  about: { id: e.about.id, name: e.about.name, image: e.about.image },
  by: e.by && { id: e.by.id, name: e.by.name, image: e.by.image },
  text: e.removed ? '' : e.note,
  note: '',
  at: e.at,
  received_at: heardLateAt(e),
  rev: e.rev,
  removed: e.removed,
  photos: e.removed
    ? []
    : (e.photos ?? []).map((p) => ({ id: p.id, width: p.width, height: p.height, alt: p.alt, ready: p.ready })),
});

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
    maxFramesPerMin = WS_MAX_FRAMES_PER_MIN,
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

  /**
   * Says goodbye, and closes the socket for good soon after: the other side could hold it open for 30 seconds by not
   * answering, while its place is free for the next one.
   */
  const sayGoodbye = (ws: LiveSocket, code: number, reason?: string): void => {
    try {
      if (ws.readyState === 0 || ws.readyState === 1) ws.close(code, reason);
    } catch {
      // Socket already closed.
    }
    const timer = setTimeout(() => {
      if (ws.readyState !== 3) ws.terminate?.();
    }, WS_GOODBYE_MS);
    timer.unref();
  };

  /** Ends a connection at once: nothing more goes to it or is taken from it. */
  const end = (conn: LiveConn, code: number, reason?: string): void => {
    sayGoodbye(conn.ws, code, reason);
    handleClose(conn);
  };

  const send = (conn: LiveConn, frame: ServerLiveFrame): void => {
    if (conn.closed || conn.ws.readyState !== 1) return;
    if ((conn.ws.bufferedAmount ?? 0) > WS_MAX_BUFFERED_BYTES) {
      logger.warn('closing slow trip live socket', { tripId: conn.tripId, userId: conn.userId });
      // A goodbye would wait behind everything it hasn't taken yet, and keep that in memory.
      if (conn.ws.terminate) conn.ws.terminate();
      else sayGoodbye(conn.ws, WS_CLOSE.rateLimit, 'Too slow');
      handleClose(conn);
      return;
    }
    try {
      conn.ws.send(JSON.stringify(frame));
    } catch {
      end(conn, WS_CLOSE.restart);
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

  const allowFrame = (conn: LiveConn): boolean => {
    const at = now().getTime();
    const since = at - 60_000;
    conn.frameHits = conn.frameHits.filter((t) => t > since);
    if (conn.frameHits.length >= maxFramesPerMin) return false;
    conn.frameHits.push(at);
    return true;
  };

  /** The trip, while its user is still signed in and going; ends the connection otherwise. */
  const stillAllowed = async (conn: LiveConn): Promise<TripState | null> => {
    const session = await auth.getSession(conn.headers);
    if (session?.user.id !== conn.userId) {
      end(conn, WS_CLOSE.unauthorized, 'Sign in again');
      return null;
    }
    const state = await stores.trips.get(conn.tripId, conn.userId);
    if (state && goingMember(state, conn.userId)) return state;
    end(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
    return null;
  };

  /** Safe to call again: only the first call for a connection does anything. */
  function handleClose(conn: LiveConn): void {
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
  }

  // Every way a sign-in ends: signing out, "sign out everywhere", a new password, a deleted or suspended account.
  auth.onSessionEnded(({ id, userId }) => {
    for (const conn of [...(byUser.get(userId) ?? [])]) {
      if (conn.sessionId === id) end(conn, WS_CLOSE.unauthorized, 'Signed out');
    }
  });

  const handleMessage = async (
    conn: LiveConn,
    raw: string | ArrayBuffer | Uint8Array | readonly Uint8Array[],
  ): Promise<void> => {
    if (conn.closed) return;
    // Every frame counts, before any work on it: one that makes no sense costs as much as one that does.
    if (!allowFrame(conn)) {
      end(conn, WS_CLOSE.rateLimit, 'Too many events');
      return;
    }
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
      broadcast(conn.tripId, { type: 'typing', user_id: conn.userId }, conn.userId);
      return;
    }
    if (frame.type === 'seen') {
      try {
        const { seenRev } = await stores.trips.markSeen(conn.tripId, conn.userId, frame.rev);
        broadcast(conn.tripId, { type: 'seen', user_id: conn.userId, rev: seenRev });
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ForbiddenError) {
          end(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
        }
      }
      return;
    }

    // frame.type === 'say'
    if (frame.user_id !== undefined && frame.user_id !== conn.userId) {
      // Written by whoever was signed in here before: never said in this user's name.
      end(conn, WS_CLOSE.unauthorized, 'Someone else is signed in');
      return;
    }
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
      const message = { type: 'message', event: messageDto(saved.event), rev: saved.event.rev } as const;
      const receipt = { ...message, client_id: frame.client_id };
      if (saved.created) {
        broadcast(conn.tripId, message, conn.userId);
        sendToOwn(conn.tripId, conn.userId, receipt);
      } else {
        // Sent before: the others have it. Its author's page still waits to hear that it arrived.
        send(conn, receipt);
      }
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ForbiddenError) {
        end(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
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

  const canAccept = (userId: string): boolean => total < maxTotal && (byUser.get(userId)?.size ?? 0) < maxPerUser;

  return {
    messageLimiter,
    canAccept,

    attach(tripId, { userId, sessionId }, headers, ws) {
      // Again: several can pass the first check together, before any of them is counted.
      if (!canAccept(userId)) {
        sayGoodbye(ws, WS_CLOSE.rateLimit, 'Too many connections');
        return { onMessage: () => undefined, onClose: () => undefined, onError: () => undefined };
      }
      const conn: LiveConn = {
        tripId,
        userId,
        sessionId,
        headers,
        ws,
        missedBeats: 0,
        frameHits: [],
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

      // Send initial hello snapshot with rev, online users, and per-person seen_rev. The sign-in is checked again: one that
      // ended during the handshake had no connection to close yet.
      void stillAllowed(conn)
        .then((state) => {
          if (conn.closed || !state) return;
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
          end(conn, WS_CLOSE.restart);
        });

      conn.beatTimer = setInterval(() => {
        if (conn.closed) return;
        conn.missedBeats++;
        if (conn.missedBeats > 2) {
          end(conn, WS_CLOSE.restart, 'Missed heartbeat');
          return;
        }
        send(conn, { type: 'beat' });
      }, beatMs);
      conn.beatTimer.unref();

      conn.recheckTimer = setInterval(() => {
        if (conn.closed) return;
        void stillAllowed(conn).catch(() => {
          end(conn, WS_CLOSE.restart);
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
          end(conn, WS_CLOSE.restart);
        },
      };
    },

    broadcastMessage(tripId, event) {
      broadcast(tripId, { type: 'message', event: messageDto(event), rev: event.rev });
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
        if (conn.userId === userId) end(conn, WS_CLOSE.notOnTrip, 'No longer on trip');
      }
    },

    kickTrip(tripId) {
      const set = byTrip.get(tripId);
      if (!set) return;
      for (const conn of [...set]) end(conn, WS_CLOSE.notOnTrip, 'Trip removed');
    },

    kickUser(userId) {
      const set = byUser.get(userId);
      if (!set) return;
      for (const conn of [...set]) end(conn, WS_CLOSE.unauthorized, 'Signed out');
    },

    closeAll() {
      for (const timer of offlineTimers.values()) clearTimeout(timer);
      offlineTimers.clear();
      for (const set of [...byTrip.values()]) {
        for (const conn of [...set]) {
          // Not `end`, which would write when each was last online to a database about to close.
          sayGoodbye(conn.ws, WS_CLOSE.restart, 'Server restarting');
          removeConn(conn);
        }
      }
      wss?.close();
      return Promise.resolve();
    },
  };
}

/**
 * Plain TypeScript WebSocket client for `/api/trips/:tripId/live`. No React or Mantine imports so a future phone app
 * can reuse it directly.
 */
import {
  parseServerLiveFrame,
  WS_BACKGROUND_CLOSE_MS,
  WS_CLOSE,
  WS_NEWS_JITTER_MAX_MS,
  WS_NEWS_JITTER_MIN_MS,
  WS_SEEN_SEND_MS,
  WS_SEND_FALLBACK_MS,
  WS_SILENCE_MS,
  WS_TYPING_SEND_MS,
  WS_TYPING_SHOW_MS,
  type ClientLiveFrame,
  type LiveEventDto,
} from '@ga-hunts/api/trip-live';

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { readonly data: unknown }) => void) | null;
  onclose: ((ev: { readonly code: number; readonly reason: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type SendLiveResult = 'sent' | { readonly refused: string } | 'fallback';

export interface TripLiveClientOptions {
  readonly url: string;
  readonly meId?: string;
  readonly onConnectionChange: (connected: boolean) => void;
  readonly onHello: (hello: {
    readonly rev: number;
    readonly online: readonly string[];
    readonly seen: Readonly<Record<string, number>>;
  }) => void;
  readonly onMessage: (event: LiveEventDto, rev: number) => void;
  readonly onNews: (rev: number) => void;
  readonly onGap: () => void;
  readonly onSeen: (userId: string, rev: number) => void;
  readonly onOnlineChange: (online: ReadonlySet<string>) => void;
  readonly onTypingChange: (typing: ReadonlySet<string>) => void;
  readonly onPermanentClose: (code: 4401 | 4404) => void;
  readonly initialRev?: number;
  readonly createSocket?: (url: string) => SocketLike;
  readonly random?: () => number;
  readonly now?: () => number;
}

export interface TripLiveClient {
  start(): void;
  stop(): void;
  isConnected(): boolean;
  setLastRev(rev: number): void;
  sendMessage(input: {
    readonly client_id: string;
    readonly text: string;
    readonly at: string;
    readonly sent_at?: string | null;
  }): Promise<SendLiveResult>;
  sendSeen(rev: number): void;
  sendTyping(): void;
  /** Called when the browser goes online / offline or visibility changes (also auto-bound on `start()`). */
  handleOnline(): void;
  handleVisibility(hidden: boolean): void;
}

const OPEN = 1;
const MAX_BACKOFF_MS = 60_000;
const BASE_BACKOFF_MS = 1_000;
const RESTART_MAX_MS = 5_000;

export function tripLiveUrl(tripId: number): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/trips/${String(tripId)}/live`;
}

export function createTripLiveClient(options: TripLiveClientOptions): TripLiveClient {
  const {
    onConnectionChange,
    onHello,
    onMessage,
    onNews,
    onGap,
    onSeen,
    onOnlineChange,
    onTypingChange,
    onPermanentClose,
    createSocket = (url: string) => new WebSocket(url) as unknown as SocketLike,
    random = Math.random,
    now = Date.now,
  } = options;

  let socket: SocketLike | null = null;
  let stopped = false;
  let connected = false;
  let attempt = 0;
  let lastRev = options.initialRev ?? 0;

  let online = new Set<string>();
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let backgroundTimer: ReturnType<typeof setTimeout> | null = null;
  let newsTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingNewsRev: number | null = null;

  let lastSeenSentAt = 0;
  let pendingSeenRev: number | null = null;
  let seenTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTypingSentAt = 0;

  const pendingMeta = new Map<string, string>();
  const pendingSends = new Map<
    string,
    { readonly resolve: (res: SendLiveResult) => void; readonly timer: ReturnType<typeof setTimeout> }
  >();

  const clearTimer = (t: ReturnType<typeof setTimeout> | null): void => {
    if (t !== null) clearTimeout(t);
  };

  const setConnected = (next: boolean): void => {
    if (connected === next) return;
    connected = next;
    onConnectionChange(next);
  };

  const emitTyping = (): void => {
    onTypingChange(new Set(typingTimers.keys()));
  };

  const clearTyping = (userId: string): void => {
    const timer = typingTimers.get(userId);
    if (timer === undefined) return;
    clearTimeout(timer);
    typingTimers.delete(userId);
    emitTyping();
  };

  const markTyping = (userId: string): void => {
    const existing = typingTimers.get(userId);
    if (existing !== undefined) clearTimeout(existing);
    const added = existing === undefined;
    typingTimers.set(
      userId,
      setTimeout(() => {
        typingTimers.delete(userId);
        emitTyping();
      }, WS_TYPING_SHOW_MS),
    );
    if (added) emitTyping();
  };

  const settleAllPendingAsFallback = (): void => {
    pendingMeta.clear();
    for (const [id, entry] of pendingSends) {
      clearTimeout(entry.timer);
      entry.resolve('fallback');
      pendingSends.delete(id);
    }
  };

  const sendFrame = (frame: ClientLiveFrame): boolean => {
    if (socket?.readyState !== OPEN) return false;
    try {
      socket.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  };

  const resetSilence = (): void => {
    clearTimer(silenceTimer);
    silenceTimer = setTimeout(() => {
      // Weak signal: browser says open, but nothing came through for 40 s.
      const dead = socket;
      socket = null;
      setConnected(false);
      settleAllPendingAsFallback();
      try {
        dead?.close(WS_CLOSE.restart, 'Silence timeout');
      } catch {
        // Already closed.
      }
      scheduleReconnect(false);
    }, WS_SILENCE_MS);
  };

  const scheduleNews = (rev: number): void => {
    pendingNewsRev = pendingNewsRev === null ? rev : Math.max(pendingNewsRev, rev);
    if (newsTimer !== null) return;
    const jitter = WS_NEWS_JITTER_MIN_MS + Math.floor(random() * (WS_NEWS_JITTER_MAX_MS - WS_NEWS_JITTER_MIN_MS));
    newsTimer = setTimeout(() => {
      newsTimer = null;
      const target = pendingNewsRev;
      pendingNewsRev = null;
      if (!stopped && target !== null) onNews(target);
    }, jitter);
  };

  const scheduleReconnect = (restartCode: boolean): void => {
    if (stopped || reconnectTimer !== null || backgroundTimer !== null) return;
    let delay: number;
    if (restartCode) {
      delay = Math.floor(random() * RESTART_MAX_MS);
    } else {
      const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
      attempt = Math.min(attempt + 1, 10);
      const jitter = 0.75 + random() * 0.5;
      delay = Math.floor(exp * jitter);
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const disconnect = (code?: number): void => {
    clearTimer(silenceTimer);
    silenceTimer = null;
    clearTimer(reconnectTimer);
    reconnectTimer = null;
    const current = socket;
    socket = null;
    setConnected(false);
    settleAllPendingAsFallback();
    if (current) {
      current.onopen = null;
      current.onmessage = null;
      current.onclose = null;
      current.onerror = null;
      try {
        current.close(code);
      } catch {
        // Ignore close errors.
      }
    }
  };

  const handleRawFrame = (raw: unknown): void => {
    if (typeof raw !== 'string') return;
    resetSilence();
    const frame = parseServerLiveFrame(raw);
    if (!frame) return;

    switch (frame.type) {
      case 'beat':
        sendFrame({ type: 'beat' });
        return;
      case 'hello':
        attempt = 0;
        lastRev = Math.max(lastRev, frame.rev);
        online = new Set(frame.online);
        onOnlineChange(new Set(online));
        onHello({ rev: frame.rev, online: frame.online, seen: frame.seen });
        return;
      case 'online':
        if (frame.online) online.add(frame.user_id);
        else online.delete(frame.user_id);
        onOnlineChange(new Set(online));
        return;
      case 'typing':
        markTyping(frame.user_id);
        return;
      case 'seen':
        onSeen(frame.user_id, frame.rev);
        return;
      case 'news':
        if (frame.rev > lastRev) lastRev = frame.rev;
        scheduleNews(frame.rev);
        return;
      case 'message': {
        if (frame.event.by) clearTyping(frame.event.by.id);
        if (frame.rev > lastRev + 1) onGap();
        if (frame.rev > lastRev) lastRev = frame.rev;
        if (!frame.event.removed && (!options.meId || frame.event.by?.id === options.meId)) {
          for (const [clientId, text] of pendingMeta) {
            if (frame.event.text === text) {
              pendingMeta.delete(clientId);
              const pending = pendingSends.get(clientId);
              if (pending) {
                clearTimeout(pending.timer);
                pendingSends.delete(clientId);
                pending.resolve('sent');
              }
              break;
            }
          }
        }
        onMessage(frame.event, frame.rev);
        return;
      }
      case 'no': {
        pendingMeta.delete(frame.client_id);
        const pending = pendingSends.get(frame.client_id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingSends.delete(frame.client_id);
          pending.resolve({ refused: frame.message });
        }
        return;
      }
    }
  };

  const connect = (): void => {
    if (stopped || socket) return;
    clearTimer(reconnectTimer);
    reconnectTimer = null;
    const next = createSocket(options.url);
    socket = next;

    next.onopen = () => {
      if (socket !== next) return;
      attempt = 0;
      setConnected(true);
      resetSilence();
    };
    next.onmessage = (ev) => {
      if (socket !== next) return;
      handleRawFrame(ev.data);
    };
    next.onclose = (ev) => {
      if (socket !== next) return;
      socket = null;
      clearTimer(silenceTimer);
      silenceTimer = null;
      setConnected(false);
      settleAllPendingAsFallback();
      if (ev.code === WS_CLOSE.unauthorized || ev.code === WS_CLOSE.notOnTrip) {
        stopped = true;
        onPermanentClose(ev.code);
        return;
      }
      scheduleReconnect(ev.code === WS_CLOSE.restart);
    };
    next.onerror = () => {
      // `onclose` always follows and triggers reconnect.
    };
  };

  const flushSeen = (): void => {
    seenTimer = null;
    if (pendingSeenRev === null || stopped) return;
    const rev = pendingSeenRev;
    pendingSeenRev = null;
    if (sendFrame({ type: 'seen', rev })) lastSeenSentAt = now();
  };

  const onWindowOnline = (): void => {
    client.handleOnline();
  };
  const onVisibilityChange = (): void => {
    client.handleVisibility(document.visibilityState === 'hidden');
  };

  const client: TripLiveClient = {
    start() {
      stopped = false;
      if (typeof window !== 'undefined') window.addEventListener('online', onWindowOnline);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
      connect();
    },

    stop() {
      stopped = true;
      if (typeof window !== 'undefined') window.removeEventListener('online', onWindowOnline);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
      clearTimer(backgroundTimer);
      backgroundTimer = null;
      clearTimer(newsTimer);
      newsTimer = null;
      clearTimer(seenTimer);
      seenTimer = null;
      for (const timer of typingTimers.values()) clearTimeout(timer);
      typingTimers.clear();
      pendingMeta.clear();
      disconnect(1000);
    },

    isConnected: () => connected,

    setLastRev(rev) {
      if (rev > lastRev) lastRev = rev;
    },

    sendMessage(input) {
      if (!connected || socket?.readyState !== OPEN) {
        return Promise.resolve('fallback');
      }
      const sent = sendFrame({
        type: 'say',
        client_id: input.client_id,
        text: input.text,
        at: input.at,
        ...(input.sent_at ? { sent_at: input.sent_at } : {}),
      });
      if (!sent) return Promise.resolve('fallback');
      pendingMeta.set(input.client_id, input.text);
      return new Promise<SendLiveResult>((resolve) => {
        const timer = setTimeout(() => {
          pendingSends.delete(input.client_id);
          pendingMeta.delete(input.client_id);
          resolve('fallback');
        }, WS_SEND_FALLBACK_MS);
        pendingSends.set(input.client_id, { resolve, timer });
      });
    },

    sendSeen(rev) {
      const elapsed = now() - lastSeenSentAt;
      if (elapsed >= WS_SEEN_SEND_MS && seenTimer === null) {
        if (sendFrame({ type: 'seen', rev })) lastSeenSentAt = now();
        return;
      }
      pendingSeenRev = Math.max(pendingSeenRev ?? rev, rev);
      seenTimer ??= setTimeout(flushSeen, Math.max(0, WS_SEEN_SEND_MS - elapsed));
    },

    sendTyping() {
      const at = now();
      if (at - lastTypingSentAt < WS_TYPING_SEND_MS) return;
      if (sendFrame({ type: 'typing' })) lastTypingSentAt = at;
    },

    handleOnline() {
      if (stopped || socket || backgroundTimer !== null) return;
      clearTimer(reconnectTimer);
      reconnectTimer = null;
      attempt = 0;
      connect();
    },

    handleVisibility(hidden) {
      if (stopped) return;
      if (hidden) {
        if (backgroundTimer !== null) return;
        backgroundTimer = setTimeout(() => {
          backgroundTimer = null;
          disconnect(1000);
        }, WS_BACKGROUND_CLOSE_MS);
        return;
      }
      clearTimer(backgroundTimer);
      backgroundTimer = null;
      if (!socket) {
        clearTimer(reconnectTimer);
        reconnectTimer = null;
        attempt = 0;
        connect();
      }
    },
  };

  return client;
}

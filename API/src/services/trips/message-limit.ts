/**
 * Shared sliding-window limiter for trip messages (`MAX_MESSAGES_PER_MIN` per user per minute).
 * Used by both HTTP `POST /api/trips/:tripId/messages` and WebSocket `say` frames so both paths share ONE allowance.
 */
import { MAX_MESSAGES_PER_MIN } from '../../domain/trip-events.js';

const WINDOW_MS = 60_000;
const MAX_KEYS = 50_000;

export interface MessageRateLimiter {
  /** Records a message attempt for `userId`. Returns `true` if allowed, `false` if rate limited. */
  allow(userId: string): boolean;
  /** Seconds until the oldest hit in the window expires (at least 1). */
  retryAfterSeconds(userId: string): number;
}

export function createMessageRateLimiter(now: () => number = Date.now): MessageRateLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  const prune = (userId: string, at: number): number[] => {
    const since = at - WINDOW_MS;
    if (at - lastSweep > WINDOW_MS) {
      lastSweep = at;
      for (const [k, times] of hits) {
        if ((times.at(-1) ?? 0) <= since) hits.delete(k);
      }
    }
    const list = (hits.get(userId) ?? []).filter((t) => t > since);
    if (list.length === 0) hits.delete(userId);
    else hits.set(userId, list);
    return list;
  };

  return {
    allow(userId) {
      const at = now();
      const list = prune(userId, at);
      if (list.length >= MAX_MESSAGES_PER_MIN) return false;
      if (!hits.has(userId) && hits.size >= MAX_KEYS) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      list.push(at);
      hits.set(userId, list);
      return true;
    },
    retryAfterSeconds(userId) {
      const at = now();
      const list = prune(userId, at);
      const first = list[0];
      if (first === undefined) return 1;
      return Math.max(1, Math.ceil((first + WINDOW_MS - at) / 1000));
    },
  };
}

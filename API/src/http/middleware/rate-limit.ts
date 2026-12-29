import type { Context, MiddlewareHandler } from 'hono';
import { RateLimitedError } from '../../domain/errors.js';
import { addressKey, clientAddress } from '../client-address.js';
import type { AppEnv } from '../types.js';

export interface RateLimitRule {
  /** Requests allowed per window. */
  readonly max: number;
  readonly windowMs: number;
}

/** Limits with a window this long or longer are counted in the database, so a restart doesn't reset them. */
export const PERSISTENT_WINDOW_MS = 60 * 60_000;

/** Callers a limit remembers in memory; past it, the one seen longest ago is forgotten. Far more than real visitors a minute. */
export const MAX_COUNTED_KEYS = 50_000;

export interface RateLimitOptions extends RateLimitRule {
  /**
   * Names the limit's counts in the database. Required when `windowMs` ≥ `PERSISTENT_WINDOW_MS`, so two
   * limits with the same numbers never share a count; unique per limit.
   */
  readonly name?: string;
  /** Who is counted: by default the signed-in user, else the client address. */
  readonly key?: (c: Context<AppEnv>) => string;
  /** Requests that don't count (e.g. reads). */
  readonly skip?: (c: Context<AppEnv>) => boolean;
  /** Shown to the client when refused. */
  readonly message?: string;
  readonly now?: () => number;
  /** Default `MAX_COUNTED_KEYS`. */
  readonly maxKeys?: number;
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Requests that only read: GET and friends, plus POST searches (bodies too long for a URL). */
export const isRead = (c: Context<AppEnv>): boolean => READ_METHODS.has(c.req.method) || c.req.path.endsWith('/search');

/**
 * The client's address as a limit key (never a header a client could forge; see `clientAddress`), IPv6 by its network
 * (`addressKey`).
 */
export const byAddress = (c: Context<AppEnv>): string => {
  const { header, trustedProxies } = c.var.deps.config.clientAddress;
  const address = clientAddress(c, header, trustedProxies);
  return `ip:${address === null ? 'unknown' : addressKey(address)}`;
};

const userOrAddress = (c: Context<AppEnv>): string => {
  const session = c.get('session') as { user: { id: string } } | undefined;
  return session ? `user:${session.user.id}` : byAddress(c);
};

/**
 * A sliding window counted in memory, for at most `maxKeys` callers: past that, the one seen longest ago is forgotten,
 * so someone changing address for every request can't fill the memory. Answers 0 when `key` may go on (and counts it),
 * else how many milliseconds to wait.
 */
export function slidingWindow(
  { max, windowMs }: RateLimitRule,
  maxKeys = MAX_COUNTED_KEYS,
): (key: string, at?: number) => number {
  /** In the order the keys were last seen. */
  const hits = new Map<string, number[]>();
  let lastSweep = 0;
  return (key, at = Date.now()) => {
    const since = at - windowMs;
    if (at - lastSweep > windowMs) {
      // Forget idle keys so the map stays as small as the callers of the last window.
      for (const [k, times] of hits) if ((times.at(-1) ?? 0) <= since) hits.delete(k);
      lastSweep = at;
    }
    const recent = (hits.get(key) ?? []).filter((t) => t > since);
    // Taken out and put back at the end, so the first key is always the one seen longest ago.
    hits.delete(key);
    if (hits.size >= maxKeys) {
      const idlest = hits.keys().next();
      if (!idlest.done) hits.delete(idlest.value);
    }
    hits.set(key, recent);
    if (recent.length >= max) return (recent[0] ?? at) + windowMs - at;
    recent.push(at);
    return 0;
  };
}

/**
 * A sliding-window limit. Every refusal is a 429 `RATE_LIMITED` with `Retry-After`. Put it after the
 * session middleware so it counts per user.
 * - Windows under an hour are counted in memory, per app instance (keyed by its deps), so separate
 *   apps never share them and a restart forgets them, which is harmless at that length.
 * - Windows of an hour or more (daily and monthly caps) are counted in the database
 *   (`stores.limits`), so restarts and deploys don't reset them.
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler<AppEnv> {
  const counters = new WeakMap<object, ReturnType<typeof slidingWindow>>();
  const now = options.now ?? Date.now;
  const keyOf = options.key ?? userOrAddress;
  const message = options.message ?? 'Too many changes in a short time. Wait a moment and try again.';
  const maxKeys = options.maxKeys ?? MAX_COUNTED_KEYS;
  const { name } = options;
  if (options.windowMs >= PERSISTENT_WINDOW_MS && !name) {
    throw new Error('A rate limit of an hour or more needs a name');
  }

  return async (c, next) => {
    if (options.skip?.(c)) {
      await next();
      return;
    }
    if (name && options.windowMs >= PERSISTENT_WINDOW_MS) {
      const wait = await c.var.deps.stores.limits.hit(`${name}:${keyOf(c)}`, options.max, options.windowMs, now());
      if (wait > 0) throw new RateLimitedError(message, wait / 1000);
      await next();
      return;
    }
    let counter = counters.get(c.var.deps);
    if (!counter) {
      counter = slidingWindow(options, maxKeys);
      counters.set(c.var.deps, counter);
    }
    const wait = counter(keyOf(c), now());
    if (wait > 0) throw new RateLimitedError(message, wait / 1000);
    await next();
  };
}

import type { Context, MiddlewareHandler } from 'hono';
import { RateLimitedError } from '../../domain/errors.js';
import { clientAddress } from '../client-address.js';
import type { AppEnv } from '../types.js';

export interface RateLimitRule {
  /** Requests allowed per window. */
  readonly max: number;
  readonly windowMs: number;
}

export interface RateLimitOptions extends RateLimitRule {
  /** Who is counted: by default the signed-in user, else the client address. */
  readonly key?: (c: Context<AppEnv>) => string;
  /** Requests that don't count (e.g. reads). */
  readonly skip?: (c: Context<AppEnv>) => boolean;
  /** Shown to the client when refused. */
  readonly message?: string;
  readonly now?: () => number;
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Requests that only read: GET and friends, plus POST searches (bodies too long for a URL). */
export const isRead = (c: Context<AppEnv>): boolean => READ_METHODS.has(c.req.method) || c.req.path.endsWith('/search');

/** The client's address as a limit key (never a header a client could forge; see `clientAddress`). */
export const byAddress = (c: Context<AppEnv>): string => {
  const { header, trustedProxies } = c.var.deps.config.clientAddress;
  return `ip:${clientAddress(c, header, trustedProxies) ?? 'unknown'}`;
};

const userOrAddress = (c: Context<AppEnv>): string => {
  const session = c.get('session') as { user: { id: string } } | undefined;
  return session ? `user:${session.user.id}` : byAddress(c);
};

interface Counter {
  readonly hits: Map<string, number[]>;
  lastSweep: number;
}

/**
 * A sliding-window limit kept in memory (one API process; staff traffic is small). Every refusal
 * is a 429 `RATE_LIMITED` with `Retry-After`. Put it after the session middleware so it counts
 * per user. Counts are kept per app instance (keyed by its deps), so separate apps never share them.
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler<AppEnv> {
  const counters = new WeakMap<object, Counter>();
  const now = options.now ?? Date.now;
  const keyOf = options.key ?? userOrAddress;

  return async (c, next) => {
    if (options.skip?.(c)) {
      await next();
      return;
    }
    let counter = counters.get(c.var.deps);
    if (!counter) {
      counter = { hits: new Map(), lastSweep: 0 };
      counters.set(c.var.deps, counter);
    }
    const { hits } = counter;
    const at = now();
    const since = at - options.windowMs;
    if (at - counter.lastSweep > options.windowMs) {
      // Forget idle keys so the map stays as small as the active staff.
      for (const [k, times] of hits) if ((times.at(-1) ?? 0) <= since) hits.delete(k);
      counter.lastSweep = at;
    }
    const key = keyOf(c);
    const recent = (hits.get(key) ?? []).filter((t) => t > since);
    if (recent.length >= options.max) {
      const oldest = recent[0] ?? at;
      hits.set(key, recent);
      throw new RateLimitedError(
        options.message ?? 'Too many changes in a short time. Wait a moment and try again.',
        (oldest + options.windowMs - at) / 1000,
      );
    }
    recent.push(at);
    hits.set(key, recent);
    await next();
  };
}

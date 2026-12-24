import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types.js';

/** Addresses answered from the data (`/hunt` holds the public pages), whose every request is logged. */
const DATA_ADDRESS = /^\/(?:(?:api|mcp|og|hunt)(?:\/|$)|sitemap\.xml$)/i;

/**
 * One line per request, with its path and never its query. The site's files, the pages sent as they were built and health
 * checks that pass are most requests and say little: they are logged at `debug`, unless they fail. The rest is `info`.
 */
export function requestLog(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const started = performance.now();
    await next();
    const { path, method } = c.req;
    const { status } = c.res;
    const level = status >= 400 || DATA_ADDRESS.test(path) ? 'info' : 'debug';
    c.var.log[level]('request', {
      method,
      path,
      status,
      durationMs: Math.round(performance.now() - started),
      // Whether the cache answered; never which search it was.
      ...(c.var.cacheState ? { cache: c.var.cacheState } : {}),
    });
  };
}

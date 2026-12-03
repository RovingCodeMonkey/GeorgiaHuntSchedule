import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import type { AppEnv } from './types.js';

/** The connection's remote address (IPv4-mapped IPv6 unwrapped), or null outside a Node server (tests). */
export function peerAddress(c: Context<AppEnv>): string | null {
  try {
    const address = getConnInfo(c).remote.address;
    return address ? address.replace(/^::ffff:/i, '') : null;
  } catch {
    return null;
  }
}

/**
 * Who the client is, for rate limits: the connection's address, or, when the connection comes
 * from a trusted proxy, the nearest address in `header` that isn't one of those proxies (read
 * from the right, as each proxy appends the address it saw). Null outside a Node server (tests).
 */
export function clientAddress(c: Context<AppEnv>, header: string, trustedProxies: readonly string[]): string | null {
  const peer = peerAddress(c);
  if (peer === null || !trustedProxies.includes(peer)) return peer;
  const chain = (c.req.header(header) ?? '')
    .split(',')
    .map((a) => a.trim().replace(/^::ffff:/i, ''))
    .filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i--) {
    const address = chain[i];
    if (address !== undefined && !trustedProxies.includes(address)) return address;
  }
  return peer;
}

/**
 * The request as Better Auth should see it. Its rate limits key on `header`, which any client can
 * send: unless the connection comes from a trusted proxy, the header is replaced with the
 * connection's own address, so a forged value can't buy a fresh rate-limit bucket.
 */
export function withTrustedClientAddress(
  c: Context<AppEnv>,
  header: string,
  trustedProxies: readonly string[],
): Request {
  const request = c.req.raw;
  const peer = peerAddress(c);
  if (peer === null || trustedProxies.includes(peer)) return request;
  const headers = new Headers(request.headers);
  headers.set(header, peer);
  return new Request(request, { headers });
}

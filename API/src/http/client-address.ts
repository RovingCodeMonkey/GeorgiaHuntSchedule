import { isIPv6 } from 'node:net';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import type { AppEnv } from './types.js';

/** `::ffff:203.0.113.9` as `203.0.113.9`, so it can be compared with the trusted proxies. */
const unwrapped = (address: string): string => address.replace(/^::ffff:(?=\d+\.)/i, '');

/** The connection's remote address (IPv4-mapped IPv6 unwrapped), or null outside a Node server (tests). */
export function peerAddress(c: Context<AppEnv>): string | null {
  try {
    const address = getConnInfo(c).remote.address;
    return address ? unwrapped(address) : null;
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
    .map((a) => unwrapped(a.trim()))
    .filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i--) {
    const address = chain[i];
    if (address !== undefined && !trustedProxies.includes(address)) return address;
  }
  return peer;
}

/**
 * What a limit counts an address as: IPv4 whole, IPv6 by its first 64 bits. One home or phone usually holds all of those
 * 64 bits' addresses, so it could otherwise use a new one for every request. IPv4 written as IPv6 counts as the IPv4
 * address, or all of those would share one count. Better Auth does the same for its own limits.
 */
export function addressKey(address: string): string {
  if (!isIPv6(address)) return address;
  // `URL` writes every spelling of an address one way: lower case, "::" for the longest zeros, no dotted IPv4 at the end.
  const [bare = ''] = address.split('%');
  const [start = '', end = ''] = new URL(`http://[${bare}]`).hostname.slice(1, -1).split('::');
  const [first, last] = [start, end].map((side) => (side === '' ? [] : side.split(':'))) as [string[], string[]];
  const zeros = new Array<string>(8 - first.length - last.length).fill('0');
  const groups = [...first, ...zeros, ...last];
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .map((group) => parseInt(group, 16))
      .flatMap((bits) => [bits >> 8, bits & 255])
      .join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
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

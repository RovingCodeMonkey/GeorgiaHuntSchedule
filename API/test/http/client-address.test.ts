import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import { addressKey, clientAddress, withTrustedClientAddress } from '../../src/http/client-address.js';
import type { AppEnv } from '../../src/http/types.js';

/** Echoes the client-IP header as Better Auth would receive it. */
const echoApp = (trustedProxies: readonly string[]) =>
  new Hono<AppEnv>().get('/', (c) =>
    c.text(withTrustedClientAddress(c, 'x-forwarded-for', trustedProxies).headers.get('x-forwarded-for') ?? 'none'),
  );

let server: ServerType | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

async function viaSocket(trustedProxies: readonly string[], forwarded: string): Promise<string> {
  const started = await new Promise<AddressInfo>((resolve) => {
    server = serve({ fetch: echoApp(trustedProxies).fetch, port: 0, hostname: '127.0.0.1' }, resolve);
  });
  const res = await fetch(`http://127.0.0.1:${String(started.port)}/`, { headers: { 'x-forwarded-for': forwarded } });
  return res.text();
}

describe('withTrustedClientAddress', () => {
  it('replaces a forged client address with the connection address', async () => {
    expect(await viaSocket([], '203.0.113.9')).toBe('127.0.0.1');
  });

  it('keeps the address a trusted proxy forwarded', async () => {
    expect(await viaSocket(['127.0.0.1'], '203.0.113.9')).toBe('203.0.113.9');
  });

  it('leaves requests without a connection (in-process tests) unchanged', async () => {
    const res = await echoApp([]).request('/', { headers: { 'x-forwarded-for': '203.0.113.9' } });
    expect(await res.text()).toBe('203.0.113.9');
  });
});

describe('addressKey', () => {
  it('keeps IPv4 whole', () => {
    expect(addressKey('203.0.113.9')).toBe('203.0.113.9');
    expect(addressKey('203.0.113.10')).toBe('203.0.113.10');
  });

  it('counts IPv6 by its first 64 bits, however it is written', () => {
    for (const address of [
      '2001:db8:1:2::1',
      '2001:db8:1:2:ffff:ffff:ffff:ffff',
      '2001:0DB8:0001:0002:0:0:0:9',
      '2001:db8:1:2::192.0.2.1',
    ]) {
      expect(addressKey(address), address).toBe('2001:db8:1:2::/64');
    }
    expect(addressKey('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64');
    expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
    expect(addressKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });

  it('counts IPv4 written as IPv6 as that IPv4 address', () => {
    for (const address of ['::ffff:203.0.113.9', '::FFFF:cb00:7109', '0:0:0:0:0:ffff:203.0.113.9']) {
      expect(addressKey(address), address).toBe('203.0.113.9');
    }
  });

  it('leaves anything else alone', () => {
    expect(addressKey('not an address')).toBe('not an address');
  });
});

describe('clientAddress (public rate limits)', () => {
  const addressApp = (trustedProxies: readonly string[]) =>
    new Hono<AppEnv>().get('/', (c) => c.text(clientAddress(c, 'x-forwarded-for', trustedProxies) ?? 'none'));

  async function seenAs(trustedProxies: readonly string[], forwarded: string): Promise<string> {
    const started = await new Promise<AddressInfo>((resolve) => {
      server = serve({ fetch: addressApp(trustedProxies).fetch, port: 0, hostname: '127.0.0.1' }, resolve);
    });
    const res = await fetch(`http://127.0.0.1:${String(started.port)}/`, { headers: { 'x-forwarded-for': forwarded } });
    return res.text();
  }

  it('ignores the header from an untrusted connection', async () => {
    expect(await seenAs([], '203.0.113.9')).toBe('127.0.0.1');
  });

  it('takes the nearest untrusted address in the chain from a trusted proxy', async () => {
    // A client can prepend anything; only what the trusted proxies appended counts.
    expect(await seenAs(['127.0.0.1', '10.0.0.2'], '198.51.100.1, 203.0.113.9, 10.0.0.2')).toBe('203.0.113.9');
  });

  it('is null without a connection (in-process tests)', async () => {
    expect(await (await addressApp([]).request('/')).text()).toBe('none');
  });
});

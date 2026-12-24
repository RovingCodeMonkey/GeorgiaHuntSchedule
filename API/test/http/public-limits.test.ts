import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { PUBLIC_MAX_BODY_BYTES } from '../../src/http/middleware/api-defaults.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { MAX_FILTER_VALUE_LENGTH, MAX_FILTER_VALUES } from '../../src/domain/hunt-search.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

const app = (env: Record<string, string> = {}) =>
  createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', ...env }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

const search = (target: ReturnType<typeof app>, body: unknown) =>
  target.request('/api/hunts/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const exportCsv = (target: ReturnType<typeof app>) =>
  target.request('/api/hunts/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format: 'csv' }),
  });

describe('public API limits', () => {
  it('refuses oversized filter lists and values with 400, not a database error', async () => {
    const target = app();
    const names = (n: number) => Array.from({ length: n }, (_, i) => `name ${String(i)}`);
    expect((await search(target, { location_name: names(MAX_FILTER_VALUES) })).status).toBe(200);
    expect((await search(target, { location_name: names(MAX_FILTER_VALUES + 1) })).status).toBe(400);
    expect((await search(target, { animal: ['x'.repeat(MAX_FILTER_VALUE_LENGTH + 1)] })).status).toBe(400);
  });

  it('refuses public request bodies over the small limit with 413', async () => {
    const res = await search(app(), { location_name: ['x'.repeat(PUBLIC_MAX_BODY_BYTES)] });
    expect(res.status).toBe(413);
  });

  it('limits requests and exports per client, with 429 and Retry-After', async () => {
    const limited = app({ PUBLIC_REQUESTS_PER_MINUTE: '3', EXPORTS_PER_MINUTE: '1' });
    expect((await exportCsv(limited)).status).toBe(200);
    const secondExport = await exportCsv(limited);
    expect(secondExport.status).toBe(429);
    expect(secondExport.headers.get('Retry-After')).toBeTruthy();
    expect(((await secondExport.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');

    expect((await limited.request('/api/hunts/filters')).status).toBe(200);
    expect((await limited.request('/api/hunts/filters')).status).toBe(429);
    // Health checks are outside the API limits.
    expect((await limited.request('/health')).status).toBe(200);
  });

  it('counts IPv6 visitors by network, so a new address each time buys nothing', async () => {
    const limited = app({ PUBLIC_REQUESTS_PER_MINUTE: '1', TRUSTED_PROXIES: '127.0.0.1' });
    let server: ServerType | undefined;
    const { port } = await new Promise<AddressInfo>((resolve) => {
      server = serve({ fetch: limited.fetch, port: 0, hostname: '127.0.0.1' }, resolve);
    });
    const statusFor = async (address: string): Promise<number> => {
      const res = await fetch(`http://127.0.0.1:${String(port)}/api/hunts/filters`, {
        headers: { 'X-Forwarded-For': address },
      });
      await res.arrayBuffer();
      return res.status;
    };
    try {
      expect(await statusFor('2001:db8:1:2::1')).toBe(200);
      expect(await statusFor('2001:db8:1:2:a:b:c:d')).toBe(429);
      expect(await statusFor('2001:db8:1:3::1')).toBe(200);
      expect(await statusFor('203.0.113.9')).toBe(200);
      expect(await statusFor('203.0.113.10')).toBe(200);
      expect(await statusFor('::ffff:203.0.113.10')).toBe(429);
      expect(await statusFor('::ffff:cb00:710a')).toBe(429); // the same address again
    } finally {
      server?.close();
    }
  });
});

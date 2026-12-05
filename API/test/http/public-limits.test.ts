import { describe, expect, it } from 'vitest';
import { createApp, PUBLIC_MAX_BODY_BYTES } from '../../src/app.js';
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
    expect((await limited.request('/api/hunts/export?format=csv')).status).toBe(200);
    const secondExport = await limited.request('/api/hunts/export?format=csv');
    expect(secondExport.status).toBe(429);
    expect(secondExport.headers.get('Retry-After')).toBeTruthy();
    expect(((await secondExport.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    // The JSON export shares the download limit.
    const exports = app({ EXPORTS_PER_MINUTE: '1' });
    expect((await exports.request('/api/hunts/export?format=csv')).status).toBe(200);
    const postExport = await exports.request('/api/hunts/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'csv' }),
    });
    expect(postExport.status).toBe(429);

    expect((await limited.request('/api/hunts/filters')).status).toBe(200);
    expect((await limited.request('/api/hunts/filters')).status).toBe(429);
    // Health checks are outside the API limits.
    expect((await limited.request('/health')).status).toBe(200);
  });
});

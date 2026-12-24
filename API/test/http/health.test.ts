import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { createLogger } from '../../src/lib/logger.js';
import type { Stores } from '../../src/domain/stores.js';
import { memoryStores } from '../helpers/stores.js';

function testApp(env: Record<string, string> = {}, stores: Stores = memoryStores()) {
  const config = loadConfig({ LLM_PROVIDER: 'none', ...env });
  return createApp({
    config,
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });
}

describe('GET /health', () => {
  it('reports ok and a disabled LLM', async () => {
    const res = await testApp().request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', llm: 'disabled' });
  });

  it('reports the build and the newest migration once the database answers', async () => {
    const res = await testApp({ APP_VERSION: 'abc1234' }).request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { version: string; db: { ok: boolean; latestMigrationAt: string | null } };
    expect(body.version).toBe('abc1234');
    expect(body.db.ok).toBe(true);
    expect(body.db.latestMigrationAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('calls an unset version "dev"', async () => {
    const res = await testApp({ APP_VERSION: '' }).request('/health');
    expect(((await res.json()) as { version: string }).version).toBe('dev');
  });

  it('answers 503 without detail when the database does not', async () => {
    const stores = memoryStores();
    const failing: Stores = { ...stores, health: () => Promise.reject(new Error('SQLITE_CANTOPEN: /secret/path.db')) };
    const res = await testApp({}, failing).request('/health');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: 'error', version: 'dev', db: { ok: false } });
    expect(text).not.toContain('secret');
  });

  it('answers 503 when nobody overdue on a trip is being looked for', async () => {
    let healthy = true;
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores: memoryStores(),
      dueTimer: { healthy: () => healthy },
    });
    expect((await app.request('/health')).status).toBe(200);
    healthy = false;
    const res = await app.request('/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: 'error', version: 'dev', db: { ok: true }, trips: { ok: false } });
  });

  it('returns a JSON 404 with a request id for unknown API routes', async () => {
    const res = await testApp().request('/api/nope');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; requestId?: string } };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBeTruthy();
  });
});

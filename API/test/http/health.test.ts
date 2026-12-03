import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

function testApp() {
  const config = loadConfig({ LLM_PROVIDER: 'none' });
  return createApp({
    config,
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });
}

describe('GET /health', () => {
  it('reports ok and a disabled LLM', async () => {
    const res = await testApp().request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', llm: 'disabled' });
  });

  it('returns a JSON 404 with a request id for unknown API routes', async () => {
    const res = await testApp().request('/api/nope');
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; requestId?: string } };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBeTruthy();
  });
});

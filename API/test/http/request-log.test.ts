import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Stores } from '../../src/domain/stores.js';
import type { LogFields, Logger, LogLevel } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

/** The production app with a built site, and the request lines it logs as `level path status`. */
function appWithLog(dist: string, stores: Stores = memoryStores()) {
  const lines: string[] = [];
  const write =
    (level: LogLevel) =>
    (msg: string, fields?: LogFields): void => {
      if (msg === 'request') lines.push([level, fields?.path, fields?.status].join(' '));
    };
  const logger: Logger = {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: () => logger,
  };
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', NODE_ENV: 'production', WEB_DIST: dist }),
    logger,
    profile: georgiaProfile,
    llm: null,
    stores,
  });
  return { app, lines };
}

describe('request log', () => {
  let dist: string;
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'web-dist-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Hunts</title><div id="root"></div>');
    writeFileSync(join(dist, 'assets', 'app-1a2b3c.js'), 'console.log("app")');
  });
  afterEach(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  it('keeps files, pages and passing health checks out of the normal log', async () => {
    const { app, lines } = appWithLog(dist);
    for (const path of ['/assets/app-1a2b3c.js', '/login', '/hunt/georgia', '/health', '/apiary.png']) {
      await app.request(path);
    }
    expect(lines).toEqual([
      'debug /assets/app-1a2b3c.js 200',
      'debug /login 200',
      'debug /hunt/georgia 200',
      'debug /health 200',
      'info /apiary.png 404',
    ]);
  });

  it('logs one line, without the query, for each address that answers with data', async () => {
    const { app, lines } = appWithLog(dist);
    await app.request('/api/hunts/filters?season=2026');
    expect(lines).toEqual(['info /api/hunts/filters 200']);
  });

  it('logs whatever fails', async () => {
    const stores = memoryStores();
    stores.health = () => Promise.reject(new Error('disk gone'));
    const { app, lines } = appWithLog(dist, stores);
    for (const path of ['/assets/app-0f0f0f.js', '/nonsense', '/api/nope', '/og/nope.png', '/health']) {
      await app.request(path);
    }
    expect(lines).toEqual([
      'info /assets/app-0f0f0f.js 404',
      'info /nonsense 404',
      'info /api/nope 404',
      'info /og/nope.png 404',
      'info /health 503',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Stores } from '../../src/domain/stores.js';
import type { RutResponse } from '../../src/http/rpc.js';
import { rutSeedFiles } from '../../src/infra/data/rut-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { seedMissingRut } from '../../src/services/seed.js';
import { memoryStores } from '../helpers/stores.js';

const app = (stores: Stores) =>
  createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });

describe('GET /api/rut', () => {
  it('serves the committed map: source, stage offsets and every county’s week, revalidated by ETag', async () => {
    const stores = memoryStores();
    await seedMissingRut(stores, rutSeedFiles('seed'), createLogger('error'));
    const target = app(stores);
    const res = await target.request('/api/rut');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const body = (await res.json()) as RutResponse;
    expect(body.source).toMatchObject({ key: 'ga-dnr-dvc-2015', url: 'https://georgiawildlife.com/rut-map' });
    expect(body.stages.map((s) => [s.key, s.from, s.to])).toEqual([
      ['pre', -28, -15],
      ['chasing', -14, -1],
      ['peak', 0, 13],
      ['post', 14, 27],
      ['second', 28, 41],
    ]);
    expect(body.counties).toHaveLength(159);
    expect(body.counties.find((c) => c.county === 'Seminole')).toEqual({
      county: 'Seminole',
      peak_start: '12-22',
      low_sample: false,
    });

    const again = await target.request('/api/rut', { headers: { 'If-None-Match': res.headers.get('etag') ?? '' } });
    expect(again.status).toBe(304);
    await stores.close();
  });

  it('says there is no map rather than failing', async () => {
    const stores = memoryStores();
    const body = (await (await app(stores).request('/api/rut')).json()) as RutResponse;
    expect(body).toMatchObject({ source: null, counties: [] });
    await stores.close();
  });
});

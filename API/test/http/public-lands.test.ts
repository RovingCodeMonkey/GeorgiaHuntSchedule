import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { NearbyLand } from '../../src/domain/stores.js';
import type { PublicLandDto } from '../../src/http/routes/public-lands.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

async function seededApp() {
  const stores = memoryStores();
  await stores.publicLands.upsertLands([
    {
      name: 'Allatoona WMA',
      locationType: 'WMA',
      zones: [],
      counties: [],
      position: { lat: 34.214966, lon: -84.671466 },
    },
    {
      name: 'Alapaha River WMA',
      locationType: 'WMA',
      zones: [],
      counties: [],
      position: { lat: 31.536838, lon: -83.335823 },
    },
  ]);
  return createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });
}

describe('GET /api/public-lands/near', () => {
  it('returns lands within the radius, closest first', async () => {
    const app = await seededApp();
    const res = await app.request('/api/public-lands/near?lat=33.75&lon=-84.39&radius_miles=50');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; lands: NearbyLand[] };
    expect(body.lands.map((l) => l.name)).toEqual(['Allatoona WMA']);
    expect(body.lands[0]?.distanceMiles).toBeGreaterThan(30);
  });

  it('validates the query', async () => {
    const app = await seededApp();
    const res = await app.request('/api/public-lands/near?lat=999&lon=-84');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/public-lands/:id', () => {
  it('returns one land for its area page, revalidated by ETag', async () => {
    const app = await seededApp();
    const near = (await (await app.request('/api/public-lands/near?lat=34.2&lon=-84.6&radius_miles=10')).json()) as {
      lands: NearbyLand[];
    };
    const id = near.lands[0]?.id ?? 0;

    const res = await app.request(`/api/public-lands/${String(id)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect((await res.json()) as PublicLandDto).toEqual({
      id,
      name: 'Allatoona WMA',
      locationType: 'WMA',
      counties: [],
      zones: [],
      point: { lat: 34.214966, lon: -84.671466 },
      outline: [],
    });
    const again = await app.request(`/api/public-lands/${String(id)}`, {
      headers: { 'If-None-Match': res.headers.get('etag') ?? '' },
    });
    expect(again.status).toBe(304);
  });

  it('answers 404 for an unknown land and 400 for a bad id', async () => {
    const app = await seededApp();
    expect((await app.request('/api/public-lands/9999')).status).toBe(404);
    expect((await app.request('/api/public-lands/abc')).status).toBe(400);
  });
});

import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { NearbyLand } from '../../src/domain/stores.js';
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

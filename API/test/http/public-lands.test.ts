import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { NearbyLand } from '../../src/domain/stores.js';
import type { PublicLandDto } from '../../src/http/routes/public-lands.js';
import type { LandOutlinesResponse } from '../../src/services/public-lands.js';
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

describe('GET /api/public-lands/outlines', () => {
  it('returns each land’s drawn outline, gzipped and revalidated by ETag', async () => {
    const stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Shaped WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 34.3, lon: -85.2 } },
      { name: 'Pinned WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.3, lon: -84.2 } },
    ]);
    const ring: [number, number][] = [
      [-85.25, 34.25],
      [-85.15, 34.25],
      [-85.15, 34.35],
      [-85.25, 34.35],
      [-85.25, 34.25],
    ];
    await stores.publicLands.replaceGeometries('SHAPED WMA', 'shapes.geojson', [
      { type: 'Polygon', coordinates: [ring] },
    ]);
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });

    const gzipped = await app.request('/api/public-lands/outlines', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(gzipped.headers.get('Content-Encoding')).toBe('gzip');

    const res = await app.request('/api/public-lands/outlines');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    const body = (await res.json()) as LandOutlinesResponse;
    expect(body.features).toHaveLength(1);
    expect(body.features[0]).toMatchObject({
      geometry: { type: 'MultiPolygon', coordinates: [[ring]] },
      properties: { location_type: 'WMA', labels: [{ fit_zoom: 11.8 }] },
    });
    // One piece: its name goes in the middle of the square.
    const [labelLon = 0, labelLat = 0] = body.features[0]?.properties.labels[0]?.point ?? [];
    expect(labelLon).toBeCloseTo(-85.2, 3);
    expect(labelLat).toBeCloseTo(34.3, 3);
    expect(body.sources).toEqual([]);

    // Weak: the gzip and identity bodies share it.
    const etag = res.headers.get('ETag') ?? '';
    expect(etag).toMatch(/^W\/"[0-9a-f]{40}"$/);
    const again = await app.request('/api/public-lands/outlines', { headers: { 'If-None-Match': etag } });
    expect(again.status).toBe(304);
    const strong = etag.slice(2);
    expect((await app.request('/api/public-lands/outlines', { headers: { 'If-None-Match': strong } })).status).toBe(
      304,
    );

    // Mutating shapes invalidates the cached outline payload and ETag.
    await stores.publicLands.replaceGeometries('PINNED WMA', 'shapes.geojson', [
      { type: 'Polygon', coordinates: [ring] },
    ]);
    const staleReval = await app.request('/api/public-lands/outlines', { headers: { 'If-None-Match': etag } });
    expect(staleReval.status).toBe(200);
    const updatedBody = (await staleReval.json()) as LandOutlinesResponse;
    expect(updatedBody.features).toHaveLength(2);
    const nextEtag = staleReval.headers.get('ETag') ?? '';
    expect(nextEtag).not.toBe(etag);
    const freshReval = await app.request('/api/public-lands/outlines', { headers: { 'If-None-Match': nextEtag } });
    expect(freshReval.status).toBe(304);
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
      access: { lat: 34.214966, lon: -84.671466 },
      outline: [],
      rut: null,
      notices: [],
      nearbyHarvest: { bear: null, turkey: null },
      dnrInfo: null,
      feralHogs: { status: 'unknown', animal: 'Feral Hog', sections_without: [] },
      corps: null,
      mast: null,
      outlineSource: null,
      areas: [],
      changes: [],
      trophy: {
        antlers: null,
        place: null,
        scored_areas: 0,
        county_records: [],
        publishers: { list: 'Georgia Outdoor News', registry: 'Georgia DNR' },
      },
    });
    const again = await app.request(`/api/public-lands/${String(id)}`, {
      headers: { 'If-None-Match': res.headers.get('etag') ?? '' },
    });
    expect(again.status).toBe(304);
  });

  it('outlines polygons only: point shapes are left out of `outline`', async () => {
    const stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Shaped WMA', locationType: 'WMA', zones: [], counties: ['Floyd'], position: { lat: 34.3, lon: -85.2 } },
    ]);
    const polygon = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-85.25, 34.25],
          [-85.15, 34.25],
          [-85.15, 34.35],
          [-85.25, 34.35],
          [-85.25, 34.25],
        ],
      ],
    };
    await stores.publicLands.replaceGeometries('SHAPED WMA', 'shapes.geojson', [
      polygon,
      { type: 'Point', coordinates: [-85.2, 34.3] },
    ]);
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
    const [land] = await stores.publicLands.findNear({ lat: 34.3, lon: -85.2, radiusMiles: 5 });

    const res = await app.request(`/api/public-lands/${String(land?.id ?? 0)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as PublicLandDto;
    expect(body.outline).toEqual([polygon]);
    expect(body.point).not.toBeNull();
    expect(body.counties).toEqual(['Floyd']);
  });

  it('answers 404 for an unknown land and 400 for a bad id', async () => {
    const app = await seededApp();
    expect((await app.request('/api/public-lands/9999')).status).toBe(404);
    expect((await app.request('/api/public-lands/abc')).status).toBe(400);
  });
});

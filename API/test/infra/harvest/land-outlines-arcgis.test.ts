import { describe, expect, it } from 'vitest';
import { UpstreamError } from '../../../src/domain/errors.js';
import { ArcgisLandOutlineSource } from '../../../src/infra/harvest/land-outlines-arcgis.js';
import { createLogger } from '../../../src/lib/logger.js';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const square = (x: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, 33],
      [x + 0.1, 33],
      [x + 0.1, 33.1],
      [x, 33.1],
      [x, 33],
    ],
  ],
});
const page = (features: { name: unknown; geometry: unknown }[], field: string, more?: 'top' | 'properties') =>
  json({
    type: 'FeatureCollection',
    features: features.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { [field]: f.name } })),
    ...(more === 'top' ? { exceededTransferLimit: true } : {}),
    ...(more === 'properties' ? { properties: { exceededTransferLimit: true } } : {}),
  });

function harness(responses: (() => Response)[]) {
  let now = 0;
  const urls: URL[] = [];
  const source = new ArcgisLandOutlineSource({
    rpm: 4,
    dnrUrl: 'https://example.test/DNR/FeatureServer/0',
    padusUrl: 'https://example.test/PADUS/MapServer/0',
    logger: createLogger('error'),
    now: () => now,
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
    random: () => 0,
    fetchFn: (input) => {
      urls.push(new URL(input instanceof Request ? input.url : input.toString()));
      const next = responses.shift();
      if (!next) throw new Error('unexpected request');
      return Promise.resolve(next());
    },
  });
  return { source, urls };
}

describe('ArcgisLandOutlineSource', () => {
  it('reads named polygons as GeoJSON, page by page, DNR first', async () => {
    const { source, urls } = harness([
      () =>
        page(
          [
            { name: ' COHUTTA  WMA ', geometry: square(-84.7) },
            { name: '', geometry: square(-84) },
          ],
          'NAME',
          'properties',
        ),
      () => page([{ name: 'BERRY COLLEGE WMA', geometry: square(-85.2) }], 'NAME'),
      () =>
        page(
          [
            {
              name: 'Chattahoochee National Forest',
              geometry: { type: 'MultiPolygon', coordinates: [square(-84).coordinates] },
            },
            { name: 'A trail', geometry: { type: 'LineString', coordinates: [[-84, 33]] } },
            { name: 'No shape', geometry: null },
          ],
          'Unit_Nm',
          'top',
        ),
      () => page([], 'Unit_Nm'),
    ]);
    const [dnr, padus] = await source.fetch();

    expect(urls.map((u) => [u.pathname, u.searchParams.get('resultOffset')])).toEqual([
      ['/DNR/FeatureServer/0/query', '0'],
      ['/DNR/FeatureServer/0/query', expect.any(String)],
      ['/PADUS/MapServer/0/query', '0'],
      ['/PADUS/MapServer/0/query', expect.any(String)],
    ]);
    expect(urls[1]?.searchParams.get('resultOffset')).not.toBe('0');
    for (const u of urls) {
      expect(u.searchParams.get('f')).toBe('geojson');
      expect(u.searchParams.get('outSR')).toBe('4326');
      expect(u.searchParams.get('returnGeometry')).toBe('true');
      expect(u.searchParams.get('maxAllowableOffset')).toBe('0.00005');
    }
    expect(urls[2]?.searchParams.get('where')).toBe("State_Nm='GA' AND Mang_Name IN ('SDNR','USACE','USFS','FWS')");
    expect(dnr?.source).toMatchObject({ key: 'ga-dnr', version: 'dnr18b', citation: null });
    expect(dnr?.polygons.map((p) => p.name)).toEqual(['COHUTTA WMA', 'BERRY COLLEGE WMA']);
    expect(padus?.source).toMatchObject({ key: 'pad-us', version: 'PAD-US 4.1' });
    expect(padus?.source.citation).toContain('doi.org/10.5066/P96WBCHS');
    expect(padus?.polygons.map((p) => [p.name, p.geometry.type])).toEqual([
      ['Chattahoochee National Forest', 'MultiPolygon'],
    ]);
  });

  it('refuses an empty layer and an error reply', async () => {
    await expect(harness([() => page([], 'NAME'), () => page([], 'Unit_Nm')]).source.fetch()).rejects.toThrow(
      UpstreamError,
    );
    const refused = harness([() => json({ error: { code: 400, message: 'Invalid query' } })]);
    await expect(refused.source.fetch()).rejects.toThrow('refused the query: Invalid query');
  });
});

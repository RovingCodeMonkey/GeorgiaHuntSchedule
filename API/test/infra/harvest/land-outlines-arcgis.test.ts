import { describe, expect, it } from 'vitest';
import { UpstreamError } from '../../../src/domain/errors.js';
import type { ArcgisFeature } from '../../../src/infra/harvest/arcgis-client.js';
import {
  ArcgisLandOutlineSource,
  designatedAreas,
  huntingMapPolygons,
} from '../../../src/infra/harvest/land-outlines-arcgis.js';
import { createLogger } from '../../../src/lib/logger.js';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const square = (x: number) => ({
  type: 'Polygon' as const,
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
const page = (features: { properties: Record<string, unknown>; geometry: unknown }[], more?: 'top' | 'properties') =>
  json({
    type: 'FeatureCollection',
    features: features.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: f.properties })),
    ...(more === 'top' ? { exceededTransferLimit: true } : {}),
    ...(more === 'properties' ? { properties: { exceededTransferLimit: true } } : {}),
  });
const feature = (properties: Record<string, unknown>, x: number): ArcgisFeature =>
  ({ type: 'Feature', properties, geometry: square(x) }) as unknown as ArcgisFeature;

function harness(responses: (() => Response)[]) {
  let now = 0;
  const urls: URL[] = [];
  const source = new ArcgisLandOutlineSource({
    rpm: 4,
    huntingMapUrl: 'https://example.test/WMA/FeatureServer',
    dnrUrl: 'https://example.test/DNR/FeatureServer/0',
    padusUrl: 'https://example.test/PADUS/MapServer/0',
    fwsUrl: 'https://example.test/FWS/FeatureServer/0',
    mirtaUrl: 'https://example.test/MIRTA/FeatureServer/0',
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
  it('reads the hunting map, then DNR 2018, the refuges, the installations, then PAD-US, page by page', async () => {
    const { source, urls } = harness([
      () =>
        page(
          [
            { properties: { PropName: ' COHUTTA  WMA ', Tract_Name: null }, geometry: square(-84.7) },
            { properties: { PropName: '', Tract_Name: null }, geometry: square(-84) },
          ],
          'properties',
        ),
      () => page([{ properties: { PropName: 'TOWNSEND WMA', Tract_Name: 'NORTH' }, geometry: square(-81.5) }]),
      () => page([{ properties: { PropName: 'ROGERS WMA' }, geometry: square(-82) }]),
      () =>
        page([
          {
            properties: { PropName: 'COHUTTA WMA', Name: 'Lake', Designation: 'No Hunting Zone' },
            geometry: square(-84.7),
          },
        ]),
      () => page([{ properties: { NAME: 'BERRY COLLEGE WMA' }, geometry: square(-85.2) }]),
      () =>
        page([
          { properties: { ORGNAME: 'PIEDMONT NATIONAL WILDLIFE REFUGE' }, geometry: square(-83.7) },
          { properties: { ORGNAME: 'PIEDMONT NATIONAL WILDLIFE REFUGE' }, geometry: square(-83.6) },
        ]),
      () => page([{ properties: { SITENAME: 'Fort Stewart' }, geometry: square(-81.6) }]),
      () =>
        page(
          [
            {
              properties: { Unit_Nm: 'Chattahoochee National Forest' },
              geometry: { type: 'MultiPolygon', coordinates: [square(-84).coordinates] },
            },
            { properties: { Unit_Nm: 'A trail' }, geometry: { type: 'LineString', coordinates: [[-84, 33]] } },
            { properties: { Unit_Nm: 'No shape' }, geometry: null },
          ],
          'top',
        ),
      () => page([]),
    ]);
    const { outlines, areas } = await source.fetch();

    expect(urls.map((u) => [u.pathname, u.searchParams.get('resultOffset')])).toEqual([
      ['/WMA/FeatureServer/14/query', '0'],
      ['/WMA/FeatureServer/14/query', expect.any(String)],
      ['/WMA/FeatureServer/17/query', '0'],
      ['/WMA/FeatureServer/16/query', '0'],
      ['/DNR/FeatureServer/0/query', '0'],
      ['/FWS/FeatureServer/0/query', '0'],
      ['/MIRTA/FeatureServer/0/query', '0'],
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
    expect(urls[0]?.searchParams.get('where')).toBe("Public_Map IS NULL OR Public_Map <> 'No'");
    // The refuge layer has no state field: a box around Georgia, and only the refuge's own land.
    expect(urls[5]?.searchParams.get('where')).toBe("RSL_TYPE='NWR' AND INTTYPE1 IN ('O','S','A')");
    expect(urls[5]?.searchParams.get('geometry')).toBe('-85.61,30.35,-80.75,35');
    expect(urls[5]?.searchParams.get('geometryType')).toBe('esriGeometryEnvelope');
    expect(urls[5]?.searchParams.get('inSR')).toBe('4326');
    expect(urls[6]?.searchParams.get('where')).toBe("STATENAMECODE='GA'");
    expect(urls[6]?.searchParams.get('geometry')).toBeNull();
    expect(urls[7]?.searchParams.get('where')).toBe(
      "State_Nm='GA' AND Mang_Name IN ('SDNR','USACE','USFS','FWS','NPS')",
    );

    const [map, dnr, refuges, posts, padus] = outlines;
    expect(refuges?.source).toMatchObject({ key: 'fws', citation: null });
    expect(refuges?.polygons.map((p) => p.name)).toEqual([
      'PIEDMONT NATIONAL WILDLIFE REFUGE',
      'PIEDMONT NATIONAL WILDLIFE REFUGE',
    ]);
    expect(posts?.source).toMatchObject({ key: 'dod', citation: null });
    expect(posts?.polygons.map((p) => p.name)).toEqual(['Fort Stewart']);
    expect(map?.source).toMatchObject({ key: 'ga-dnr-wma', citation: null });
    expect(map?.polygons.map((p) => p.name)).toEqual([
      'COHUTTA WMA',
      'TOWNSEND WMA',
      'TOWNSEND WMA - NORTH',
      'ROGERS WMA',
    ]);
    expect(dnr?.source).toMatchObject({ key: 'ga-dnr', version: 'dnr18b', citation: null });
    expect(dnr?.polygons.map((p) => p.name)).toEqual(['BERRY COLLEGE WMA']);
    expect(padus?.source).toMatchObject({ key: 'pad-us', version: 'PAD-US 4.1' });
    expect(padus?.source.citation).toContain('doi.org/10.5066/P96WBCHS');
    expect(padus?.polygons.map((p) => [p.name, p.geometry.type])).toEqual([
      ['Chattahoochee National Forest', 'MultiPolygon'],
    ]);
    expect(areas).toEqual([
      { property: 'COHUTTA WMA', name: 'Lake', designation: 'No Hunting Zone', geometry: square(-84.7) },
    ]);
  });

  it('refuses an empty hunting map and an error reply', async () => {
    await expect(
      harness([() => page([]), () => page([]), () => page([]), () => page([]), () => page([])]).source.fetch(),
    ).rejects.toThrow(UpstreamError);
    const refused = harness([() => json({ error: { code: 400, message: 'Invalid query' } })]);
    await expect(refused.source.fetch()).rejects.toThrow('refused the query: Invalid query');
  });
});

describe('huntingMapPolygons', () => {
  it('names each tract under its property, unless the property already ends with it', () => {
    const names = huntingMapPolygons(
      [
        feature({ PropName: 'ELBERT COUNTY WMA', Tract_Name: 'Elbert' }, -82.8),
        feature({ PropName: 'ELBERT COUNTY WMA', Tract_Name: 'COUNTY WMA' }, -82.7),
        feature({ PropName: 'OCONEE WMA', Tract_Name: 'Lane Tract' }, -83.3),
      ],
      [],
    ).map((p) => p.name);
    expect(names).toEqual([
      'ELBERT COUNTY WMA',
      'ELBERT COUNTY WMA - Elbert',
      'ELBERT COUNTY WMA',
      'OCONEE WMA',
      'OCONEE WMA - Lane Tract',
    ]);
  });

  it('takes dove fields only for properties the boundary layer lacks', () => {
    const names = huntingMapPolygons(
      [feature({ PropName: 'Oconee WMA', Tract_Name: null }, -83.3)],
      [feature({ PropName: 'OCONEE WMA' }, -83.2), feature({ PropName: 'ROGERS STATE PRISON FARM DOVE FIELDS' }, -82)],
    ).map((p) => p.name);
    expect(names).toEqual(['Oconee WMA', 'ROGERS STATE PRISON FARM DOVE FIELDS']);
  });
});

describe('designatedAreas', () => {
  it('keeps areas with a property, a designation and a polygon', () => {
    const areas = designatedAreas([
      feature({ PropName: 'COHUTTA WMA', Name: '  ', Designation: 'Archery' }, -84.7),
      feature({ PropName: 'COHUTTA WMA', Name: 'Field', Designation: null }, -84.7),
      feature({ PropName: null, Name: 'Field', Designation: 'Archery' }, -84.7),
    ]);
    expect(areas).toEqual([{ property: 'COHUTTA WMA', name: null, designation: 'Archery', geometry: square(-84.7) }]);
  });
});

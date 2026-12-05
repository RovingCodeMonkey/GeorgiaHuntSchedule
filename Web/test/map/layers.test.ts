import { describe, expect, it } from 'vitest';
import type { HuntLocationFeature } from '../../src/api/client';
import {
  boundsOf,
  colorFor,
  geometryBounds,
  LOCATION_TYPE_COLORS,
  OTHER_COLOR,
  radiusRing,
  toFeatureCollection,
} from '../../src/map/layers';

const point = (id: number, lon: number, lat: number, type: string | null = 'WMA'): HuntLocationFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: {
    public_land_id: id,
    name: `Land ${String(id)}`,
    location_type: type as HuntLocationFeature['properties']['location_type'],
    hunt_count: 3,
    animals: ['Deer'],
    distance_miles: null,
    rut: null,
  },
});

describe('map data shaping', () => {
  it('fits all points plus the search point', () => {
    expect(boundsOf([point(1, -84, 33), point(2, -83, 34)])).toEqual([
      [-84, 33],
      [-83, 34],
    ]);
    expect(boundsOf([point(1, -84, 33)], { lat: 31, lon: -85 })).toEqual([
      [-85, 31],
      [-84, 33],
    ]);
    expect(boundsOf([])).toBeNull();
  });

  it('fits geometries of any type: points, polygons with holes, multi-polygons', () => {
    const square = (lon: number, lat: number, size: number): number[][] => [
      [lon, lat],
      [lon + size, lat],
      [lon + size, lat + size],
      [lon, lat + size],
      [lon, lat],
    ];
    expect(
      geometryBounds([
        { type: 'Polygon', coordinates: [square(-84, 33, 1), square(-83.8, 33.2, 0.2)] },
        { type: 'MultiPolygon', coordinates: [[square(-82, 32, 0.5)], [square(-85, 34, 0.1)]] },
        { type: 'Point', coordinates: [-81.5, 35] },
      ]),
    ).toEqual([
      [-85, 32],
      [-81.5, 35],
    ]);
    expect(geometryBounds([{ type: 'Point', coordinates: [-84, 33, 250] }])).toEqual([
      [-84, 33],
      [-84, 33],
    ]); // a third (altitude) value is ignored
    expect(geometryBounds([])).toBeNull();
    expect(geometryBounds([{ type: 'Polygon', coordinates: [] }])).toBeNull();
  });

  it('colours points by location type', () => {
    expect(colorFor('WMA')).toBe(LOCATION_TYPE_COLORS.WMA);
    expect(colorFor(null)).toBe(OTHER_COLOR);
    expect(colorFor('Statewide')).toBe(OTHER_COLOR);
  });

  it('builds a GeoJSON source keyed by public land id', () => {
    const fc = toFeatureCollection([point(7, -84, 33)]);
    expect(fc.features[0]).toMatchObject({ id: 7, geometry: { coordinates: [-84, 33] } });
  });

  it('draws the radius ring around the search point', () => {
    const ring = radiusRing({ lat: 33, lon: -84 }, 25);
    const lats = ring.geometry.coordinates[0]?.map(([, lat]) => lat ?? 0) ?? [];
    // 25 miles is about 0.36° of latitude.
    expect(Math.max(...lats)).toBeCloseTo(33.36, 1);
    expect(Math.min(...lats)).toBeCloseTo(32.64, 1);
  });
});

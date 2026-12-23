import type { LayerProps } from 'react-map-gl/maplibre';
import { describe, expect, it } from 'vitest';
import type { HuntLocationFeature } from '../../src/api/client';
import {
  BARE_POINT_HIT_LAYER,
  BARE_POINT_LAYER,
  boundsOf,
  CLUSTER_MAX_ZOOM,
  colorFor,
  FOCUS_ZOOM,
  focusTarget,
  geometryBounds,
  LOCATION_TYPE_COLORS,
  locationLayers,
  OTHER_COLOR,
  OUTLINE_FILL_LAYER,
  OUTLINE_ZOOM,
  EDGED_STATE,
  outlineLayers,
  OUTLINES_SOURCE,
  POINT_HIT_LAYER,
  POINT_HIT_RADIUS,
  POINT_LAYER,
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
    land_change: null,
    archery_only: false,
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

  it('fits the results’ outlines too, not just their pins', () => {
    const shape = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [-84.5, 32.5],
            [-83.9, 32.5],
            [-83.9, 33.2],
            [-84.5, 32.5],
          ],
        ],
      ],
    };
    expect(boundsOf([point(1, -84, 33)], null, [shape])).toEqual([
      [-84.5, 32.5],
      [-83.9, 33.2],
    ]);
  });

  it('draws the results’ outlines and drops their dots once zoomed past clustering', () => {
    // Background layers have no filter, so LayerProps doesn't declare one.
    const filterOf = (layer: LayerProps | undefined): unknown =>
      layer && 'filter' in layer ? layer.filter : undefined;
    const [fill, line, hover] = outlineLayers([4, 7]);
    expect(fill).toMatchObject({ id: OUTLINE_FILL_LAYER, type: 'fill', source: OUTLINES_SOURCE });
    expect(filterOf(fill)).toEqual(['in', ['get', 'public_land_id'], ['literal', [4, 7]]]);
    expect(filterOf(line)).toEqual(filterOf(fill));
    // The thick edge follows a feature state, so marking another land changes no layer.
    expect(filterOf(hover)).toEqual(filterOf(fill));
    expect(hover).toMatchObject({
      paint: { 'line-opacity': ['case', ['boolean', ['feature-state', EDGED_STATE], false], 1, 0] },
    });

    const layers = locationLayers([4]);
    const dots = layers.find((l) => l.id === POINT_LAYER);
    const bare = layers.find((l) => l.id === BARE_POINT_LAYER);
    expect(dots).toMatchObject({ maxzoom: OUTLINE_ZOOM });
    expect(bare).toMatchObject({ minzoom: OUTLINE_ZOOM });
    expect(filterOf(bare)).toEqual([
      'all',
      ['!', ['has', 'point_count']],
      ['!', ['in', ['get', 'public_land_id'], ['literal', [4]]]],
    ]);
    expect(OUTLINE_ZOOM).toBe(CLUSTER_MAX_ZOOM + 1);
  });

  it('keeps dots small, sized by zoom, each over an invisible wider tap target', () => {
    type Drawn = LayerProps & { paint?: Record<string, unknown>; minzoom?: number; maxzoom?: number };
    const layers = locationLayers([4]) as Drawn[];
    const byId = (id: string) => layers.find((l) => l.id === id);
    // A zoom curve `[interpolate, linear, zoom, z0, r0, z1, r1]` evaluated at z (clamped at the ends).
    const radiusAt = (id: string, z: number): number => {
      const [, , , z0, r0, z1, r1] = byId(id)?.paint?.['circle-radius'] as number[];
      const t = Math.min(1, Math.max(0, (z - (z0 ?? 0)) / ((z1 ?? 0) - (z0 ?? 0))));
      return (r0 ?? 0) + t * ((r1 ?? 0) - (r0 ?? 0));
    };
    expect(radiusAt(POINT_LAYER, 6)).toBe(5);
    expect(radiusAt(POINT_LAYER, 9)).toBe(7);
    expect(radiusAt(BARE_POINT_LAYER, OUTLINE_ZOOM)).toBe(7);
    expect(radiusAt(BARE_POINT_LAYER, 16)).toBe(5);
    expect(byId(POINT_LAYER)?.paint?.['circle-stroke-width']).toBe(1.5);

    // Each hit layer sits under its dots, with the same zooms and filter, and draws nothing.
    const ids = layers.map((l) => l.id);
    for (const [hitId, dotId] of [
      [POINT_HIT_LAYER, POINT_LAYER],
      [BARE_POINT_HIT_LAYER, BARE_POINT_LAYER],
    ] as const) {
      const [hit, dot] = [byId(hitId), byId(dotId)];
      expect(ids.indexOf(hitId)).toBe(ids.indexOf(dotId) - 1);
      expect(hit?.paint).toEqual({ 'circle-radius': POINT_HIT_RADIUS, 'circle-opacity': 0 });
      expect(hit && 'filter' in hit ? hit.filter : null).toEqual(dot && 'filter' in dot ? dot.filter : undefined);
      expect([hit?.minzoom, hit?.maxzoom]).toEqual([dot?.minzoom, dot?.maxzoom]);
    }
    expect(POINT_HIT_RADIUS * 2).toBeGreaterThanOrEqual(24);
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
    // Drawn where distances are measured from: the rounded point.
    expect(radiusRing({ lat: 33.0049, lon: -84.0049 }, 25)).toEqual(ring);
  });
});

describe('showing one land from a card', () => {
  it("fits the land's outline when it has one", () => {
    const outline = {
      type: 'Polygon',
      coordinates: [
        [
          [-85.2, 34.2],
          [-85.0, 34.2],
          [-85.0, 34.4],
          [-85.2, 34.2],
        ],
      ],
    };
    expect(focusTarget(point(1, -85.1, 34.3), outline)).toEqual({
      bounds: [
        [-85.2, 34.2],
        [-85.0, 34.4],
      ],
    });
  });

  it('zooms to its dot, past clustering, without one', () => {
    expect(focusTarget(point(1, -84, 33), null)).toEqual({ center: [-84, 33], zoom: FOCUS_ZOOM });
    expect(FOCUS_ZOOM).toBeGreaterThan(CLUSTER_MAX_ZOOM);
  });
});

import { readFileSync } from 'node:fs';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import {
  distanceMiles,
  FIT_PIXELS,
  fitZoom,
  geometryBounds,
  interiorPoint,
  labelPoint,
  searchBox,
} from '../../src/lib/geo.js';

describe('labelPoint', () => {
  it('puts every committed outline’s name inside its shape', () => {
    const shapes = JSON.parse(readFileSync(new URL('../../seed/land-shapes.geojson', import.meta.url), 'utf8')) as {
      features: { geometry: MultiPolygon; properties: { land: string } }[];
    };
    expect(shapes.features.length).toBeGreaterThan(100);
    const outside = shapes.features.filter((f) => {
      const point = labelPoint(f.geometry);
      return !point || !booleanPointInPolygon(point, f.geometry);
    });
    expect(outside.map((f) => f.properties.land)).toEqual([]);
  });

  it('stays inside a crescent whose centroid falls outside it', () => {
    // A thick C opening east: the box centre and the centroid lie in the open middle.
    const crescent: MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [-84.0, 33.0],
            [-83.6, 33.0],
            [-83.6, 33.1],
            [-83.9, 33.1],
            [-83.9, 33.3],
            [-83.6, 33.3],
            [-83.6, 33.4],
            [-84.0, 33.4],
            [-84.0, 33.0],
          ],
        ],
      ],
    };
    const centre: [number, number] = [-83.8, 33.2];
    expect(booleanPointInPolygon(centre, crescent)).toBe(false);
    const point = labelPoint(crescent);
    expect(point && booleanPointInPolygon(point, crescent)).toBe(true);
  });

  it('labels the largest part, and nothing without parts', () => {
    const square = (w: number, s: number, size: number): [number, number][][] => [
      [
        [w, s],
        [w + size, s],
        [w + size, s + size],
        [w, s + size],
        [w, s],
      ],
    ];
    const point = labelPoint({ type: 'MultiPolygon', coordinates: [square(-84, 33, 0.01), square(-83, 34, 0.2)] });
    expect(point?.[0]).toBeCloseTo(-82.9, 3);
    expect(point?.[1]).toBeCloseTo(34.1, 3);
    expect(labelPoint({ type: 'MultiPolygon', coordinates: [] })).toBeNull();
  });
});

describe('fitZoom', () => {
  it('is the zoom at which the largest part’s wider side spans FIT_PIXELS', () => {
    // 1° of longitude by a sliver of latitude, on the equator: 512 · 2^z / 360 px a degree.
    const wide: MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [1, 0],
            [1, 0.001],
            [0, 0.001],
            [0, 0],
          ],
        ],
      ],
    };
    expect(fitZoom(wide)).toBe(Math.round(Math.log2((FIT_PIXELS * 360) / 512) * 10) / 10);
    // Twice as wide: one zoom step sooner.
    const wider: MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [2, 0],
            [2, 0.001],
            [0, 0.001],
            [0, 0],
          ],
        ],
      ],
    };
    expect((fitZoom(wide) ?? 0) - (fitZoom(wider) ?? 0)).toBeCloseTo(1, 1);
    expect(fitZoom({ type: 'MultiPolygon', coordinates: [] })).toBeNull();
  });
});

describe('interiorPoint', () => {
  const square = (w: number, s: number, e: number, n: number): number[][][] => [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ];

  it('takes the largest polygon’s box centre when it lies inside', () => {
    expect(interiorPoint([square(0, 0, 0.1, 0.1), square(1, 1, 2, 2)])).toEqual({ lat: 1.5, lon: 1.5 });
    expect(interiorPoint([])).toBeNull();
  });

  it('finds a point inside a shape whose box centre falls outside it', () => {
    // An L: the box centre (1, 1) is in the missing corner.
    const l = [
      [
        [0, 0],
        [2, 0],
        [2, 0.5],
        [0.5, 0.5],
        [0.5, 2],
        [0, 2],
        [0, 0],
      ],
    ];
    const p = interiorPoint([l]);
    expect(p !== null && (p.lon <= 0.5 || p.lat <= 0.5)).toBe(true);
  });
});

describe('geo helpers', () => {
  it('widens the search box east–west at Georgia latitudes', () => {
    const box = searchBox(33.75, -84.39, 69);
    expect(box.maxLat - box.minLat).toBeCloseTo(2, 5); // ±1° of latitude
    expect((box.maxLon - box.minLon) / 2).toBeCloseTo(1 / Math.cos((33.75 * Math.PI) / 180), 5);
  });

  it('measures point-to-point great-circle miles', () => {
    // Atlanta → Macon is about 78 miles in a straight line.
    const miles = distanceMiles(33.749, -84.388, { type: 'Point', coordinates: [-83.6324, 32.8407] });
    expect(miles).toBeGreaterThan(74);
    expect(miles).toBeLessThan(82);
  });

  it('is 0 inside a polygon and the edge distance outside; multipolygons use the closest part', () => {
    const near = [
      [
        [-84.05, 32.95],
        [-83.95, 32.95],
        [-83.95, 33.05],
        [-84.05, 33.05],
        [-84.05, 32.95],
      ],
    ];
    const far = [
      [
        [-84.05, 35.45],
        [-83.95, 35.45],
        [-83.95, 35.55],
        [-84.05, 35.55],
        [-84.05, 35.45],
      ],
    ];
    expect(distanceMiles(33.0, -84.0, { type: 'Polygon', coordinates: near })).toBe(0);
    const outside = distanceMiles(32.9, -84.0, { type: 'MultiPolygon', coordinates: [far, near] });
    expect(outside).toBeGreaterThan(3.3);
    expect(outside).toBeLessThan(3.6);
  });

  it('computes geometry bounds', () => {
    expect(
      geometryBounds({
        type: 'MultiPoint',
        coordinates: [
          [-84, 33],
          [-83, 34],
        ],
      }),
    ).toEqual({
      minLon: -84,
      minLat: 33,
      maxLon: -83,
      maxLat: 34,
    });
  });
});

import { readFileSync } from 'node:fs';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import turfDistance from '@turf/distance';
import { pointToPolygonDistance } from '@turf/point-to-polygon-distance';
import type { MultiPolygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import {
  compiledDistanceMiles,
  compileGeometry,
  distanceMiles,
  FIT_PIXELS,
  fitZoom,
  geometryBounds,
  interiorPoint,
  LABEL_PARTS_MAX,
  labelParts,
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

describe('labelParts', () => {
  /** A square `size` degrees across at (w, s), as one MultiPolygon part. */
  const square = (w: number, s: number, size: number): [number, number][][] => [
    [
      [w, s],
      [w + size, s],
      [w + size, s + size],
      [w, s + size],
      [w, s],
    ],
  ];

  it('names the largest piece first, then each big enough piece far enough from the others', () => {
    const parts = labelParts({
      type: 'MultiPolygon',
      coordinates: [
        square(-84, 33, 0.022), // ~5 km²: 13 % of the largest, named
        square(-83, 34, 0.06), // the largest, ~33 km²
        square(-84.5, 33, 0.005), // 0.23 km²: under 0.5 km²
        square(-82, 32, 0.015), // ~2.1 km² but under 10 % of the largest
        square(-84.021, 33, 0.02), // big enough, but its name lands about 2 km from the one beside it
      ],
    });
    expect(parts).toHaveLength(2);
    expect(parts[0]?.point[0]).toBeCloseTo(-82.97, 3);
    expect(parts[1]?.point[0]).toBeCloseTo(-83.989, 3);
    // A smaller piece fades later: 0.06 / 0.022 times narrower, about 1.4 zoom steps.
    expect((parts[1]?.fit_zoom ?? 0) - (parts[0]?.fit_zoom ?? 0)).toBeCloseTo(Math.log2(0.06 / 0.022), 0);
    expect(parts[0]?.fit_zoom).toBe(fitZoom({ type: 'MultiPolygon', coordinates: [square(-83, 34, 0.06)] }));
  });

  it(`stops at ${String(LABEL_PARTS_MAX)} names, and gives none without parts`, () => {
    const many = Array.from({ length: 20 }, (_, i) => square(-84 + i * 0.1, 33, 0.02));
    expect(labelParts({ type: 'MultiPolygon', coordinates: many })).toHaveLength(LABEL_PARTS_MAX);
    expect(labelParts({ type: 'MultiPolygon', coordinates: [] })).toEqual([]);
  });

  it('puts every committed outline’s names inside its shape, its largest piece’s first', () => {
    const shapes = JSON.parse(readFileSync(new URL('../../seed/land-shapes.geojson', import.meta.url), 'utf8')) as {
      features: { geometry: MultiPolygon; properties: { land: string } }[];
    };
    let multi = 0;
    for (const { geometry, properties } of shapes.features) {
      const parts = labelParts(geometry);
      expect(parts[0]?.point, properties.land).toEqual(labelPoint(geometry));
      expect(
        parts.every((p) => booleanPointInPolygon([...p.point], geometry)),
        properties.land,
      ).toBe(true);
      if (parts.length > 1) multi++;
    }
    expect(multi).toBeGreaterThan(20);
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

describe('compiledDistanceMiles', () => {
  const shapes = JSON.parse(readFileSync(new URL('../../seed/land-shapes.geojson', import.meta.url), 'utf8')) as {
    features: { geometry: MultiPolygon; properties: { land: string } }[];
  };

  /** A repeatable stream of numbers in [0, 1) (a small linear congruential generator). */
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }

  /** A point inside a hole of the shape (and outside its other parts), when one is wide enough to find. */
  function pointInHole(shape: MultiPolygon): [number, number] | null {
    for (const part of shape.coordinates) {
      for (const hole of part.slice(1)) {
        const point = labelPoint({ type: 'MultiPolygon', coordinates: [[hole]] });
        if (point && !booleanPointInPolygon(point, shape)) return point;
      }
    }
    return null;
  }

  it('matches Turf on every committed outline: inside, in holes, near edges and up to 250 miles away', () => {
    const next = random(7);
    let worst = 0;
    let holes = 0;
    for (const { geometry, properties } of shapes.features) {
      const compiled = compileGeometry(geometry);
      const turfMiles = (lon: number, lat: number): number =>
        Math.max(0, pointToPolygonDistance([lon, lat], geometry, { units: 'miles' }));
      const inside = labelPoint(geometry);
      if (inside) expect(compiledDistanceMiles(inside[1], inside[0], compiled), properties.land).toBe(0);
      const hole = pointInHole(geometry);
      if (hole) {
        holes++;
        expect(compiledDistanceMiles(hole[1], hole[0], compiled), properties.land).toBeGreaterThan(0);
      }
      const [lon0 = 0, lat0 = 0] = geometry.coordinates[0]?.[0]?.[0] ?? [];
      const samples: [number, number][] = [
        ...(hole ? [hole] : []),
        [lon0 + 0.001, lat0 + 0.001],
        [lon0 - 0.01, lat0],
        ...Array.from({ length: 3 }, (): [number, number] => {
          const miles = next() * 250;
          const angle = next() * 2 * Math.PI;
          const lat = lat0 + (miles / 69) * Math.sin(angle);
          return [lon0 + ((miles / 69) * Math.cos(angle)) / Math.cos((lat0 * Math.PI) / 180), lat];
        }),
      ];
      for (const [lon, lat] of samples) {
        worst = Math.max(worst, Math.abs(compiledDistanceMiles(lat, lon, compiled) - turfMiles(lon, lat)));
      }
    }
    expect(holes).toBeGreaterThan(5);
    expect(worst).toBeLessThan(0.005);
  }, 60_000);

  it('gives the same miles within a limit, and skips a shape wholly beyond it', () => {
    const [first] = shapes.features;
    if (!first) throw new Error('no committed outlines');
    const compiled = compileGeometry(first.geometry);
    const [lon0 = 0, lat0 = 0] = first.geometry.coordinates[0]?.[0]?.[0] ?? [];
    const miles = compiledDistanceMiles(lat0 + 0.5, lon0, compiled);
    expect(miles).toBeGreaterThan(0);
    expect(compiledDistanceMiles(lat0 + 0.5, lon0, compiled, miles)).toBe(miles);
    expect(compiledDistanceMiles(lat0 + 0.5, lon0, compiled, miles / 2)).toBeGreaterThan(miles / 2);
  });

  it('measures points and multipoints', () => {
    const compiled = compileGeometry({
      type: 'MultiPoint',
      coordinates: [
        [-83.6324, 32.8407],
        [-84.0, 30.0],
      ],
    });
    const miles = compiledDistanceMiles(33.749, -84.388, compiled);
    expect(miles).toBeCloseTo(turfDistance([-84.388, 33.749], [-83.6324, 32.8407], { units: 'miles' }), 5);
  });
});

import { describe, expect, it } from 'vitest';
import { LandGeoJsonSchema, MAX_POSITIONS } from '../../src/domain/geojson.js';

const ring = [
  [-84.1, 32.9],
  [-83.9, 32.9],
  [-83.9, 33.1],
  [-84.1, 32.9],
];
const polygon = { type: 'Polygon', coordinates: [ring] };

describe('LandGeoJsonSchema', () => {
  it('flattens a FeatureCollection to the shapes a land stores, dropping altitude', () => {
    const parsed = LandGeoJsonSchema.parse({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Near WMA' }, geometry: polygon },
        {
          type: 'Feature',
          properties: null,
          geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [-84, 33, 250] }] },
        },
      ],
    });
    expect(parsed.map((g) => g.type)).toEqual(['Polygon', 'Point']);
    expect(parsed[1]).toEqual({ type: 'Point', coordinates: [-84, 33] });
  });

  it('accepts a bare geometry or a single feature', () => {
    expect(LandGeoJsonSchema.parse(polygon)).toHaveLength(1);
    expect(LandGeoJsonSchema.parse({ type: 'Feature', geometry: polygon })).toHaveLength(1);
  });

  it.each([
    ['an open ring', { type: 'Polygon', coordinates: [ring.slice(0, 3).concat([[-84.2, 33]])] }],
    ['a ring that is too short', { type: 'Polygon', coordinates: [[ring[0], ring[1], ring[0]]] }],
    ['latitude and longitude swapped', { type: 'Point', coordinates: [33, -184] }],
    ['a line', { type: 'LineString', coordinates: ring }],
    ['an empty collection', { type: 'FeatureCollection', features: [] }],
    ['a feature without a shape', { type: 'Feature', geometry: null }],
  ])('rejects %s', (_label, value) => {
    expect(LandGeoJsonSchema.safeParse(value).success).toBe(false);
  });

  it('rejects shapes too detailed to store', () => {
    const big: number[][] = Array.from({ length: MAX_POSITIONS }, (_, i) => [-84 + i / 1e7, 33]);
    big.push(big[0] ?? [0, 0]);
    const result = LandGeoJsonSchema.safeParse({ type: 'Polygon', coordinates: [big] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/Too detailed/);
  });
});

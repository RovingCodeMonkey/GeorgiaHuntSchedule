import type { Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import type { MapImage } from '../../src/domain/corps-areas.js';
import { CorpsMapSourceSchema, type FitArea, type LayerSource } from '../../src/domain/corps-map-sources.js';
import {
  colorMask,
  cropMask,
  enclosedMask,
  fitAreaPolygons,
  fittedRaster,
  layerAreas,
  piecesInside,
  withBridges,
  type LonLat,
} from '../../src/services/corps-maps.js';

const SIZE = 40;
/** 0.001° a pixel, north up, from (-85, 33) at the top-left. */
const CONTROL_POINTS = [
  [0, 0, -85, 33],
  [SIZE, 0, -85 + SIZE / 1000, 33],
  [SIZE, SIZE, -85 + SIZE / 1000, 33 - SIZE / 1000],
  [0, SIZE, -85, 33 - SIZE / 1000],
];

/** White, with a red square outline from (5, 5) to (34, 34), its top broken at x 15–20 (a label). */
function outlinedMap(): MapImage {
  const rgb = new Uint8Array(SIZE * SIZE * 3).fill(255);
  const red = (x: number, y: number): void => {
    const k = (y * SIZE + x) * 3;
    rgb[k + 1] = 0;
    rgb[k + 2] = 0;
  };
  for (let i = 5; i <= 34; i++) {
    if (i < 15 || i > 20) red(i, 5);
    red(i, 34);
    red(5, i);
    red(34, i);
  }
  return { width: SIZE, height: SIZE, rgb };
}

const count = (data: Uint8Array): number => data.reduce((s, v) => s + v, 0);

describe('an outline drawn on a map', () => {
  it('encloses nothing while a label breaks it, and the whole square once bridged', () => {
    const line = colorMask(outlinedMap(), ['#ff0000']);
    expect(count(enclosedMask(line, 0).data)).toBe(count(line.data));
    const bridged = withBridges(line, [[14, 5, 21, 5]], 1);
    expect(count(enclosedMask(bridged, 0).data)).toBe(30 * 30);
  });

  it('puts the enclosed area on the ground through the control points', () => {
    const area: FitArea = {
      name: 'Square',
      designation: 'Hunting area',
      outline: true,
      line: '#ff0000',
      tolerance: 24,
      close_radius: 0,
      bridges: [[14, 5, 21, 5]],
      bridge_width: 1,
    };
    const polygons = fitAreaPolygons(fittedRaster(outlinedMap(), CONTROL_POINTS), area, null);
    expect(polygons).toHaveLength(1);
    const ring = polygons[0]?.[0] ?? [];
    expect(Math.min(...ring.map((p) => p[0]))).toBeCloseTo(-84.995, 6);
    expect(Math.max(...ring.map((p) => p[0]))).toBeCloseTo(-84.965, 6);
    expect(Math.max(...ring.map((p) => p[1]))).toBeCloseTo(32.995, 6);
  });

  it('reads only the pixels inside the crop', () => {
    const line = colorMask(outlinedMap(), ['#ff0000']);
    const left = cropMask(line, [0, 0, 20, 40]);
    let expected = 0;
    for (let k = 0; k < line.data.length; k++) if (line.data[k] === 1 && k % SIZE < 20) expected++;
    expect(count(left.data)).toBe(expected);
    expect(cropMask(line, null)).toBe(line);
  });

  it('reads a filled area by its colours', () => {
    const area = CorpsMapSourceSchema.parse({
      kind: 'fit',
      land: 'Test Lake (USACE)',
      url: 'https://example.test/hunting',
      file: 'map.pdf',
      sha256: 'a'.repeat(64),
      control_points: CONTROL_POINTS,
      note: 'A test',
      areas: [{ name: 'Line', designation: 'Hunting area', outline: true, fill: ['#ff0000'], close_radius: 0 }],
    });
    if (area.kind !== 'fit') throw new Error('not a fit');
    const [line] = area.areas;
    if (!line) throw new Error('no area');
    // The red line itself, as one ring with a hole (the inside isn't red) broken at the label: one piece.
    expect(fitAreaPolygons(fittedRaster(outlinedMap(), CONTROL_POINTS), line, null)).toHaveLength(1);
  });

  it('refuses control points that don’t fit one map', () => {
    const off = CONTROL_POINTS.map((p, i) => (i === 2 ? [p[0] ?? 0, p[1] ?? 0, -84.9, 32.9] : p));
    expect(() => fittedRaster(outlinedMap(), off)).toThrow(/don't fit/);
  });

  it('takes fill colours or a line, never both', () => {
    const base = { name: 'A', designation: 'Hunting area', outline: true };
    const parse = (area: object) =>
      CorpsMapSourceSchema.safeParse({
        kind: 'fit',
        land: 'Test Lake (USACE)',
        url: 'https://example.test/hunting',
        file: 'map.pdf',
        sha256: 'a'.repeat(64),
        control_points: CONTROL_POINTS,
        note: 'A test',
        areas: [area],
      }).success;
    expect(parse({ ...base, fill: ['#ff0000'] })).toBe(true);
    expect(parse({ ...base, fill: ['#ff0000'], line: '#ff0000' })).toBe(false);
    expect(parse(base)).toBe(false);
  });
});

describe('a map layer’s pieces', () => {
  const square = (west: number, south: number): Polygon => ({
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [west + 0.01, south],
        [west + 0.01, south + 0.01],
        [west, south + 0.01],
        [west, south],
      ],
    ],
  });
  const source: LayerSource = {
    kind: 'layer',
    land: 'Test Lake (USACE)',
    url: 'https://example.test/viewer',
    layer: 'https://example.test/FeatureServer/1',
    id_field: 'FID',
    name_field: 'NAME',
    name: null,
    designation_field: 'LEGEND',
    designations: { 'No Hunting Permitted': 'No hunting', 'Hunting Permitted': null },
    designation: null,
    outline: false,
  };

  it('joins pieces with the same name, and leaves out the designations the source drops', () => {
    const areas = layerAreas(
      [
        { properties: { NAME: 'Pier ', LEGEND: 'No Hunting Permitted' }, geometry: square(-83, 34) },
        { properties: { NAME: 'Pier', LEGEND: 'No Hunting Permitted' }, geometry: square(-83.1, 34) },
        { properties: { NAME: 'Open', LEGEND: 'Hunting Permitted' }, geometry: square(-83.2, 34) },
      ],
      source,
    );
    expect(areas.map((a) => [a.name, a.designation, a.polygons.length])).toEqual([['Pier', 'No hunting', 2]]);
  });

  it('refuses a designation the source doesn’t list', () => {
    expect(() =>
      layerAreas([{ properties: { NAME: 'Camp', LEGEND: 'Campground' }, geometry: square(-83, 34) }], source),
    ).toThrow(/Campground/);
  });

  it('names every piece alike when the source gives one name', () => {
    const areas = layerAreas(
      [
        { properties: {}, geometry: square(-83, 34) },
        { properties: {}, geometry: square(-83.1, 34) },
      ],
      { ...source, name_field: null, name: 'Archery-only areas', designation_field: null, designation: 'Archery only' },
    );
    expect(areas.map((a) => [a.name, a.designation, a.polygons.length])).toEqual([
      ['Archery-only areas', 'Archery only', 2],
    ]);
  });

  it('keeps the pieces inside the state', () => {
    const county: Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-83.05, 33.95],
          [-82.9, 33.95],
          [-82.9, 34.1],
          [-83.05, 34.1],
          [-83.05, 33.95],
        ],
      ],
    };
    const inside = square(-83.04, 33.96).coordinates as LonLat[][];
    const outside = square(-82, 33).coordinates as LonLat[][];
    expect(piecesInside([inside, outside], [county])).toEqual([inside]);
  });
});

import type { MultiPolygon, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { LandOutlineSourceInfo, PublishedOutlines } from '../../src/domain/land-outlines.js';
import { buildLandOutlines, dashParent, tidy } from '../../src/services/land-outline-build.js';

const box = (west: number, south: number, east: number, north: number): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});
const source = (key: LandOutlineSourceInfo['key']): LandOutlineSourceInfo => ({
  key,
  name: key,
  url: 'https://example.test/layer/0',
  version: 'v1',
  citation: null,
  fetched_at: '2026-12-05T00:00:00.000Z',
});

const FOREST_EAST = 'Chattahoochee National Forest East of I-75 (Outside of WMAS)';
const FOREST_WEST = 'Chattahoochee National Forest West of I-75 (Outside of WMAS)';
const lands = [
  'Cohutta WMA',
  'Townsend WMA— Buck Island Tract',
  'Clarks Hill WMA – East',
  'Ohoopee Dunes North WMA',
  'Lanahassee WMA',
  FOREST_EAST,
  FOREST_WEST,
  'Cedar Grove VPA',
].map((name, i) => ({ id: i + 1, name }));

const published: PublishedOutlines[] = [
  {
    source: source('ga-dnr'),
    polygons: [
      { name: 'COHUTTA WMA', geometry: box(-84.7, 34.8, -84.5, 34.95) },
      // Two shapes under one name become one outline.
      { name: 'TOWNSEND WMA', geometry: box(-81.9, 31.5, -81.8, 31.6) },
      { name: 'TOWNSEND WMA', geometry: box(-81.7, 31.5, -81.6, 31.6) },
      { name: 'OHOOPEE DUNES WMA', geometry: box(-82.4, 32.4, -82.3, 32.5) },
    ],
  },
  {
    source: source('pad-us'),
    polygons: [
      // DNR has Cohutta: PAD-US's copy is not used.
      { name: 'Cohutta Wildlife Management Area', geometry: box(-85, 34, -84.9, 34.1) },
      { name: 'Clarks Hill Wildlife Management Area', geometry: box(-82.3, 33.6, -82.1, 33.8) },
      { name: 'Lanahassee Creek Wildlife Management Area', geometry: box(-84.6, 32.2, -84.5, 32.3) },
      { name: 'Chattahoochee National Forest', geometry: box(-85.1, 34.45, -84.8, 34.55) },
    ],
  },
];

describe('buildLandOutlines', () => {
  const build = buildLandOutlines({ lands, huntPlaces: [], profile: georgiaProfile, published });
  const feature = (land: string) => build.seed.features.find((f) => f.properties.land === land);

  it('takes a land’s own outline from the first source that has it', () => {
    expect(feature('Cohutta WMA')?.properties).toEqual({
      land: 'Cohutta WMA',
      source: 'ga-dnr',
      source_name: 'COHUTTA WMA',
      basis: 'own',
      parent: null,
    });
    expect(feature('Cohutta WMA')?.geometry.coordinates[0]?.[0]?.[0]).toEqual([-84.7, 34.8]);
    // PAD-US spellings are shortened before matching, and outline aliases apply.
    expect(feature('Lanahassee WMA')?.properties).toMatchObject({ source: 'pad-us', basis: 'own' });
  });

  it('gives a sub-area its parent’s outline as a guess, by dash or by the profile', () => {
    expect(feature('Townsend WMA— Buck Island Tract')?.properties).toMatchObject({
      source: 'ga-dnr',
      basis: 'parent',
      parent: 'Townsend WMA',
    });
    expect(feature('Townsend WMA— Buck Island Tract')?.geometry.coordinates).toHaveLength(2);
    expect(feature('Clarks Hill WMA – East')?.properties).toMatchObject({ source: 'pad-us', basis: 'parent' });
    expect(feature('Ohoopee Dunes North WMA')?.properties).toMatchObject({
      basis: 'parent',
      parent: 'Ohoopee Dunes WMA',
    });
  });

  it('clips the national forest at I-75', () => {
    const lons = (land: string) =>
      (feature(land)?.geometry.coordinates ?? []).flatMap((p) => p.flatMap((ring) => ring.map(([lon]) => lon)));
    expect(feature(FOREST_EAST)?.properties).toMatchObject({ basis: 'split', parent: 'Chattahoochee National Forest' });
    // I-75 crosses latitude 34.5 near -84.95.
    expect(Math.min(...lons(FOREST_EAST))).toBeGreaterThan(-84.96);
    expect(Math.max(...lons(FOREST_EAST))).toBeCloseTo(-84.8);
    expect(Math.max(...lons(FOREST_WEST))).toBeLessThan(-84.93);
    expect(Math.min(...lons(FOREST_WEST))).toBeCloseTo(-85.1);
  });

  it('lists the lands left without an outline, and reports how each matched', () => {
    expect(build.missing).toEqual(['Cedar Grove VPA']);
    expect(build.matches.find((m) => m.land === 'Lanahassee WMA')?.methods).toEqual(['alias']);
    expect(build.seed.sources.map((s) => s.key)).toEqual(['ga-dnr', 'pad-us']);
  });
});

describe('tidy', () => {
  it('rounds to 5 decimals, drops repeated positions and collapsed polygons', () => {
    const tiny = box(-84, 33, -83.999999, 33.000001).coordinates;
    const shape = box(-84.123456789, 33.1, -84.0, 33.2).coordinates;
    const out = tidy([shape, tiny]) as MultiPolygon;
    expect(out.coordinates).toHaveLength(1);
    expect(out.coordinates[0]?.[0]?.[0]).toEqual([-84.12346, 33.1]);
    expect(tidy([])).toBeNull();
    expect(tidy([tiny])).toBeNull();
  });
});

describe('dashParent', () => {
  it('splits on an em or en dash, or a spaced hyphen', () => {
    expect(dashParent('Townsend WMA— Buck Island Tract')).toBe('Townsend WMA');
    expect(dashParent('Sprewell Bluff WMA — East')).toBe('Sprewell Bluff WMA');
    expect(dashParent('Sandhills WMA - West')).toBe('Sandhills WMA');
    expect(dashParent('Coosawattee-Carters Lake WMA')).toBeNull();
    expect(dashParent('Cohutta WMA')).toBeNull();
  });
});

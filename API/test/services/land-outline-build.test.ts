import type { MultiPolygon, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { CORPS_AREAS_FORMAT, type CorpsAreaFeature } from '../../src/domain/corps-areas.js';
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

describe('buildLandOutlines with DNR’s hunting map', () => {
  const FALL_LINE = 'Chattahoochee Fall Line WMA';
  const mapLands = [
    'Echeconnee Creek WMA',
    `${FALL_LINE}—Almo`,
    `${FALL_LINE}—Fort Perry Area`,
    `${FALL_LINE}—Hilliard`,
    `${FALL_LINE}—Almo, Ft. Perry, Hilliard`,
    'Ocmulgee WMA',
  ].map((name, i) => ({ id: i + 1, name }));
  const almo = box(-84.8, 32.4, -84.7, 32.5);
  const echeconnee = box(-83.7, 32.6, -83.6, 32.7);
  const build = buildLandOutlines({
    lands: mapLands,
    huntPlaces: [],
    profile: georgiaProfile,
    published: [
      {
        source: source('ga-dnr-wma'),
        polygons: [
          // A property with one tract: the same shape under both names.
          { name: 'ECHECONNEE CREEK WMA', geometry: echeconnee },
          { name: 'ECHECONNEE CREEK WMA - ECHECONNEE CREEK TRACT', geometry: echeconnee },
          { name: 'CHATTAHOOCHEE FALL LINE WMA - ALMO', geometry: almo },
          { name: 'CHATTAHOOCHEE FALL LINE WMA - FORT PERRY', geometry: box(-84.6, 32.4, -84.5, 32.5) },
          { name: 'CHATTAHOOCHEE FALL LINE WMA - HILLIARD', geometry: box(-84.4, 32.4, -84.3, 32.5) },
        ],
      },
      { source: source('ga-dnr'), polygons: [{ name: 'OCMULGEE WMA', geometry: box(-83.3, 32.2, -83.2, 32.3) }] },
    ],
    areas: [
      // Inside Almo.
      {
        property: FALL_LINE,
        name: 'Range',
        designation: 'No Hunting Zone',
        geometry: box(-84.78, 32.42, -84.76, 32.44),
      },
      // Mostly outside every land: under a tenth of it inside.
      { property: FALL_LINE, name: 'Edge', designation: 'Archery', geometry: box(-84.705, 32.42, -84.6, 32.44) },
      // Too small to draw.
      {
        property: FALL_LINE,
        name: null,
        designation: 'Restricted Area',
        geometry: box(-84.75, 32.45, -84.7498, 32.4502),
      },
      // Another property's area never lands here.
      { property: 'OCMULGEE WMA', name: 'Field', designation: 'Archery', geometry: box(-83.3, 32.2, -83.25, 32.25) },
    ],
  });
  const feature = (land: string) => build.seed.features.find((f) => f.properties.land === land);

  it('keeps one copy of a shape a land matched under two names', () => {
    expect(feature('Echeconnee Creek WMA')?.properties).toMatchObject({ source: 'ga-dnr-wma', basis: 'own' });
    expect(feature('Echeconnee Creek WMA')?.geometry.coordinates).toHaveLength(1);
  });

  it('outlines a land made of several of ours with their outlines together', () => {
    expect(feature(`${FALL_LINE}—Almo, Ft. Perry, Hilliard`)?.properties).toMatchObject({
      source: 'ga-dnr-wma',
      basis: 'own',
    });
    expect(feature(`${FALL_LINE}—Almo, Ft. Perry, Hilliard`)?.geometry.coordinates).toHaveLength(3);
  });

  it('puts designated areas on the hunting map’s lands that hold them, clipped and filtered', () => {
    expect(build.areas.sources.map((s) => s.key)).toEqual(['ga-dnr-wma']);
    expect(build.areas.features.map((f) => [f.properties.land, f.properties.name, f.properties.designation])).toEqual([
      [`${FALL_LINE}—Almo`, 'Range', 'No Hunting Zone'],
      [`${FALL_LINE}—Almo, Ft. Perry, Hilliard`, 'Range', 'No Hunting Zone'],
    ]);
  });
});

describe('Corps lakes', () => {
  // The project's land: a 0.2° square; the lake fills its middle, a park its south-west corner, a WMA its east.
  const corpsBuild = (withCuts: boolean) =>
    buildLandOutlines({
      lands: [
        { id: 1, name: 'West Point Lake (USACE)' },
        { id: 2, name: 'West Point WMA' },
      ],
      huntPlaces: [],
      profile: georgiaProfile,
      published: [
        {
          source: source('ga-dnr-wma'),
          polygons: [{ name: 'WEST POINT WMA', geometry: box(-85.05, 33.0, -85.0, 33.2) }],
        },
        {
          source: source('pad-us'),
          polygons: [{ name: 'West Point Recreation Area', geometry: box(-85.2, 33.0, -85.0, 33.2) }],
        },
      ],
      corps: withCuts
        ? {
            source: source('usace'),
            reservoirs: [{ name: 'West Point Lake', geometry: box(-85.15, 33.05, -85.1, 33.15) }],
            recreation: [{ name: 'WEST POINT LAKE', geometry: box(-85.2, 33.0, -85.18, 33.02) }],
          }
        : null,
    });

  it('outlines the project’s land minus the lake, its parks and the WMAs on it', () => {
    const build = corpsBuild(true);
    const corps = build.seed.features.find((f) => f.properties.land === 'West Point Lake (USACE)');
    expect(corps?.properties).toEqual({
      land: 'West Point Lake (USACE)',
      source: 'pad-us',
      source_name: 'West Point Recreation Area',
      basis: 'corps',
      parent: null,
    });
    const points = corps?.geometry.coordinates.flat(2) ?? [];
    // Nothing east of the WMA's edge, and the lake is a hole (or cut away).
    expect(Math.max(...points.map((p) => p[0]))).toBeLessThanOrEqual(-85.05);
    expect(corps?.geometry.coordinates.some((poly) => poly.length > 1)).toBe(true);
    // The park's corner is gone.
    expect(points).not.toContainEqual([-85.2, 33.0]);
    expect(build.seed.sources.map((s) => s.key)).toEqual(['ga-dnr-wma', 'pad-us', 'usace']);
    // The WMA keeps its own.
    expect(build.seed.features.find((f) => f.properties.land === 'West Point WMA')?.properties.basis).toBe('own');
  });

  it('still cuts the WMAs out without USACE’s layers, and credits only what it used', () => {
    const build = corpsBuild(false);
    const corps = build.seed.features.find((f) => f.properties.land === 'West Point Lake (USACE)');
    expect(corps?.properties.basis).toBe('corps');
    expect(Math.max(...(corps?.geometry.coordinates.flat(2) ?? []).map((p) => p[0]))).toBeLessThanOrEqual(-85.05);
    expect(build.seed.sources.map((s) => s.key)).toEqual(['ga-dnr-wma', 'pad-us']);
  });

  const maps = { ...source('usace'), name: 'Corps hunting maps' };
  const area = (
    name: string,
    designation: string,
    geometry: Polygon,
    flags: { outline?: boolean; approximate?: boolean } = {},
  ): CorpsAreaFeature => ({
    type: 'Feature',
    properties: {
      land: 'West Point Lake (USACE)',
      name,
      designation,
      source_url: 'https://example.test/hunting',
      map_sha256: 'a'.repeat(64),
      outline: flags.outline ?? true,
      approximate: flags.approximate ?? false,
    },
    geometry: { type: 'MultiPolygon', coordinates: [geometry.coordinates as [number, number][][]] },
  });
  const mappedBuild = (features: CorpsAreaFeature[]) =>
    buildLandOutlines({
      lands: [
        { id: 1, name: 'West Point Lake (USACE)' },
        { id: 2, name: 'West Point WMA' },
      ],
      huntPlaces: [],
      profile: georgiaProfile,
      published: [
        {
          source: source('ga-dnr-wma'),
          polygons: [{ name: 'WEST POINT WMA', geometry: box(-85.05, 33.0, -85.0, 33.2) }],
        },
        {
          source: source('pad-us'),
          polygons: [{ name: 'West Point Recreation Area', geometry: box(-85.2, 33.0, -85.0, 33.2) }],
        },
      ],
      corpsAreas: { type: 'FeatureCollection', format: CORPS_AREAS_FORMAT, source: maps, features },
    });

  it('takes a project’s hunting areas read off its maps as its outline and named areas', () => {
    const build = mappedBuild([
      area('North Point', 'Hunting area', box(-85.19, 33.15, -85.17, 33.17)),
      area('South Point', 'Archery only: deer, Dec 1–31', box(-85.19, 33.03, -85.17, 33.05)),
    ]);
    const corps = build.seed.features.find((f) => f.properties.land === 'West Point Lake (USACE)');
    expect(corps?.properties).toEqual({
      land: 'West Point Lake (USACE)',
      source: 'usace',
      source_name: 'North Point; South Point',
      basis: 'corps-areas',
      parent: null,
    });
    expect(corps?.geometry.coordinates).toHaveLength(2);
    // Each area is named on the land, beside DNR's areas of the WMA (none here).
    expect(build.areas.features.map((f) => [f.properties.land, f.properties.name, f.properties.designation])).toEqual([
      ['West Point Lake (USACE)', 'North Point', 'Hunting area'],
      ['West Point Lake (USACE)', 'South Point', 'Archery only: deer, Dec 1–31'],
    ]);
    expect(build.seed.sources.map((s) => s.name)).toContain('Corps hunting maps');
    expect(build.areas.sources.map((s) => s.key)).toEqual(['ga-dnr-wma', 'usace']);
    expect(build.seed.features.find((f) => f.properties.land === 'West Point WMA')?.properties.basis).toBe('own');
  });

  it('says so when an area of the outline was fitted by hand, and names marked areas there too', () => {
    const build = mappedBuild([
      area('North Point', 'Hunting area', box(-85.19, 33.15, -85.17, 33.17), { approximate: true }),
      area('Ramp', 'No hunting', box(-85.185, 33.155, -85.18, 33.16), { outline: false }),
    ]);
    const corps = build.seed.features.find((f) => f.properties.land === 'West Point Lake (USACE)');
    expect(corps?.properties).toMatchObject({ basis: 'corps-approx', source_name: 'North Point' });
    expect(corps?.geometry.coordinates).toHaveLength(1);
    expect(build.areas.features.map((f) => f.properties.name)).toEqual(['North Point', 'Ramp']);
  });

  it('keeps the worked-out land where the map marks only exceptions, adding the areas it opens', () => {
    const build = mappedBuild([
      // No hunting: on the land (named); half in the WMA (clipped); wholly in the WMA (dropped).
      area('Pier', 'No hunting', box(-85.19, 33.15, -85.17, 33.17), { outline: false }),
      area('Ramp', 'No hunting', box(-85.07, 33.04, -85.03, 33.06), { outline: false }),
      area('Marina', 'No hunting', box(-85.04, 33.15, -85.01, 33.17), { outline: false }),
      // Archery only, half in the WMA: open, so it is land, whole.
      area('Park', 'Archery only', box(-85.07, 33.1, -85.03, 33.12), { outline: false }),
    ]);
    const corps = build.seed.features.find((f) => f.properties.land === 'West Point Lake (USACE)');
    expect(corps?.properties).toMatchObject({ basis: 'corps', source: 'pad-us' });
    const east = (name: string): number =>
      Math.max(
        ...(build.areas.features.find((f) => f.properties.name === name)?.geometry.coordinates.flat(2) ?? []).map(
          (p) => p[0],
        ),
      );
    expect(build.areas.features.map((f) => f.properties.name)).toEqual(['Pier', 'Ramp', 'Park']);
    expect(east('Ramp')).toBeLessThanOrEqual(-85.05);
    expect(east('Park')).toBeCloseTo(-85.03, 4);
    expect(Math.max(...(corps?.geometry.coordinates.flat(2) ?? []).map((p) => p[0]))).toBeCloseTo(-85.03, 4);
    expect(build.areas.sources.map((s) => s.key)).toContain('usace');
  });
});

describe('federal lands', () => {
  const STEWART = 'Fort Stewart & Hunter Army Airfield';
  const fedLands = [
    'Piedmont NWR',
    'Okefenokee - Cowhouse Unit',
    STEWART,
    'Cumberland Island NS',
    'Oconee National Forest',
    'Oconee WMA',
    'Chattahoochee National Forest',
    FOREST_EAST,
    FOREST_WEST,
    'Cohutta WMA',
    'Johns Mountain WMA',
  ].map((name, i) => ({ id: i + 1, name }));
  // A line drawn as a ring (all on one line): turf refuses it, so it is left out.
  const flat: Polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [-83.5, 33.3],
        [-83.45, 33.3],
        [-83.4, 33.3],
        [-83.5, 33.3],
      ],
    ],
  };
  const build = buildLandOutlines({
    lands: fedLands,
    huntPlaces: [],
    profile: georgiaProfile,
    published: [
      {
        source: source('ga-dnr-wma'),
        polygons: [
          { name: 'OCONEE WMA', geometry: box(-83.4, 33.2, -83.3, 33.3) },
          { name: 'OCONEE WMA', geometry: flat },
          // East of I-75, and west of it: both on forest land.
          { name: 'COHUTTA WMA', geometry: box(-84.7, 34.8, -84.6, 34.9) },
          { name: 'JOHNS MOUNTAIN WMA', geometry: box(-85.1, 34.6, -85.05, 34.65) },
        ],
      },
      {
        source: source('fws'),
        polygons: [
          { name: 'PIEDMONT NATIONAL WILDLIFE REFUGE', geometry: box(-83.7, 33.0, -83.6, 33.1) },
          { name: 'OKEFENOKEE NATIONAL WILDLIFE REFUGE', geometry: box(-82.4, 30.6, -82.1, 30.9) },
        ],
      },
      {
        source: source('dod'),
        polygons: [
          { name: 'Fort Stewart', geometry: box(-81.8, 31.8, -81.5, 32.1) },
          { name: 'Hunter Army Airfield', geometry: box(-81.16, 32.0, -81.13, 32.03) },
        ],
      },
      {
        source: source('pad-us'),
        polygons: [
          // FWS has the refuge: PAD-US's larger boundary is not used.
          { name: 'Piedmont National Wildlife Refuge', geometry: box(-83.8, 33.0, -83.6, 33.2) },
          { name: 'Cumberland Island National Seashore', geometry: box(-81.5, 30.7, -81.4, 30.9) },
          { name: 'Oconee National Forest', geometry: box(-83.5, 33.1, -83.2, 33.4) },
          { name: 'Chattahoochee National Forest', geometry: box(-85.2, 34.5, -84.5, 35.0) },
        ],
      },
    ],
  });
  const feature = (land: string) => build.seed.features.find((f) => f.properties.land === land);
  const holeCount = (land: string) => (feature(land)?.geometry.coordinates ?? []).reduce((n, p) => n + p.length - 1, 0);
  const lons = (land: string) =>
    (feature(land)?.geometry.coordinates ?? []).flatMap((p) => p.flatMap((ring) => ring.map(([lon]) => lon)));

  it('outlines refuges from the Fish and Wildlife Service, before PAD-US', () => {
    expect(feature('Piedmont NWR')?.properties).toMatchObject({ source: 'fws', basis: 'own' });
    expect(Math.min(...lons('Piedmont NWR'))).toBeCloseTo(-83.7);
    // A hunt unit the refuge's map doesn't draw: the refuge, as a guess.
    expect(feature('Okefenokee - Cowhouse Unit')?.properties).toMatchObject({
      source: 'fws',
      basis: 'parent',
      parent: 'Okefenokee NWR',
    });
  });

  it('outlines an army post and its airfield together, and the national seashore from PAD-US', () => {
    expect(feature(STEWART)?.properties).toMatchObject({
      source: 'dod',
      basis: 'own',
      source_name: 'Fort Stewart; Hunter Army Airfield',
    });
    expect(feature(STEWART)?.geometry.coordinates).toHaveLength(2);
    expect(feature('Cumberland Island NS')?.properties).toMatchObject({ source: 'pad-us', basis: 'own' });
  });

  it('takes the WMAs out of a national forest outside them, and out of its halves', () => {
    expect(feature('Oconee National Forest')?.properties).toMatchObject({
      source: 'pad-us',
      basis: 'outside',
      parent: null,
    });
    // Oconee WMA lies inside the forest: a hole (its flat ring is left out).
    expect(holeCount('Oconee National Forest')).toBe(1);
    expect(Math.max(...lons('Oconee National Forest'))).toBeCloseTo(-83.2);
    expect(feature('Oconee WMA')?.properties.basis).toBe('own');
    // Cohutta lies east of I-75 and Johns Mountain west of it: a hole each in the forest and in its half.
    expect(feature('Chattahoochee National Forest')?.properties.basis).toBe('outside');
    expect(holeCount('Chattahoochee National Forest')).toBe(2);
    expect(holeCount(FOREST_EAST)).toBe(1);
    expect(holeCount(FOREST_WEST)).toBe(1);
    expect(feature(FOREST_EAST)?.properties).toMatchObject({ basis: 'split', parent: 'Chattahoochee National Forest' });
    expect(Math.min(...lons(FOREST_WEST))).toBeCloseTo(-85.2);
    expect(build.missing).toEqual([]);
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

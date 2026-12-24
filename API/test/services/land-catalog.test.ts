import type { Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { LocationInfo } from '../../src/domain/location.js';
import { PUBLIC_LANDS_FORMAT, type PublicLandsSeed } from '../../src/domain/public-lands-seed.js';
import { areaKey } from '../../src/parser/text.js';
import { buildPublicLandsSeed, countiesCovered, type BookletListing } from '../../src/services/land-catalog.js';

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
const owner = (name: string, counties: string[] = ['Ada']): LocationInfo => ({
  name,
  key: areaKey(name),
  zones: ['A'],
  counties,
  position: { lat: 33.5, lon: -83.5 },
});
const listing = (
  locationName: string,
  seasonStartYear = 2026,
  locationType: BookletListing['locationType'] = 'WMA',
) => ({
  seasonStartYear,
  locationType,
  locationName,
});
const counties = [
  { name: 'Ada', geometry: box(-84, 33, -83, 34) },
  { name: 'Bly', geometry: box(-83, 33, -82, 34) },
];
const deerZones = [
  { name: 'A', counties: ['Ada'] },
  { name: 'B', counties: ['Bly'] },
  { name: 'C', counties: ['Charlton', 'Ware'] },
];
const FALL_LINE = 'Chattahoochee Fall Line WMA';

describe('buildPublicLandsSeed', () => {
  const previous: PublicLandsSeed = {
    format: PUBLIC_LANDS_FORMAT,
    lands: [
      { name: 'Kept WMA', type: 'WMA', origin: 'dnr', counties: ['Bly'], zones: ['B'], point: null },
      // The owner's file dropped it: the owner's file wins.
      { name: 'Gone WMA', type: 'WMA', origin: 'owner', counties: [], zones: [], point: null },
    ],
  };
  const catalog = buildPublicLandsSeed({
    profile: georgiaProfile,
    owner: [
      owner('Cohutta WMA'),
      owner('Cohutta WMA', ['Bly']),
      owner(`${FALL_LINE}—Almo`, ['Ada']),
      owner(`${FALL_LINE}—Fort Perry Area`, ['Bly']),
      owner(`${FALL_LINE}—Hilliard`, ['Ada']),
    ],
    previous,
    listings: [
      listing('Cohutta WMA'),
      listing('Big Lazer Creek WMA (Quota)', 2024),
      listing('Big Lazer Creek WMA', 2026),
      listing('Unmapped WMA'),
      listing(`${FALL_LINE}—Almo, Ft. Perry, Hilliard`),
      listing('Statewide', 2026, 'Statewide'),
    ],
    maps: [
      {
        origin: 'dnr',
        polygons: [
          { name: 'BIG LAZER CREEK WMA', geometry: box(-83.5, 33.2, -83.2, 33.4) },
          // Its second row, under the property's name too.
          { name: 'BIG LAZER CREEK WMA', geometry: box(-83.1, 33.2, -82.8, 33.4) },
          // A tract name alone is a sub-area: never the property itself.
          { name: 'UNMAPPED WMA - NORTH', geometry: box(-83.1, 33.5, -82.8, 33.6) },
        ],
      },
    ],
    counties,
    deerZones,
  });
  const land = (name: string) => catalog.seed.lands.find((l) => l.name === name);

  it('keeps the owner’s lands once each, and lands an earlier run added', () => {
    expect(catalog.seed.lands.filter((l) => l.name === 'Cohutta WMA')).toEqual([
      {
        name: 'Cohutta WMA',
        type: 'WMA',
        origin: 'owner',
        counties: ['Ada'],
        zones: ['A'],
        point: { lat: 33.5, lon: -83.5 },
      },
    ]);
    expect(land('Kept WMA')?.origin).toBe('dnr');
    expect(land('Gone WMA')).toBeUndefined();
  });

  it('adds a booklet place the map outlines, under its newest spelling, with the counties it covers', () => {
    expect(land('Big Lazer Creek WMA')).toEqual({
      name: 'Big Lazer Creek WMA',
      type: 'WMA',
      origin: 'dnr',
      counties: ['Ada', 'Bly'],
      zones: ['A', 'B'],
      point: null,
    });
    expect(catalog.added.find((a) => a.land.name === 'Big Lazer Creek WMA')?.sourceNames).toEqual([
      'BIG LAZER CREEK WMA',
    ]);
  });

  it('adds a land the profile lists as several of ours, from their counties', () => {
    expect(land(`${FALL_LINE}—Almo, Ft. Perry, Hilliard`)).toMatchObject({
      origin: 'dnr',
      counties: ['Ada', 'Bly'],
      zones: ['A'],
    });
  });

  it('reports places still without a land, and leaves out other location types', () => {
    expect(catalog.unplaced).toEqual([{ locationType: 'WMA', name: 'Unmapped WMA' }]);
    expect(catalog.seed.lands.map((l) => l.name)).toEqual([...catalog.seed.lands.map((l) => l.name)].sort());
  });
});

describe('Corps lakes', () => {
  const build = (corpsUnits?: { name: string; geometry: Polygon }[]) =>
    buildPublicLandsSeed({
      profile: georgiaProfile,
      owner: [owner('Cohutta WMA')],
      previous: null,
      listings: [],
      maps: [],
      counties,
      deerZones,
      ...(corpsUnits ? { corpsUnits } : {}),
    });

  it('adds each project the profile lists, with the counties its PAD-US units cover', () => {
    const catalog = build([{ name: 'West Point Recreation Area', geometry: box(-83.9, 33.2, -82.5, 33.4) }]);
    expect(catalog.seed.lands.find((l) => l.name === 'West Point Lake (USACE)')).toEqual({
      name: 'West Point Lake (USACE)',
      type: 'Federal Land',
      origin: 'corps',
      counties: ['Ada', 'Bly'],
      zones: ['A', 'B'],
      point: null,
    });
    // The other projects' units weren't given: reported, not added.
    expect(catalog.unplaced).toContainEqual({ locationType: 'Federal Land', name: 'Carters Lake (USACE)' });
  });

  it('adds none when the units weren’t fetched', () => {
    const catalog = build();
    expect(catalog.seed.lands.map((l) => l.name)).toEqual(['Cohutta WMA']);
    expect(catalog.unplaced).toEqual([]);
  });
});

describe('federal places', () => {
  const fed = (name: string, year = 2026) => listing(name, year, 'Federal Land');
  const catalog = buildPublicLandsSeed({
    profile: georgiaProfile,
    owner: [owner('Cohutta WMA')],
    previous: null,
    listings: [
      fed('Piedmont NWR'),
      fed('Fort Gordon', 2023),
      fed('Fort Eisenhower', 2025),
      fed('Fort Stewart & Hunter Army Airfield'),
      fed('Okefenokee - Cowhouse Unit'),
      fed('Oconee National Forest (Outside of WMAS) (Archery & Primitive)', 2023),
      fed('Oconee National Forest (Outside of WMAS)'),
    ],
    maps: [
      { origin: 'dnr', polygons: [{ name: 'COHUTTA WMA', geometry: box(-83.9, 33.5, -83.8, 33.6) }] },
      {
        origin: 'fws',
        polygons: [
          { name: 'PIEDMONT NATIONAL WILDLIFE REFUGE', geometry: box(-83.5, 33.2, -83.2, 33.4) },
          { name: 'OKEFENOKEE NATIONAL WILDLIFE REFUGE', geometry: box(-82.9, 33.2, -82.5, 33.4) },
        ],
      },
      {
        origin: 'dod',
        polygons: [
          { name: 'Fort Eisenhower', geometry: box(-82.9, 33.6, -82.5, 33.8) },
          { name: 'Fort Stewart', geometry: box(-83.9, 33.1, -83.5, 33.2) },
          { name: 'Hunter Army Airfield', geometry: box(-82.9, 33.1, -82.8, 33.2) },
        ],
      },
      {
        origin: 'pad-us',
        polygons: [
          // FWS named it first.
          { name: 'Piedmont National Wildlife Refuge', geometry: box(-82.9, 33.0, -82.5, 33.1) },
          { name: 'Oconee National Forest', geometry: box(-83.9, 33.7, -83.1, 33.9) },
        ],
      },
    ],
    counties,
    deerZones,
  });
  const land = (name: string) => catalog.seed.lands.find((l) => l.name === name);

  it('adds refuges, posts and forests from the federal maps, the first map that names one winning', () => {
    expect(land('Piedmont NWR')).toMatchObject({ type: 'Federal Land', origin: 'fws', counties: ['Ada'] });
    expect(land('Fort Stewart & Hunter Army Airfield')).toMatchObject({ origin: 'dod', counties: ['Ada', 'Bly'] });
    expect(land('Oconee National Forest')).toMatchObject({ origin: 'pad-us', counties: ['Ada'] });
  });

  it('adds a renamed place once, under the name its alias gives', () => {
    expect(land('Fort Eisenhower')).toMatchObject({ origin: 'dod', counties: ['Bly'] });
    expect(land('Fort Gordon')).toBeUndefined();
  });

  it('adds a refuge’s hunt unit with the unit’s own counties, not all the refuge’s', () => {
    expect(land('Okefenokee - Cowhouse Unit')).toMatchObject({ origin: 'fws', counties: ['Ware'], zones: ['C'] });
    expect(catalog.added.find((a) => a.land.name === 'Okefenokee - Cowhouse Unit')?.sourceNames).toEqual([
      'OKEFENOKEE NATIONAL WILDLIFE REFUGE',
    ]);
    expect(catalog.unplaced).toEqual([]);
  });

  it('gives a unit an earlier run added its own counties too', () => {
    const again = buildPublicLandsSeed({
      profile: georgiaProfile,
      owner: [owner('Cohutta WMA')],
      previous: {
        format: PUBLIC_LANDS_FORMAT,
        lands: [
          {
            name: 'Okefenokee - Pocket Unit',
            type: 'Federal Land',
            origin: 'fws',
            counties: ['Charlton', 'Clinch', 'Ware'],
            zones: ['B', 'C'],
            point: null,
          },
        ],
      },
      listings: [],
      maps: [],
      counties,
      deerZones,
    });
    expect(again.seed.lands.find((l) => l.name === 'Okefenokee - Pocket Unit')).toMatchObject({
      counties: ['Charlton', 'Ware'],
      zones: ['C'],
    });
  });
});

describe('countiesCovered', () => {
  it('counts a county the outline covers, not a sliver along its border', () => {
    expect(countiesCovered([box(-83.5, 33.2, -83.2, 33.4)], counties)).toEqual(['Ada']);
    expect(countiesCovered([box(-83.5, 33.2, -82.9999, 33.4)], counties)).toEqual(['Ada']);
    expect(countiesCovered([box(-83.5, 33.2, -82.8, 33.4)], counties)).toEqual(['Ada', 'Bly']);
    expect(countiesCovered([], counties)).toEqual([]);
  });
});

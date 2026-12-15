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

describe('countiesCovered', () => {
  it('counts a county the outline covers, not a sliver along its border', () => {
    expect(countiesCovered([box(-83.5, 33.2, -83.2, 33.4)], counties)).toEqual(['Ada']);
    expect(countiesCovered([box(-83.5, 33.2, -82.9999, 33.4)], counties)).toEqual(['Ada']);
    expect(countiesCovered([box(-83.5, 33.2, -82.8, 33.4)], counties)).toEqual(['Ada', 'Bly']);
    expect(countiesCovered([], counties)).toEqual([]);
  });
});

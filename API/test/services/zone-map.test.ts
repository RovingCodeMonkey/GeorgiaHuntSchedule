import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { CountyOutlines } from '../../src/domain/county-graph.js';
import type { CountyZone } from '../../src/domain/county-zone.js';
import { countyZoneMaps, zoneMapResponse } from '../../src/services/zone-map.js';

const square = (name: string, x: number): CountyOutlines['features'][number] => ({
  type: 'Feature',
  properties: { name },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [x, 0],
        [x + 1, 0],
        [x + 1, 1],
        [x, 1],
        [x, 0],
      ],
    ],
  },
});
const outlines: CountyOutlines = {
  type: 'FeatureCollection',
  features: [square('Bibb', 0), square('Ware', 1), square('DeKalb', 2), square('Lanier', 3)],
};
const specs = georgiaProfile.statewide.countyZones;
const bear = (name: string, counties: string[]): CountyZone => ({
  name,
  animal: 'Bear',
  counties,
  includesNorth: false,
});

describe('county zone maps', () => {
  it('turns the booklet’s bear zone lists into named, coloured zones', () => {
    const [map] = countyZoneMaps(
      [
        bear('Northern Zone (Bear)', ['Dekalb']),
        bear('Central Zone (Bear)', ['Bibb']),
        bear('Southern Zone (Bear)', ['Ware', 'Lanier']),
      ],
      specs,
      outlines,
    );
    expect(map?.kind).toEqual({ id: 'bear-zones', label: 'Bear zones' });
    expect(map?.problems).toEqual([]);
    expect(map?.zones.map((z) => [z.name, z.locationName, z.counties])).toEqual([
      ['Northern', 'Northern Zone (Bear)', ['DeKalb']],
      ['Central', 'Central Zone (Bear)', ['Bibb']],
      ['Southern', 'Southern Zone (Bear)', ['Lanier', 'Ware']],
    ]);
  });

  it('reports missing zones, unknown counties, overlaps and zones without a colour', () => {
    const [map] = countyZoneMaps(
      [
        bear('Northern Zone (Bear)', ['Bibb', 'Atlantis']),
        bear('Central Zone (Bear)', ['Bibb']),
        bear('Eastern Zone (Bear)', ['Ware']),
      ],
      specs,
      outlines,
    );
    expect(map?.problems).toEqual([
      'Eastern Zone (Bear) has no name or colour in the profile',
      'Northern Zone (Bear): not counties: Atlantis',
      'Southern Zone (Bear) not found in the booklet',
      'Bibb is in both Northern and Central',
    ]);
  });
});

describe('zone map response', () => {
  it('orders zone layers before county lists and skips empty ones', () => {
    const body = zoneMapResponse(
      2026,
      outlines,
      [
        { kind: { id: 'deer-zones', label: 'Deer zones' }, seed: undefined },
        {
          kind: { id: 'bear-zones', label: 'Bear zones' },
          seed: {
            format: 1,
            seasonStartYear: 2026,
            source: { file: 'x.pdf', page: 1 },
            zones: [{ name: 'Central', color: '#f08c00', locationName: 'Central Zone (Bear)', counties: ['bibb'] }],
          },
        },
      ],
      [
        { locationName: 'Dog-Deer Permit Counties', counties: ['Ware', 'Nowhere'] },
        { locationName: 'Empty', counties: ['Nowhere'] },
      ],
      '#e8590c',
    );
    expect(body.layers).toEqual([
      {
        id: 'bear-zones',
        label: 'Bear zones',
        kind: 'zones',
        areas: [{ name: 'Central', color: '#f08c00', locationName: 'Central Zone (Bear)', counties: ['Bibb'] }],
      },
      {
        id: 'county-list:Dog-Deer Permit Counties',
        label: 'Dog-Deer Permit Counties',
        kind: 'counties',
        areas: [
          {
            name: 'Dog-Deer Permit Counties',
            color: '#e8590c',
            locationName: 'Dog-Deer Permit Counties',
            counties: ['Ware'],
          },
        ],
      },
    ]);
    expect(body.counties.features.map((f) => f.properties)).toEqual([
      { name: 'Bibb' },
      { name: 'Ware' },
      { name: 'DeKalb' },
      { name: 'Lanier' },
    ]);
  });
});

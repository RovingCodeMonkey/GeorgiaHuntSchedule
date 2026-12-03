import { describe, expect, it } from 'vitest';
import {
  areaCount,
  areaOf,
  huntCountsByName,
  layerFor,
  NO_ZONE_COLOR,
  selectedCounties,
  withoutLocationNames,
  ZONE_FILL_LAYER,
  ZONE_HIGHLIGHT_LAYER,
  zoneLayers,
  type MapLayerInfo,
} from '../../src/map/zones';

const DEER: MapLayerInfo = {
  id: 'deer-zones',
  label: 'Deer zones',
  kind: 'zones',
  areas: [
    { name: 'Cyan', color: '#5a99d1', locationName: 'Zone Cyan', counties: ['Fannin', 'Union'] },
    { name: 'Green', color: '#627a30', locationName: 'Zone Green', counties: ['Bibb'] },
  ],
};
const ARCHERY: MapLayerInfo = {
  id: 'county-list:Extended Archery Counties',
  label: 'Extended Archery Counties',
  kind: 'counties',
  areas: [
    {
      name: 'Extended Archery Counties',
      color: '#e8590c',
      locationName: 'Extended Archery Counties',
      counties: ['Bibb', 'Fulton'],
    },
  ],
};

/** A layer's property (LayerProps is a union, so read it as a plain record). */
const prop = (layers: readonly object[], id: string, key: string): unknown =>
  (layers.find((l) => (l as { id?: string }).id === id) as Record<string, unknown> | undefined)?.[key];

describe('zone map helpers', () => {
  it('counts each area’s hunts by its location name (0 when none match)', () => {
    const counts = huntCountsByName([
      { location_name: 'zone cyan', hunt_count: 4 },
      { location_name: 'Statewide', hunt_count: 9 },
    ]);
    expect(DEER.areas.map((a) => areaCount(counts, a))).toEqual([4, 0]);
  });

  it('counts areas without the Location and County filters', () => {
    expect(
      withoutLocationNames({ season: ['2026'], location_name: ['Zone Cyan'], county: ['Bibb'], animal: ['Deer'] }),
    ).toEqual({ season: ['2026'], animal: ['Deer'] });
    expect(withoutLocationNames(null)).toBeNull();
  });

  it('finds a county’s area and the layer the Location filter points at', () => {
    expect(areaOf(DEER, 'Union')?.name).toBe('Cyan');
    expect(areaOf(DEER, 'Fulton')).toBeNull();
    expect(layerFor([DEER, ARCHERY], ['extended archery counties'])?.id).toBe(ARCHERY.id);
    expect(layerFor([DEER, ARCHERY], ['Statewide'])).toBeUndefined();
  });

  it('outlines the counties picked by the Location filter, narrowed by the County filter', () => {
    expect(selectedCounties(DEER, ['Zone Cyan', 'Statewide'], undefined)).toEqual(['Fannin', 'Union']);
    expect(selectedCounties(ARCHERY, ['Extended Archery Counties'], ['fulton'])).toEqual(['Fulton']);
    expect(selectedCounties(DEER, undefined, ['Bibb'])).toEqual([]);
  });

  it('colours counties by area, fades areas without hunts, and outlines the highlighted counties', () => {
    const layers = zoneLayers(DEER, new Map([['zone cyan', 3]]), ['Bibb', 'Bibb']);
    expect(prop(layers, ZONE_FILL_LAYER, 'paint')).toEqual({
      'fill-color': ['match', ['get', 'name'], ['Fannin', 'Union'], '#5a99d1', ['Bibb'], '#627a30', NO_ZONE_COLOR],
      'fill-opacity': ['match', ['get', 'name'], ['Fannin', 'Union'], 0.6, ['Bibb'], 0.15, 0.06],
    });
    expect(prop(layers, ZONE_HIGHLIGHT_LAYER, 'filter')).toEqual(['in', ['get', 'name'], ['literal', ['Bibb']]]);
  });

  it('uses plain paint without areas (a match with no cases is invalid)', () => {
    expect(prop(zoneLayers(undefined, new Map(), []), ZONE_FILL_LAYER, 'paint')).toEqual({
      'fill-color': NO_ZONE_COLOR,
      'fill-opacity': 0.06,
    });
  });
});

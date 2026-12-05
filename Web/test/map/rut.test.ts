import { describe, expect, it } from 'vitest';
import {
  hatchImage,
  RUT_HATCH_IMAGE,
  RUT_ZONE_COLORS,
  rutMapLayers,
  rutZoneLegend,
  weeksLabel,
  type RutCountyInfo,
} from '../../src/map/rut';
import { NO_ZONE_COLOR, ZONE_FILL_LAYER } from '../../src/map/zones';

const COUNTIES: RutCountyInfo[] = [
  { county: 'Clay', peak_start: '10-20', low_sample: true },
  { county: 'Jasper', peak_start: '10-27', low_sample: false },
  { county: 'Jones', peak_start: '11-03', low_sample: false },
  { county: 'Bartow', peak_start: '11-03', low_sample: false },
  { county: 'Seminole', peak_start: '12-22', low_sample: false },
];

/** LayerProps is a union, so read a layer as a plain record. */
const plain = (layer: unknown): { id?: string; filter?: unknown; paint: Record<string, unknown> } =>
  layer as { id?: string; filter?: unknown; paint: Record<string, unknown> };

describe('rut map layer', () => {
  it('fills counties by rut zone and hatches the low-sample ones', () => {
    const [fill, hatch] = rutMapLayers(COUNTIES, ['Jones']).map(plain);
    expect(fill?.id).toBe(ZONE_FILL_LAYER); // same id: the map's hover and click keep working
    expect(fill?.paint['fill-color']).toEqual([
      'match',
      ['get', 'name'],
      ['Clay'],
      RUT_ZONE_COLORS.R1,
      ['Jasper'],
      RUT_ZONE_COLORS.R2,
      ['Jones', 'Bartow'],
      RUT_ZONE_COLORS.R3,
      ['Seminole'],
      RUT_ZONE_COLORS.R6,
      NO_ZONE_COLOR,
    ]);
    expect(hatch?.filter).toEqual(['in', ['get', 'name'], ['literal', ['Clay']]]);
    expect(hatch?.paint['fill-pattern']).toBe(RUT_HATCH_IMAGE);
  });

  it('keeps a valid style without counties', () => {
    const [fill] = rutMapLayers([], []).map(plain);
    expect(fill?.paint['fill-color']).toBe(NO_ZONE_COLOR);
  });

  it('lists only zones with counties, with their weeks', () => {
    const legend = rutZoneLegend(COUNTIES);
    expect(legend.map((r) => [r.zone.key, weeksLabel(r.first, r.last, 2026), r.counties])).toEqual([
      ['R1', 'Oct 20–26', 1],
      ['R2', 'Oct 27 – Nov 2', 1],
      ['R3', 'Nov 3–9', 2],
      ['R6', 'Dec 22–28', 1],
    ]);
  });

  it('draws an 8×8 hatch with transparent gaps', () => {
    const { width, height, data } = hatchImage();
    expect([width, height, data.length]).toEqual([8, 8, 256]);
    expect(data[3]).toBe(200); // (0,0) is on a line
    expect(data[(0 * 8 + 3) * 4 + 3]).toBe(0); // (3,0) is a gap
  });
});

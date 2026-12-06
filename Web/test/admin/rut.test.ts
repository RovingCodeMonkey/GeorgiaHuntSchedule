import { describe, expect, it } from 'vitest';
import { isCwdList } from '../../src/admin/cwd';
import {
  filterCounties,
  isRutMap,
  needsMapFields,
  peakWeekLabel,
  rutChanges,
  rutWeeks,
  withLowSample,
  withPeak,
  type RutMap,
} from '../../src/admin/rut';

const MAP: RutMap = {
  format: 'ga-hunts/rut/v1',
  source: { key: 'ga-dnr-dvc-2015', name: 'DNR rut map', url: 'https://georgiawildlife.com/rut-map' },
  counties: [
    { county: 'Appling', peak_start: '11-03', low_sample: false },
    { county: 'Ben Hill', peak_start: '01-05', low_sample: false },
    { county: 'Clay', peak_start: '10-20', low_sample: true },
    { county: 'Coffee', peak_start: '11-03', low_sample: false },
  ],
};

describe('rut map form helpers', () => {
  it('tells the rut map from the CWD list', () => {
    expect(isRutMap(MAP)).toBe(true);
    expect(isCwdList(MAP)).toBe(false);
  });

  it('labels weeks and lists them in season order (January after December)', () => {
    expect(peakWeekLabel('11-03')).toBe('Nov 3');
    expect(peakWeekLabel('01-05')).toBe('Jan 5');
    expect(rutWeeks(MAP)).toEqual(['10-20', '11-03', '01-05']);
  });

  it('changes one county and says what changed', () => {
    const edited = withLowSample(withPeak(MAP, 'Appling', '10-20'), 'Clay', false);
    expect(edited.counties[0]).toEqual({ county: 'Appling', peak_start: '10-20', low_sample: false });
    expect(rutChanges(MAP, edited)).toBe('Appling: Nov 3 → Oct 20 · Clay: no longer less certain');
    expect(rutChanges(MAP, MAP)).toBe('No counties changed');
  });

  it('finds counties by the start of any word', () => {
    expect(filterCounties(MAP, 'hi').map((c) => c.county)).toEqual(['Ben Hill']);
    expect(filterCounties(MAP, ' C ').map((c) => c.county)).toEqual(['Clay', 'Coffee']);
    expect(filterCounties(MAP, '')).toHaveLength(4);
  });

  it('asks for the map’s name, key and link only beside a CSV', () => {
    expect(needsMapFields('rut-2027.CSV')).toBe(true);
    expect(needsMapFields('rut-ga.json')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { areaParam, parseLandId, webNameOf } from '../../src/domain/addresses.js';

describe('page addresses', () => {
  it('writes names as address parts', () => {
    expect(webNameOf('Allatoona WMA (Ga. Power)')).toBe('allatoona-wma-ga-power');
    expect(webNameOf('  Peñasco & Sons  ')).toBe('penasco-sons');
    expect(areaParam(8, 'Allatoona WMA')).toBe('8-allatoona-wma');
    expect(areaParam(8, '—')).toBe('8');
  });

  it('finds the land by its number, with a name or without', () => {
    expect(parseLandId('12')).toBe(12);
    expect(parseLandId('12-allatoona-wma')).toBe(12);
    expect(parseLandId('12-')).toBe(12);
    for (const bad of ['0', '1.5', 'abc', '', '-3', '12abc', '1e3', '99999999999999999999'])
      expect(parseLandId(bad), bad).toBeNull();
  });
});

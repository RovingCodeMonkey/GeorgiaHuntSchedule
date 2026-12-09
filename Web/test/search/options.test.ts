import { describe, expect, it } from 'vitest';
import { landNameMap, locationPickerNames } from '../../src/search/options';

describe('locationPickerNames', () => {
  it('lists every name once, alphabetically, ignoring case and sorting numbers by value', () => {
    expect(
      locationPickerNames(['Zahnd WMA', 'Area 10', 'allatoona WMA', 'X Lake', 'Area 2', 'B. F. Grant WMA', 'X Lake']),
    ).toEqual(['allatoona WMA', 'Area 2', 'Area 10', 'B. F. Grant WMA', 'X Lake', 'Zahnd WMA']);
  });

  it('is empty before options load', () => {
    expect(locationPickerNames([])).toEqual([]);
  });
});

describe('landNameMap', () => {
  it('maps public land ids to names, and is empty before options load', () => {
    expect(landNameMap(undefined).size).toBe(0);
    expect(landNameMap({ publicLands: [{ id: 3, name: 'B. F. Grant WMA' }] }).get(3)).toBe('B. F. Grant WMA');
  });
});

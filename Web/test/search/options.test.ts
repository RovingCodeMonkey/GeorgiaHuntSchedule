import { describe, expect, it } from 'vitest';
import { landNameMap, locationPickerGroups } from '../../src/search/options';

describe('locationPickerGroups', () => {
  it('lists a name found under two location types once, under the first, and drops emptied groups', () => {
    expect(
      locationPickerGroups([
        { locationType: 'PFA', names: ['X Lake', 'Y PFA'] },
        { locationType: 'WMA', names: ['X Lake'] },
        { locationType: 'VPA', names: ['Z VPA'] },
      ]),
    ).toEqual([
      { group: 'PFA', items: ['X Lake', 'Y PFA'] },
      { group: 'VPA', items: ['Z VPA'] },
    ]);
  });
});

describe('landNameMap', () => {
  it('maps public land ids to names, and is empty before options load', () => {
    expect(landNameMap(undefined).size).toBe(0);
    expect(landNameMap({ publicLands: [{ id: 3, name: 'B. F. Grant WMA' }] }).get(3)).toBe('B. F. Grant WMA');
  });
});

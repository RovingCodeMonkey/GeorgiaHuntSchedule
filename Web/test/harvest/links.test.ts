import { describe, expect, it } from 'vitest';
import { harvestFromSearch, huntsHere, searchFromHarvest } from '../../src/harvest/links';
import { harvestStat } from '../msw/harvest';

describe('harvest links', () => {
  it('opens the results of the season before the hunt year, keeping animal, weapons and lands', () => {
    expect(
      harvestFromSearch({ animal: ['Bear'], weapon: ['Archery'], public_land: [4], county: ['Cobb'] }, 2026),
    ).toEqual({
      season: 2025,
      animal: 'Bear',
      weapon: ['Archery'],
      public_land: [4],
    });
    expect(harvestFromSearch({ animal: ['Deer', 'Bear'] }, null)).toEqual({
      season: undefined,
      animal: undefined,
      weapon: undefined,
      public_land: undefined,
    });
    expect(harvestFromSearch({ animal: ['Turkey'] }, 2026).animal).toBeUndefined();
  });

  it('goes back to the search with the same filters', () => {
    expect(
      searchFromHarvest({ season: 2024, animal: 'Bear', weapon: ['Archery'], location_name: ['Big Tract'] }),
    ).toEqual({
      animal: ['Bear'],
      weapon: ['Archery'],
      public_land: undefined,
      location_name: ['Big Tract'],
    });
    expect(searchFromHarvest({}).animal).toBeUndefined();
  });

  it("links a statistic to this year's hunts at its place", () => {
    expect(huntsHere(harvestStat({ publicLandId: 7 }))).toEqual({ public_land: [7], animal: ['Deer'], when: 'any' });
    expect(huntsHere(harvestStat({ publicLandId: null, locationName: 'Big Tract', animal: 'Bear' }))).toEqual({
      location_name: ['Big Tract'],
      animal: ['Bear'],
      when: 'any',
    });
  });
});

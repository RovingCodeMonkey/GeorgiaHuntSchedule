import { describe, expect, it } from 'vitest';
import type { PublicLandDetail } from '../../src/admin/api';
import { guessCaption, outlineState, seedSourceLabel } from '../../src/admin/outline';
import { outlineNote } from '../../src/area/outline';
import { LAND } from '../msw/admin';

describe('outlineNote', () => {
  it('credits the publisher, and says what a guessed outline really shows', () => {
    expect(outlineNote(null)).toBeNull();
    expect(outlineNote({ source: 'ga-dnr', source_label: 'Georgia DNR', basis: 'own', parent: null })).toBe(
      'Boundary: Georgia DNR',
    );
    expect(
      outlineNote({ source: 'ga-dnr', source_label: 'Georgia DNR', basis: 'parent', parent: 'Townsend WMA' }),
    ).toBe("The outline shows all of Townsend WMA (Georgia DNR); this area's own boundary isn't published.");
    expect(
      outlineNote({
        source: 'pad-us',
        source_label: 'USGS PAD-US',
        basis: 'split',
        parent: 'Chattahoochee National Forest',
      }),
    ).toBe('Approximate boundary: part of the Chattahoochee National Forest outline (USGS PAD-US).');
  });
});

describe('admin outline states', () => {
  const outline: NonNullable<PublicLandDetail['outline']> = {
    landId: 3,
    source: 'pad-us',
    sourceName: 'Clarks Hill WMA',
    basis: 'own',
    parent: null,
    hiddenByStaff: false,
    shown: true,
  };
  const seed = { source: 'seed', kind: 'MultiPolygon' as const, count: 1 };

  it('tells published, guessed, staff and no outline apart', () => {
    expect(outlineState({ ...LAND, outline: null })).toBe('none');
    expect(outlineState({ ...LAND, geometries: [...LAND.geometries, seed], outline })).toBe('published');
    expect(
      outlineState({
        ...LAND,
        geometries: [seed],
        outline: { ...outline, basis: 'parent', parent: 'Clarks Hill WMA' },
      }),
    ).toBe('guessed');
    expect(outlineState({ ...LAND, outline: { ...outline, hiddenByStaff: true, shown: false } })).toBe('none');
    expect(
      outlineState({
        ...LAND,
        geometries: [{ source: 'survey.geojson', kind: 'Polygon', count: 1 }],
        outline: { ...outline, shown: false },
      }),
    ).toBe('staff');
  });

  it('names the outline row and explains guesses', () => {
    expect(seedSourceLabel(outline)).toBe('Published outline (USGS PAD-US)');
    expect(guessCaption(outline)).toBeNull();
    expect(guessCaption({ ...outline, basis: 'split', parent: 'Chattahoochee National Forest' })).toMatch(
      /^It is part of the Chattahoochee National Forest outline/,
    );
  });
});

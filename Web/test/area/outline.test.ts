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
    expect(outlineNote({ source: 'pad-us', source_label: 'USGS PAD-US', basis: 'corps', parent: null })).toBe(
      'Corps land around the lake, worked out from federal maps (USGS PAD-US). Where you may hunt on it is the project’s to say: check its rules and hunting map.',
    );
    expect(
      outlineNote({ source: 'usace', source_label: 'US Army Corps of Engineers', basis: 'corps-approx', parent: null }),
    ).toBe(
      'Approximate boundary: the project’s hunting areas, fitted to the Corps of Engineers’ hunting maps (US Army Corps of Engineers). Close, not exact: hunting is allowed only inside the areas the project marks, and its permit and rules apply.',
    );
    expect(
      outlineNote({ source: 'usace', source_label: 'US Army Corps of Engineers', basis: 'corps-areas', parent: null }),
    ).toBe(
      'Boundary: the project’s hunting areas, from the Corps of Engineers’ hunting maps (US Army Corps of Engineers). Hunting is allowed only inside them; the project’s permit and rules apply.',
    );
    expect(outlineNote({ source: 'pad-us', source_label: 'USGS PAD-US', basis: 'outside', parent: null })).toBe(
      'The forest’s land outside the WMAs in it, worked out from federal maps (USGS PAD-US). The WMAs have their own pages and rules.',
    );
  });

  it('credits a refuge’s outline plainly, and says only an army post’s opened areas are huntable', () => {
    expect(
      outlineNote({ source: 'fws', source_label: 'US Fish and Wildlife Service', basis: 'own', parent: null }),
    ).toBe('Boundary: US Fish and Wildlife Service');
    expect(outlineNote({ source: 'dod', source_label: 'US Department of Defense', basis: 'own', parent: null })).toBe(
      'Boundary: the whole post (US Department of Defense). Only the training areas the post opens for hunting are huntable: check them in iSportsman.',
    );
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
    expect(outlineState({ ...LAND, geometries: [seed], outline: { ...outline, basis: 'corps' } })).toBe('derived');
    expect(guessCaption({ ...outline, basis: 'corps' })).toMatch(/^It is the Corps land around the lake/);
    expect(outlineState({ ...LAND, geometries: [seed], outline: { ...outline, basis: 'outside' } })).toBe('derived');
    expect(guessCaption({ ...outline, basis: 'outside' })).toMatch(/^It is the national forest minus/);
    expect(outlineState({ ...LAND, geometries: [seed], outline: { ...outline, basis: 'corps-areas' } })).toBe(
      'published',
    );
    expect(guessCaption({ ...outline, basis: 'corps-areas' })).toBeNull();
    expect(outlineState({ ...LAND, geometries: [seed], outline: { ...outline, basis: 'corps-approx' } })).toBe(
      'derived',
    );
    expect(guessCaption({ ...outline, basis: 'corps-approx' })).toMatch(/fitted by hand/);
    expect(seedSourceLabel({ ...outline, source: 'dod' })).toBe('Published outline (Department of Defense (MIRTA))');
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

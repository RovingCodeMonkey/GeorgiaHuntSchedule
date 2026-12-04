import { describe, expect, it } from 'vitest';
import { compactSearch, withPatch } from '../../src/search/url';

describe('URL state helpers', () => {
  it('drops unset values and empty lists', () => {
    expect(compactSearch({ a: 1, b: undefined, c: [], d: ['x'], e: '' })).toEqual({ a: 1, d: ['x'], e: '' });
  });

  it('merges a change and returns to page 1 unless the change gives a page', () => {
    const prev = { page: 3, animal: ['Deer'], weapon: ['Archery'] as string[] | undefined };
    expect(withPatch(prev, { weapon: undefined })).toEqual({ animal: ['Deer'] });
    expect(withPatch(prev, { page: 4 })).toEqual({ page: 4, animal: ['Deer'], weapon: ['Archery'] });
  });
});

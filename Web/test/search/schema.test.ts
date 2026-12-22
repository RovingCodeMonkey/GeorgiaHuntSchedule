import { defaultParseSearch } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { harvestSchema } from '../../src/harvest/schema';
import { searchSchema } from '../../src/search/schema';

/** What the router hands the schema for a query string. */
const search = (query: string) => searchSchema.parse(defaultParseSearch(query));

describe('filter links typed by hand', () => {
  it('reads one plain value as a list of one', () => {
    const plain = search('?animal=Deer&when=any');
    expect(plain.animal).toEqual(['Deer']);
    expect(plain).toEqual(search('?animal=["Deer"]&when=any'));
  });

  it('reads a repeated key as a list', () => {
    expect(search('?animal=Deer&animal=Bear').animal).toEqual(['Deer', 'Bear']);
    expect(search('?animal=Deer&animal=Bear').animal).toEqual(search('?animal=["Deer","Bear"]').animal);
  });

  it('reads one plain public land id', () => {
    expect(search('?public_land=12').public_land).toEqual([12]);
  });

  it('keeps known tags and drops an unknown one alone', () => {
    expect(search('?specification=Bonus').specification).toEqual(['Bonus']);
    expect(search('?specification=Nope')).not.toHaveProperty('specification', expect.anything());
    expect(search('?specification=["Bonus","Nope"]').specification).toEqual(['Bonus']);
  });

  it('still drops a number where a name belongs', () => {
    expect(search('?county=5').county).toBeUndefined();
  });

  it('reads plain values on the harvest page too', () => {
    const parsed = harvestSchema.parse(defaultParseSearch('?weapon=Archery&public_land=7'));
    expect(parsed.weapon).toEqual(['Archery']);
    expect(parsed.public_land).toEqual([7]);
  });
});

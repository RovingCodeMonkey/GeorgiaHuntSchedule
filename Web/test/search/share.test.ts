import { describe, expect, it } from 'vitest';
import { shareableUrl } from '../../src/search/share';

const BASE = 'https://hunts.example/';
const withParams = (params: Record<string, string>): string => `${BASE}?${new URLSearchParams(params).toString()}`;
const paramsOf = (href: string): Record<string, string> => Object.fromEntries(new URL(href).searchParams);
const ATLANTA = { lat: 33.74912, lon: -84.38803 };

describe('shareableUrl', () => {
  const distanceSearch = withParams({ animal: '["Bear"]', radius_miles: '25', sort: '["distance","start_date"]' });

  it('adds the location, rounded to about 1 km, only when the user chose to', () => {
    expect(paramsOf(shareableUrl(distanceSearch, { location: ATLANTA, includeLocation: true }))).toEqual({
      animal: '["Bear"]',
      radius_miles: '25',
      sort: '["distance","start_date"]',
      near: '33.75,-84.39',
    });
  });

  it('without a location, drops the radius and distance sorts the recipient could not use', () => {
    expect(paramsOf(shareableUrl(distanceSearch, { location: ATLANTA, includeLocation: false }))).toEqual({
      animal: '["Bear"]',
      sort: '["start_date"]',
    });
    expect(
      paramsOf(shareableUrl(withParams({ sort: '["-distance"]' }), { location: null, includeLocation: true })),
    ).toEqual({});
  });

  it("keeps a link's own shared location (and its radius) as it is", () => {
    const shared = withParams({ near: '34.00,-84.00', radius_miles: '10' });
    expect(paramsOf(shareableUrl(shared, { location: null, includeLocation: false }))).toEqual({
      near: '34.00,-84.00',
      radius_miles: '10',
    });
  });
});

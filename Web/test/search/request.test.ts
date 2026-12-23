import { describe, expect, it } from 'vitest';
import { effectiveSort, toApiBody } from '../../src/search/request';
import { formatNear, parseNear, searchSchema } from '../../src/search/schema';
import { defaultSort, matchingPreset, parseSort } from '../../src/search/sort';

/** Context for an older hunt year: no default date filter, so these tests see only what they set. */
const OLDER_YEAR = { today: '2026-12-01', isLatestSeason: false } as const;

const COMMA_NAME = 'Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts';

describe('toApiBody', () => {
  it('sends the hunt year, page and default sort, and omits unset filters', () => {
    expect(toApiBody({}, { ...OLDER_YEAR, season: 2026, location: null })).toEqual({
      scope: 'public',
      season: ['2026'],
      hide_specialty: true,
      sort: ['start_date', 'location_name'],
      limit: 25,
      offset: 0,
    });
  });

  it('searches one side; the statewide side never sends a search point', () => {
    const point = { lat: 33.7, lon: -84.4 };
    const statewide = toApiBody(
      { scope: 'statewide', radius_miles: 25, sort: ['distance'] },
      { ...OLDER_YEAR, season: 2026, location: point },
    );
    expect(statewide).toMatchObject({ scope: 'statewide', sort: ['start_date', 'location_name'] });
    expect(statewide).not.toHaveProperty('lat');
    expect(statewide).not.toHaveProperty('radius_miles');

    const publicSide = toApiBody({ radius_miles: 25 }, { ...OLDER_YEAR, season: 2026, location: point });
    expect(publicSide).toMatchObject({ scope: 'public', lat: 33.7, lon: -84.4, radius_miles: 25 });
  });

  it('reads an old link\'s "next 7 days" (when=week) as "open soon"', () => {
    expect(searchSchema.parse({ when: 'week' }).when).toBe('soon');
    expect(searchSchema.parse({ when: 'soon' }).when).toBe('soon');
    expect(searchSchema.parse({ when: 'fortnight' }).when).toBeUndefined();
  });

  it('reads an unknown side in a link as public land', () => {
    expect(searchSchema.parse({ scope: 'everywhere' }).scope).toBeUndefined();
    expect(searchSchema.parse({ scope: 'statewide' }).scope).toBe('statewide');
  });

  it('passes every list filter through as arrays (names with commas stay whole)', () => {
    const body = toApiBody(
      {
        location_type: ['WMA', 'PFA'],
        location_name: [COMMA_NAME],
        animal: ['Deer', 'Bear'],
        weapon: ['Archery'],
        specification: ['Quota', 'Youth'],
        page: 3,
        page_size: 50,
      },
      { ...OLDER_YEAR, season: 2025, location: null },
    );
    expect(body).toMatchObject({
      season: ['2025'],
      location_type: ['WMA', 'PFA'],
      location_name: [COMMA_NAME],
      animal: ['Deer', 'Bear'],
      weapon: ['Archery'],
      specification: ['Quota', 'Youth'],
      limit: 50,
      offset: 100,
    });
  });

  it('defaults the latest hunt year to hunts open today, and older years to any date', () => {
    const latest = { season: 2026, location: null, today: '2026-12-01', isLatestSeason: true };
    expect(toApiBody({}, latest)).toMatchObject({ start_date: '2026-12-01', end_date: '2026-12-01' });
    expect(toApiBody({}, { ...latest, isLatestSeason: false }).start_date).toBeUndefined();
    expect(toApiBody({ when: 'any' }, latest).start_date).toBeUndefined();
  });

  it('turns quick date choices into dates, and sends a start date on its own', () => {
    const ctx = { season: 2026, location: null, today: '2026-12-01', isLatestSeason: true }; // a Tuesday
    expect(toApiBody({ when: 'weekend' }, ctx)).toMatchObject({ start_date: '2026-12-05', end_date: '2026-12-06' });
    expect(toApiBody({ when: 'soon' }, ctx)).toMatchObject({ start_date: '2026-12-01', end_date: '2026-12-15' });
    const startOnly = toApiBody({ when: 'dates', start_date: '2026-10-01' }, ctx);
    expect(startOnly.start_date).toBe('2026-10-01');
    expect(startOnly.end_date).toBeUndefined();
    // Picked dates are ignored under a quick choice.
    expect(toApiBody({ when: 'now', start_date: '2026-10-01' }, ctx).start_date).toBe('2026-12-01');
  });

  it('sends undated rows only with a date filter', () => {
    expect(
      toApiBody({ include_undated: true }, { ...OLDER_YEAR, season: 2026, location: null }).include_undated,
    ).toBeUndefined();
    expect(
      toApiBody(
        { start_date: '2026-10-01', end_date: '2026-10-31', include_undated: true },
        { ...OLDER_YEAR, season: 2026, location: null },
      ),
    ).toMatchObject({ start_date: '2026-10-01', end_date: '2026-10-31', include_undated: true });
  });

  it('adds the search point; "any distance" sends no radius (nothing dropped) and sorts nearest first', () => {
    const body = toApiBody({}, { ...OLDER_YEAR, season: 2026, location: { lat: 33.75, lon: -84.39 } });
    expect(body).toMatchObject({ lat: 33.75, lon: -84.39, sort: ['distance', 'start_date'] });
    expect(body).not.toHaveProperty('radius_miles');
    // A radius without a search point is never sent.
    expect(toApiBody({ radius_miles: 50 }, { ...OLDER_YEAR, season: 2026, location: null })).not.toHaveProperty(
      'radius_miles',
    );
    expect(
      toApiBody({ radius_miles: 50 }, { ...OLDER_YEAR, season: 2026, location: { lat: 1, lon: 2 } }).radius_miles,
    ).toBe(50);
  });

  it('rounds the search point, so the exact position never leaves the browser', () => {
    const exact = { lat: 33.749012, lon: -84.388034 };
    for (const paged of [true, false]) {
      const body = toApiBody({ radius_miles: 50 }, { ...OLDER_YEAR, season: 2026, location: exact }, paged);
      expect(body).toMatchObject({ lat: 33.75, lon: -84.39 });
      expect(JSON.stringify(body)).not.toMatch(/33\.749|84\.388/);
    }
    // Also one written by hand into a link.
    const near = parseNear('31.123456,-83.987654');
    expect(toApiBody({}, { ...OLDER_YEAR, season: 2026, location: near })).toMatchObject({ lat: 31.12, lon: -83.99 });
  });

  it("sends the map's public land filter as ids", () => {
    expect(toApiBody({ public_land: [12, 40] }, { ...OLDER_YEAR, season: 2026, location: null })).toMatchObject({
      public_land: ['12', '40'],
    });
  });

  it("sends the zone map's county filter", () => {
    const body = toApiBody(
      { scope: 'statewide', location_name: ['Dog-Deer Permit Counties'], county: ['Bulloch'] },
      { ...OLDER_YEAR, season: 2026, location: null },
    );
    expect(body).toMatchObject({ location_name: ['Dog-Deer Permit Counties'], county: ['Bulloch'] });
    expect(toApiBody({}, { ...OLDER_YEAR, season: 2026, location: null }).county).toBeUndefined();
  });

  it('drops a distance sort when there is no search point', () => {
    const search = { sort: ['distance', '-end_date'] };
    expect(effectiveSort(search, false)).toEqual([{ key: 'end_date', descending: true }]);
    expect(effectiveSort({ sort: ['distance'] }, false)).toEqual(defaultSort(false));
  });

  it('can build an unpaged request (map locations, export)', () => {
    const body = toApiBody({ animal: ['Deer', 'Bear'] }, { ...OLDER_YEAR, season: 2026, location: null }, false);
    expect(body).toEqual({
      scope: 'public',
      season: ['2026'],
      animal: ['Deer', 'Bear'],
      hide_specialty: true,
      sort: ['start_date', 'location_name'],
    });
  });
});

describe('search URL schema', () => {
  it('drops invalid values instead of failing', () => {
    const parsed = searchSchema.parse({
      season: 'not-a-year',
      animal: ['Deer'],
      start_date: '2026-13-45',
      sort: ['colour', 'start_date'],
      page_size: 33,
      view: 'globe',
      near: 'here',
    });
    expect(parsed).toEqual({ animal: ['Deer'] });
  });

  it('keeps valid values', () => {
    const parsed = searchSchema.parse({
      when: 'weekend',
      season: 2024,
      sort: ['-start_date', 'distance'],
      page_size: 50,
      view: 'map',
    });
    expect(parsed).toEqual({
      when: 'weekend',
      season: 2024,
      sort: ['-start_date', 'distance'],
      page_size: 50,
      view: 'map',
    });
  });

  it('rounds a shared location to about 1 km and reads it back', () => {
    const near = formatNear({ lat: 33.749012, lon: -84.388034 });
    expect(near).toBe('33.75,-84.39');
    expect(parseNear(near)).toEqual({ lat: 33.75, lon: -84.39 });
    expect(parseNear('nonsense')).toBeNull();
  });
});

describe('sort presets', () => {
  it('recognises a preset and treats anything else as custom', () => {
    expect(matchingPreset(parseSort(['distance', 'start_date']))?.id).toBe('nearest');
    expect(matchingPreset(parseSort(['animal', '-end_date']))).toBeNull();
  });
});

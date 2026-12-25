import { describe, expect, it } from 'vitest';
import { areaHuntsBody, areasCountLabel, lineDays, lineNames, showsAreas } from '../../src/search/areas';

describe('showsAreas', () => {
  it('is on public land until an animal or a group is picked, whatever else is set', () => {
    expect(showsAreas({})).toBe(true);
    expect(showsAreas({ when: 'any', weapon: ['Archery'], county: ['Bartow'], animal: [] })).toBe(true);
    expect(showsAreas({ animal: ['Deer'] })).toBe(false);
    expect(showsAreas({ animal_group: ['small-game'] })).toBe(false);
    expect(showsAreas({ scope: 'statewide' })).toBe(false);
  });
});

it('counts areas and hunts', () => {
  expect(areasCountLabel({ total: 152, hunt_total: 1864 })).toBe('152 areas · 1,864 hunts');
  expect(areasCountLabel({ total: 1, hunt_total: 1 })).toBe('1 area · 1 hunt');
});

it('names every weapon, and three animals at most', () => {
  const weapons = ['Archery', 'Primitive Weapons', 'Firearms', 'Shotgun'];
  expect(lineNames({ named: 'weapons', names: weapons })).toBe('Archery, Primitive Weapons, Firearms, Shotgun');
  expect(lineNames({ named: 'weapons', names: [] })).toBeNull();
  const animals = ['Squirrel', 'Rabbit', 'Quail'];
  expect(lineNames({ named: 'animals', names: animals })).toBe('Squirrel, Rabbit, Quail');
  expect(lineNames({ named: 'animals', names: [...animals, 'Fox', 'Bobcat'] })).toBe('Squirrel, Rabbit, Quail +2 more');
});

describe('lineDays', () => {
  const days = {
    first_open: '2026-09-12',
    last_open: '2026-12-19',
    first_close: '2027-01-10',
    last_close: '2027-01-10',
  };

  it('says until when, once every hunt is open', () => {
    expect(lineDays(days, '2026-12-22')).toBe('until Jan 10');
    expect(lineDays(days, '2026-12-19')).toBe('until Jan 10');
    expect(lineDays({ ...days, first_close: '2026-12-22', last_close: '2027-02-28' }, '2026-12-22')).toBe(
      'until Dec 22 – Feb 28',
    );
  });

  it('gives the dates while one is still to open, or when every date is searched', () => {
    expect(lineDays(days, '2026-12-18')).toBe('Sep 12 – Jan 10');
    expect(lineDays(days, undefined)).toBe('Sep 12 – Jan 10');
  });

  it('says so without dates', () => {
    expect(lineDays(null, '2026-12-22')).toBe('dates not published');
  });
});

it('asks for one area’s hunts with the search’s own filters, from the first', () => {
  const body = { season: ['latest'], scope: 'public' as const, weapon: ['Archery'], limit: 25, offset: 50 };
  expect(areaHuntsBody(body, { public_land_id: 9, name: 'Altamaha WMA' }, 25)).toEqual({
    ...body,
    public_land: ['9'],
    offset: 0,
  });
  // The booklet's listings over several lakes have no land of their own.
  expect(areaHuntsBody(body, { public_land_id: null, name: 'Corps lakes' }, 50)).toEqual({
    ...body,
    location_name: ['Corps lakes'],
    limit: 50,
    offset: 0,
  });
});

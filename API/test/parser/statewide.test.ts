import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import {
  dateSegments,
  parseStatewide,
  splitCounties,
  splitSpecies,
  type StatewideParseResult,
} from '../../src/parser/statewide.js';
import { loadPages } from '../helpers/fixtures.js';

const ranges = (h: DraftHunt) =>
  h.date_ranges.map((r) => `${r.start.month}/${r.start.day}-${r.end.month}/${r.end.day}`);

describe('parseStatewide (Georgia pages 15, 16, 18, 19)', () => {
  let result: StatewideParseResult;
  const find = (location: string, animal: string, weapon?: string) =>
    result.hunts.filter(
      (h) => h.location_name === location && h.animals.includes(animal) && (!weapon || h.weapon_type === weapon),
    );

  beforeAll(() => {
    result = parseStatewide(loadPages([15, 16, 18, 19]), georgiaProfile);
  });

  it('parses every table without issues', () => {
    expect(result.tables).toBe(10);
    expect(result.issues).toEqual([]);
  });

  it('reads deer zone tables with merged equipment cells (Zone Green)', () => {
    const firearms = find('Zone Green', 'Deer', 'Firearms');
    expect(firearms.map(ranges)).toEqual([['10/3-10/4'], ['10/17-1/10']]);
    expect(firearms[0]?.specifications).toEqual(['Antlerless Only']);
    expect(firearms[0]?.bag_limit_notes).toMatch(/^In Hancock, Harris/);
  });

  it('keeps three archery rows in Zone Magenta and maps opportunities to tags', () => {
    const archery = find('Zone Magenta', 'Deer', 'Archery');
    expect(archery.map(ranges)).toEqual([['9/12-9/27'], ['9/28-10/9'], ['1/16-1/31']]);
    expect(archery[0]?.specifications).toEqual(['Buck Only']);
  });

  it('lists extended archery and dog-deer counties', () => {
    const extended = result.hunts.find((h) => h.location_name === 'Extended Archery Counties' && h.page === 15);
    expect(extended?.counties).toHaveLength(29);
    const dogDeer = result.hunts.filter((h) => h.location_name === 'Dog-Deer Permit Counties');
    expect(dogDeer.map((h) => h.counties.length)).toEqual([3, 26, 7, 5]);
    expect(dogDeer[0]?.counties).toEqual(['Atkinson', 'Jefferson', 'Johnson']);
  });

  it('splits stacked bear zone cells into weapon seasons', () => {
    const northern = result.hunts.filter((h) => h.location_name === 'Northern Zone (Bear)');
    expect(northern.map((h) => [h.weapon_type, ...ranges(h)])).toEqual([
      ['Archery', '9/12-10/9'],
      ['Primitive Weapons', '10/10-10/16'],
      ['Firearms', '10/17-1/10'],
    ]);
    const southern = result.hunts.find((h) => h.location_name === 'Southern Zone (Bear)');
    expect(southern && ranges(southern)).toEqual(['9/17-9/19', '9/24-9/26', '10/1-10/3', '10/8-10/10']);
  });

  it('reads small game, falconry and trapping rows', () => {
    expect(find('Statewide', 'Squirrel', 'Small Game Weapons').map(ranges)).toEqual([['8/15-2/28']]);
    expect(find('Statewide', 'Squirrel', 'Falconry').map(ranges)).toEqual([['8/15-3/15']]);
    const trapping = result.hunts.filter((h) => h.weapon_type === 'Trapping');
    expect(trapping.map((h) => h.animals.length)).toEqual([7, 2]);
    const yearRound = find('Statewide (Private Lands)', 'Raccoon');
    expect(yearRound.map(ranges)).toEqual([['7/1-6/30']]);
  });

  it('reads migratory bird seasons with stacked dates and canonical names', () => {
    expect(find('Statewide', 'Canada Goose').map(ranges)).toEqual([
      ['9/5-9/27', '10/10-10/25', '11/21-11/29', '12/12-1/31'],
    ]);
    expect(find('Statewide', 'Dove').map(ranges)).toEqual([['9/5-10/11', '11/21-11/29', '12/19-1/31']]);
    expect(find('Statewide', 'Duck', 'Falconry')).toHaveLength(1);
    expect(find('Statewide', 'Woodcock').map(ranges)).toEqual([['12/5-1/18']]);
    expect(find('Statewide', 'Teal', 'Not Specified').map(ranges)).toEqual([['9/12-9/20']]);
    expect(result.hunts.some((h) => h.animals.includes('Brant') || h.animals.includes('Harlequin'))).toBe(false);
  });
});

describe('statewide helpers', () => {
  it('splits labelled, wrapped date cells', () => {
    expect(
      dateSegments(['Archery: Sept. 12 - Oct. 9', 'Primitive Weapons & Youth Only', 'Firearms: Oct. 10-16']),
    ).toEqual([
      { label: 'Archery', text: 'Sept. 12 - Oct. 9' },
      { label: 'Primitive Weapons & Youth Only Firearms', text: 'Oct. 10-16' },
    ]);
    expect(dateSegments(['Firearms: Sept. 17-19, 24-26, Oct.', '1-3, 8-10'])).toEqual([
      { label: 'Firearms', text: 'Sept. 17-19, 24-26, Oct. 1-3, 8-10' },
    ]);
  });

  it('splits species and county lists', () => {
    expect(splitSpecies('Snow Goose & White-fronted Goose', georgiaProfile)).toEqual([
      'Snow Goose',
      'White-Fronted Goose',
    ]);
    expect(splitSpecies('Mourning Doves', georgiaProfile)).toEqual(['Dove']);
    expect(splitCounties('Atkinson (south of US Hwy 82), Jefferson, and Johnson (east of GA Hwy 15)')).toEqual([
      'Atkinson',
      'Jefferson',
      'Johnson',
    ]);
  });
});

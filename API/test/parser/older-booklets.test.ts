/**
 * Regression tests for layout variations found in the 2023–2025 Georgia booklets.
 * Each case names the booklet feature it protects.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import { parseCountyZones } from '../../src/parser/county-zones.js';
import { detectLegend } from '../../src/parser/legend.js';
import { parseListings, type ListingParseResult } from '../../src/parser/listings.js';
import { parseStatewide } from '../../src/parser/statewide.js';
import { loadPages, range, type FixtureSet } from '../helpers/fixtures.js';

const ranges = (h: DraftHunt): string[] =>
  h.date_ranges.map(
    (r) => `${String(r.start.month)}/${String(r.start.day)}-${String(r.end.month)}/${String(r.end.day)}`,
  );

function listings(set: FixtureSet, pages: number[]): ListingParseResult {
  const loaded = loadPages(pages, set);
  return parseListings(loaded, { legend: detectLegend(loaded, georgiaProfile), profile: georgiaProfile });
}

describe('2025–2026 booklet', () => {
  let result: ListingParseResult;
  const huntsOf = (name: string): DraftHunt[] => result.hunts.filter((h) => h.location_name.startsWith(name));
  beforeAll(() => {
    result = listings('2025', range(30, 51));
  });

  it('parses every listing without gaps', () => {
    expect(result.issues).toEqual([]);
  });

  it('keeps a column together when a blank band crosses all columns (Oconee NF)', () => {
    const oconee = huntsOf('Oconee National Forest');
    expect(oconee.some((h) => h.animals.includes('Deer') && h.weapon_type === 'Archery')).toBe(true);
  });

  it('reads "Unit — dates" lines as sub-areas and parenthetical dates as notes (Lake Lanier)', () => {
    const lanier = huntsOf('Lake Sidney Lanier');
    const buford = lanier.find((h) => h.location_name.endsWith('(Buford Dam Unit)'));
    expect(buford && ranges(buford)).toEqual(['11/12-11/14']);
    expect(buford?.bag_limit_notes).toMatch(/meeting Nov\. 11/);
    const islands = lanier.find((h) => h.location_name.endsWith('(Islands Unit)'));
    expect(islands && ranges(islands)).toHaveLength(6); // wrapped "/ Dec. 6-9, 13-16, 20-23" joined
  });

  it('strips stray glyphs before a box label ("0DOVE")', () => {
    const dove = huntsOf('Rogers State Prison Farm Dove Fields');
    expect(dove.length).toBeGreaterThan(0);
    expect(dove.every((h) => h.animals.includes('Dove'))).toBe(true);
  });

  it('extracts a season stated only in area notes (Ocmulgee PFA lake waterfowl)', () => {
    const waterfowl = huntsOf('Ocmulgee WMA').find((h) => h.animals.includes('Waterfowl') && h.page === 39);
    expect(waterfowl && ranges(waterfowl)).toEqual(['12/9-1/28']);
    expect(waterfowl?.weekdays).toEqual(['Wed']);
  });

  it('keeps hunts whose prose also says "No furbearer hunting" (Cedar Grove VPA)', () => {
    expect(huntsOf('Cedar Grove VPA').some((h) => h.animals.includes('Deer'))).toBe(true);
  });

  it('splits a shared "DEER & BEAR" box in an archery-only area: only the deer take Archery (Rocky Mountain)', () => {
    const rocky = huntsOf('Rocky Mountain Recreation Area & PFA');
    const deer = rocky.filter((h) => h.animals.includes('Deer'));
    expect(deer.map((h) => [h.animals, h.weapon_type])).toEqual([[['Deer'], 'Archery']]);
    expect(rocky.find((h) => h.animals.includes('Bear'))?.weapon_type).toBe('Not Specified');
  });

  it('reads an archery-only line printed with its icon (Rum Creek — Berry Creek, Bartram Forest)', () => {
    for (const name of ['Rum Creek WMA— Berry Creek Area', 'Bartram Forest WMA']) {
      const deer = huntsOf(name).filter((h) => h.animals.includes('Deer'));
      expect(deer.length).toBeGreaterThan(0);
      expect(deer.every((h) => h.weapon_type === 'Archery')).toBe(true);
    }
  });
});

describe('2023–2024 booklet: "DEER: State seasons." in an archery-only area', () => {
  it('makes the state-season deer draft Archery, tagged, so it is resolved as one archery span', () => {
    const result = listings('2023', range(44, 58));
    const deer = result.hunts.filter((h) => h.location_name === 'Bartram Forest WMA' && h.animals.includes('Deer'));
    expect(deer.map((h) => [h.weapon_type, h.follows_state_season])).toEqual([['Archery', true]]);
    expect(deer[0]?.specifications).toContain('Archery Only Area');
  });
});

describe('2024–2025 booklet', () => {
  it('keeps a hunt whose dates the booklet left out, and reports it as a notice', () => {
    const result = listings('2024', range(30, 51));
    expect(result.issues).toEqual([]);
    expect(result.notices.some((n) => n.includes('Chattahoochee National Forest'))).toBe(true);
    const missing = result.hunts.find(
      (h) => h.location_name.includes('(West of I-75)') && h.weapon_type === 'Firearms',
    );
    expect(missing?.dates_not_published).toBe(true);
    expect(missing?.specifications).toContain('Dates Not Published');
  });

  it('reads the "Doves" migratory row as Dove', () => {
    const result = parseStatewide(loadPages([15, 16, 17, 18, 19], '2024'), georgiaProfile);
    expect(result.hunts.some((h) => h.animals.includes('Dove'))).toBe(true);
  });
});

describe('2023–2024 booklet', () => {
  let result: ListingParseResult;
  const huntsOf = (name: string): DraftHunt[] => result.hunts.filter((h) => h.location_name.startsWith(name));
  beforeAll(() => {
    result = listings('2023', [...range(44, 64), ...range(66, 68)]);
  });

  it('reads "ARCHERY & PRIMITIVE" as a label for both weapons, not as a part of the area (Germany Creek)', () => {
    const deer = huntsOf('Germany Creek WMA').filter((h) => h.animals.includes('Deer'));
    expect(
      deer.map((h) => [h.location_name, h.weapon_type, h.follows_state_season, h.own_weapon_season, ranges(h)]),
    ).toEqual([
      ['Germany Creek WMA', 'Archery', true, true, []],
      ['Germany Creek WMA', 'Primitive Weapons', true, true, []],
      ['Germany Creek WMA', 'Firearms', false, undefined, ['10/21-1/1']],
    ]);
  });

  it('gives a label\'s "State season" its own weapon\'s dates only (Clarks Hill East)', () => {
    const deer = huntsOf('Clarks Hill WMA - East').filter((h) => h.animals.includes('Deer'));
    expect(deer.map((h) => [h.weapon_type, h.follows_state_season, h.own_weapon_season])).toEqual([
      ['Archery', false, undefined],
      ['Primitive Weapons', true, true],
      ['Firearms', false, undefined],
    ]);
  });

  it('lets "State seasons; archery only." follow the whole season with a bow (Montezuma Bluffs)', () => {
    const deer = huntsOf('Montezuma Bluffs WMA').filter((h) => h.animals.includes('Deer'));
    expect(deer.map((h) => [h.weapon_type, h.follows_state_season, h.own_weapon_season])).toEqual([
      ['Archery', true, undefined],
    ]);
  });

  it('reads "archery only" in a box\'s prose as its weapon (Walton, Charles B. Hensen)', () => {
    const state = (name: string): unknown[] =>
      huntsOf(name)
        .filter((h) => h.follows_state_season)
        .map((h) => [h.animals, h.weapon_type, h.own_weapon_season]);
    expect(state('Walton WMA')).toEqual([[['Deer'], 'Archery', undefined]]);
    expect(state('Charles B. Hensen VPA')).toEqual([[['Deer', 'Bear'], 'Archery', undefined]]);
  });

  it('keeps the other animals\' weapon where the prose says "Archery only for deer" (Sparks Cut Off, Sprewell Bluff)', () => {
    for (const name of ['Sparks Cut Off VPA', 'Sprewell Bluff WMA - East']) {
      const state = huntsOf(name).filter((h) => h.follows_state_season);
      expect(state.map((h) => [h.animals, h.weapon_type])).toEqual([
        [['Deer'], 'Archery'],
        [['Small Game'], 'Small Game Weapons'],
      ]);
    }
  });

  it('makes two hunts of a state season printed beside dates (Oconee, Chickasawhatchee)', () => {
    const archery = (name: string): unknown[] =>
      result.hunts
        .filter((h) => h.location_name === name && h.animals.includes('Deer') && h.weapon_type === 'Archery')
        .map((h) => [h.follows_state_season, h.own_weapon_season, ranges(h), h.bag_limit_notes]);
    expect(archery('Oconee WMA')).toEqual([
      [true, true, [], ''],
      [false, undefined, ['12/1-1/14'], ''],
    ]);
    expect(archery('Chickasawhatchee WMA')).toEqual([
      [true, true, [], ''],
      [false, undefined, ['12/28-1/31'], ''],
    ]);
  });

  it('reads the label printed "ARCHERY & PRIMITIVE WEAPONS" and in a shared box too', () => {
    const weapons = (name: string): string[] => [
      ...new Set(
        huntsOf(name)
          .filter((h) => h.animals.includes('Deer') && h.follows_state_season)
          .map((h) => h.weapon_type),
      ),
    ];
    expect(weapons('Big Dukes Pond WMA')).toEqual(['Archery', 'Primitive Weapons']);
    expect(weapons('Hart County WMA')).toEqual(['Archery', 'Primitive Weapons']); // DEER & BEAR
    expect(result.hunts.filter((h) => /primitive/i.test(h.location_name))).toEqual([]);
  });

  it('keeps box headers that sit close to the running header (Blanton Creek DOVE)', () => {
    const dove = huntsOf('Blanton Creek WMA').filter((h) => h.animals.includes('Dove'));
    expect(dove.length).toBeGreaterThan(0);
    expect(
      huntsOf('Blanton Creek WMA').some((h) => h.animals.includes('Turkey') && h.date_ranges[0]?.start.month === 9),
    ).toBe(false);
  });

  it('reads icon-separated field labels as sub-areas (Di-Lane dove fields)', () => {
    const fields = huntsOf('Di-Lane')
      .filter((h) => h.animals.includes('Dove'))
      .map((h) => h.location_name);
    expect(fields).toEqual(
      expect.arrayContaining([expect.stringMatching(/\(Field 1\)$/), expect.stringMatching(/\(Field 2\)$/)]),
    );
  });

  it('joins a date list wrapped after a month word ("… 30, Oct." / "7, Nov. 18-26")', () => {
    const both = huntsOf('Di-Lane').find((h) => h.location_name.endsWith('(Field 1 & 2)'));
    expect(both && ranges(both)).toContain('11/18-11/26');
  });

  it('opens a hunt at a bold species label without a bullet (Piedmont squirrel)', () => {
    const squirrel = huntsOf('Piedmont NWR').find((h) => h.animals.includes('Squirrel'));
    expect(squirrel && ranges(squirrel)[0]).toBe('8/15-9/8');
  });

  it('does not treat a wrapped prose date as a hunt (Okefenokee quota applications)', () => {
    const okefenokee = huntsOf('Okefenokee NWR - Suwannee');
    expect(okefenokee.some((h) => h.date_ranges[0]?.start.month === 9)).toBe(false);
  });

  it('parses the separate small game table ("LIMIT" column) and splits merged season rows', () => {
    const result = parseStatewide(loadPages([25, 26, 33, 34, 35, 36], '2023'), georgiaProfile);
    const animals = new Set(result.hunts.flatMap((h) => h.animals));
    for (const a of ['Squirrel', 'Rabbit', 'Quail', 'Dove', 'Canada Goose']) expect(animals).toContain(a);
    const deer = result.hunts.filter((h) => h.location_name === 'Statewide' && h.animals.includes('Deer'));
    expect(deer.map((h) => h.weapon_type)).toEqual(
      expect.arrayContaining(['Archery', 'Primitive Weapons', 'Firearms']),
    );
  });

  it('reads bear zone county lists, including "and all counties north"', () => {
    const zones = parseCountyZones(loadPages(range(30, 33), '2023'), georgiaProfile);
    const northern = zones.find((z) => z.name === 'Northern Zone (Bear)');
    expect(northern?.includesNorth).toBe(true);
    expect(northern?.counties).toContain('Hart');
    expect(zones.find((z) => z.name === 'Central Zone (Bear)')?.counties).toEqual([
      'Bibb',
      'Bleckley',
      'Houston',
      'Twiggs',
    ]);
  });
});

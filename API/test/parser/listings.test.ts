import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import { detectLegend } from '../../src/parser/legend.js';
import { parseListings, type ListingParseResult } from '../../src/parser/listings.js';
import { loadPages } from '../helpers/fixtures.js';

const AREA_PAGES = [...Array.from({ length: 19 }, (_, i) => 34 + i), 54, 55, 56, 57, 58, 59];

const ranges = (h: DraftHunt) =>
  h.date_ranges.map((r) => `${r.start.month}/${r.start.day}-${r.end.month}/${r.end.day}`);

describe('parseListings (Georgia 2026–2027 area pages)', () => {
  let result: ListingParseResult;
  const huntsOf = (name: string) => result.hunts.filter((h) => h.location_name.startsWith(name));

  beforeAll(() => {
    const pages = loadPages(AREA_PAGES);
    result = parseListings(pages, { legend: detectLegend(pages, georgiaProfile), profile: georgiaProfile });
  });

  it('finds every area and leaves almost nothing unresolved', () => {
    expect(result.areas.length).toBeGreaterThanOrEqual(180);
    expect(result.issues.length).toBeLessThanOrEqual(3);
  });

  it('learns font roles from the document', () => {
    expect(result.roles.header).toBeTruthy();
    expect(result.roles.icon.size).toBe(1);
    expect(result.roles.quota.size).toBe(1);
    expect([...result.roles.icon][0]).not.toBe([...result.roles.quota][0]);
  });

  it('parses Alapaha River WMA (header icons do not tag hunts)', () => {
    const hunts = huntsOf('Alapaha River WMA');
    const deerFirearms = hunts.filter((h) => h.animals.includes('Deer') && h.weapon_type === 'Firearms');
    expect(deerFirearms.map(ranges)).toEqual([['10/24-10/25', '11/25-11/29', '12/15-12/20'], ['11/12-11/14']]);
    expect(deerFirearms[1]?.specifications).toContain('Bonus');
    expect(hunts.find((h) => h.animals.includes('Turkey') && h.quota_slots === 15)).toBeDefined();
    const dove = hunts.find((h) => h.animals.includes('Dove') && h.quota_slots === 50);
    expect(dove?.specifications).toEqual(expect.arrayContaining(['Quota', 'Sign-in Required']));
    expect(hunts.some((h) => h.specifications.includes('Antler Restricted'))).toBe(false);
    expect(hunts.find((h) => h.animals.includes('Small Game'))?.follows_state_season).toBe(true);
  });

  it('applies area-level antler restriction and keeps per-line weapon context (B. F. Grant WMA)', () => {
    const hunts = huntsOf('B. F. Grant WMA');
    const deer = hunts.filter((h) => h.animals.includes('Deer'));
    expect(deer.map((h) => h.weapon_type)).toEqual(['Archery', 'Primitive Weapons', 'Firearms']);
    const firearms = deer.find((h) => h.weapon_type === 'Firearms');
    expect(firearms?.quota_slots).toBe(300);
    expect(firearms?.specifications).toEqual(expect.arrayContaining(['Bonus', 'Antler Restricted']));
    expect(firearms && ranges(firearms)).toEqual(['11/5-11/7', '11/19-11/21']);
  });

  it('keeps multi-species boxes and "Bear Only" overrides (Blue Ridge WMA)', () => {
    const hunts = huntsOf('Blue Ridge WMA');
    expect(hunts.find((h) => h.weapon_type === 'Archery')?.animals).toEqual(['Deer', 'Bear']);
    const bearOnly = hunts.find((h) => h.specifications.includes('Bear Only'));
    expect(bearOnly?.animals).toEqual(['Bear']);
    expect(bearOnly && ranges(bearOnly)).toEqual(['9/26-10/2']);
  });

  it('reads inline species labels (Bond Swamp NWR "Squirrel/Rabbit/Quail:")', () => {
    const multi = huntsOf('Bond Swamp NWR').find((h) => h.animals.length === 3);
    expect(multi?.animals).toEqual(['Squirrel', 'Rabbit', 'Quail']);
    expect(multi && ranges(multi)).toEqual(['12/6-1/31']);
  });

  it('handles parenthetical species headers (Chattahoochee NF east/west of I-75)', () => {
    const hunts = huntsOf('Chattahoochee National Forest');
    const east = hunts.filter((h) => h.location_name.includes('East of I-75') && h.animals.includes('Deer'));
    expect(east.length).toBe(3);
    expect(east.every((h) => h.specifications.includes('Buck Only'))).toBe(true);
  });

  it('keeps sub-areas and weekday labels (Altamaha WMA waterfowl islands)', () => {
    const rhett = result.hunts.find((h) => h.location_name.includes('Rhett'));
    expect(rhett?.follows_state_season).toBe(true);
    expect(rhett?.weekdays).toEqual(['Wed', 'Sat', 'Sun']);
  });

  it('emits "Dates Not Published" rows for federal areas without dates', () => {
    const savannah = huntsOf('Savannah NWR')[0];
    expect(savannah?.dates_not_published).toBe(true);
    expect(savannah?.animals).toEqual(expect.arrayContaining(['Deer', 'Turkey', 'Feral Hog']));
    const blackbeard = huntsOf('Blackbeard Island NWR')[0];
    expect(blackbeard?.animals).toEqual(['Not Specified']);
  });

  it('records explicit "no hunts this year" areas without raising issues', () => {
    const reed = result.areas.find((a) => a.name.startsWith('Reed Bingham'));
    expect(reed?.huntCount).toBe(0);
    expect(reed?.noHuntsReason).toMatch(/no .*this year/i);
    expect(result.issues.some((i) => i.area?.startsWith('Reed Bingham'))).toBe(false);
  });

  it('assigns location types from names and sections', () => {
    const typeOf = (name: string) => result.areas.find((a) => a.name.startsWith(name))?.type;
    expect(typeOf('Dodge County PFA')).toBe('PFA');
    expect(typeOf('Hard Labor Creek State Park')).toBe('State Park');
    expect(typeOf('Pleasant Valley VPA')).toBe('VPA');
    expect(typeOf('Piedmont NWR')).toBe('Federal Land');
  });

  // "a Archery Only Area" under the name: the icon glyph and the words on one line.
  it.each(['Bartram Forest WMA', 'Rum Creek WMA— Berry Creek Area', 'Camp Thunder VPA'])(
    'gives an archery-only area’s undated-weapon deer hunts Archery and the tag (%s)',
    (name) => {
      const area = result.areas.find((a) => a.name === name);
      expect(area?.areaTags).toContain('Archery Only Area');
      const deer = huntsOf(name).filter((h) => h.animals.includes('Deer'));
      expect(deer.length).toBeGreaterThan(0);
      for (const hunt of deer) {
        expect(hunt.weapon_type).toBe('Archery');
        expect(hunt.specifications).toContain('Archery Only Area');
      }
      // Their notes say "No firearms hunting allowed": every animal that prints no weapon takes Archery too.
      expect(huntsOf(name).find((h) => h.animals.includes('Turkey'))?.weapon_type).toBe('Archery');
    },
  );

  it('makes every animal Archery where the notes say no firearms (Bartram Forest)', () => {
    const hunts = huntsOf('Bartram Forest WMA');
    expect(hunts.length).toBeGreaterThan(0);
    for (const hunt of hunts) {
      expect(hunt.weapon_type).toBe('Archery');
      expect(hunt.specifications).toContain('Archery Only Area');
    }
  });

  it('keeps other animals’ weapons where the notes don’t say so (Rocky Mountain, Penholoway Swamp)', () => {
    const waterfowl = huntsOf('Rocky Mountain Recreation Area & PFA').filter((h) => h.animals.includes('Waterfowl'));
    for (const hunt of waterfowl) expect(hunt.weapon_type).not.toBe('Archery');
    const smallGame = huntsOf('Penholoway Swamp WMA').filter((h) => h.animals.some((a) => a !== 'Deer'));
    expect(smallGame.length).toBeGreaterThan(0);
    for (const hunt of smallGame) expect(hunt.weapon_type).not.toBe('Archery');
  });

  it('keeps a printed weapon in an archery-only area (Clayhole Swamp’s Firearms hunts)', () => {
    const deer = huntsOf('Clayhole Swamp WMA').filter((h) => h.animals.includes('Deer'));
    const firearms = deer.filter((h) => h.weapon_type === 'Firearms');
    expect(firearms.length).toBeGreaterThan(0);
    // Its firearms hunts are outside the archery-only part: they don't carry the tag.
    for (const hunt of firearms) expect(hunt.specifications).not.toContain('Archery Only Area');
    expect(deer.find((h) => h.weapon_type === 'Archery')?.specifications).toContain('Archery Only Area');
  });

  it('leaves an excepted animal out of the archery-only rule (Rocky Mountain, "except waterfowl")', () => {
    const rocky = huntsOf('Rocky Mountain Recreation Area & PFA');
    const waterfowl = rocky.filter((h) => h.animals.includes('Waterfowl'));
    expect(waterfowl.length).toBeGreaterThan(0);
    for (const hunt of waterfowl) expect(hunt.specifications).not.toContain('Archery Only Area');
    expect(rocky.find((h) => h.animals.includes('Deer'))?.specifications).toContain('Archery Only Area');
  });
});

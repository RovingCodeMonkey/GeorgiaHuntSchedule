/**
 * State seasons a listing limits ("through Jan. 1", "after Nov. 11"), and boxes whose season stands in their prose.
 * Each case is a listing of one of the four booklets.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import { detectLegend } from '../../src/parser/legend.js';
import { parseListings, type ListingParseResult } from '../../src/parser/listings.js';
import { readSeasonLimit } from '../../src/parser/season-limit.js';
import { closedAnimals } from '../../src/parser/vocab.js';
import { loadPages, range, type FixtureSet } from '../helpers/fixtures.js';

const ranges = (h: DraftHunt | undefined): string[] =>
  (h?.date_ranges ?? []).map(
    (r) => `${String(r.start.month)}/${String(r.start.day)}-${String(r.end.month)}/${String(r.end.day)}`,
  );

function listings(pages: number[], set?: FixtureSet): ListingParseResult {
  const loaded = set ? loadPages(pages, set) : loadPages(pages);
  return parseListings(loaded, { legend: detectLegend(loaded, georgiaProfile), profile: georgiaProfile });
}

const hunts = (result: ListingParseResult, area: string, animal: string): DraftHunt[] =>
  result.hunts.filter((h) => h.location_name.startsWith(area) && h.animals.includes(animal));

const stateSeason = (result: ListingParseResult, area: string, animal: string): DraftHunt[] =>
  hunts(result, area, animal).filter((h) => h.follows_state_season);

describe('readSeasonLimit', () => {
  const limitOf = (text: string): unknown => readSeasonLimit(text, georgiaProfile.listings).limit;

  it.each([
    ['State seasons through Jan. 1.', { to: { month: 1, day: 1 } }],
    ['Sundays, Wednesdays during State Season after Nov. 11', { from: { month: 11, day: 12 } }],
    ['during state season after Nov. 30', { from: { month: 12, day: 1 } }],
    [
      'State seasons except no early antlerless firearms season Oct. 4-5.',
      { without: [{ start: { month: 10, day: 4 }, end: { month: 10, day: 5 } }] },
    ],
    ['January: Saturdays only during statewide season.', { from: { month: 1, day: 1 }, to: { month: 1, day: 31 } }],
    ['Wed. & Sat during 2nd season.', { lastSplit: true }],
  ])('reads "%s"', (text, limit) => {
    expect(limitOf(text)).toEqual(limit);
  });

  it.each(['State seasons.', 'State season & Dec. 1-Jan. 14', 'State season except during quota hunts.', 'Oct. 4-5'])(
    'finds none in "%s"',
    (text) => {
      expect(readSeasonLimit(text, georgiaProfile.listings)).toEqual({ limit: null, rest: text });
    },
  );

  it("takes the limit's dates out of the text, so that they aren't read as hunt days", () => {
    expect(readSeasonLimit('during State Season after Nov. 11', georgiaProfile.listings).rest).toBe(
      'during State Season',
    );
  });
});

describe('closedAnimals', () => {
  it.each([
    ['No fox or bobcat hunting. No camping.', ['Fox', 'Bobcat']],
    ['No fox squirrel, quail, bobcat, or fox hunting. No dog training allowed.', ['Quail', 'Bobcat', 'Fox']],
    ['No quail or fox squirrel hunt- ing.', ['Quail']],
    ['Kiosk on right; No fox/bobcat hunting', ['Fox', 'Bobcat']],
    ['No furbearer season.', ['Raccoon', 'Opossum', 'Fox', 'Bobcat']],
  ])('reads "%s"', (text, animals) => {
    expect(closedAnimals(text, georgiaProfile)).toEqual(animals);
  });

  it.each([
    'No fox squirrel hunting.',
    'No furbearer hunting or dog training in archery only areas.',
    'No furbearer hunting at night on north side of gorge.',
    'No firearms deer hunting but legal firearms permitted for turkey and small game hunting.',
    'No night hunting for small game.',
    'Small game and waterfowl hunting prohibited during youth deer hunts.',
  ])('closes nothing for "%s"', (text) => {
    expect(closedAnimals(text, georgiaProfile)).toEqual([]);
  });
});

describe('2023–2024 booklet', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings(range(44, 64), '2023');
  });

  it('reads snipe as an animal of its own in a small game box (Altamaha)', () => {
    const [snipe, ...more] = stateSeason(result, 'Altamaha WMA— Waterfowl Management Area', 'Snipe');
    expect([snipe?.animals, snipe?.weekdays]).toEqual([['Snipe'], ['Wed', 'Thu', 'Fri', 'Sat', 'Sun']]);
    expect(more).toEqual([]);
    expect(stateSeason(result, 'Altamaha WMA— Waterfowl Management Area', 'Small Game')).toEqual([]);
  });

  it('keeps the Hunt & Learn rabbit days apart from the small game dates, and waterfowl open to all (Clybel)', () => {
    const rabbit = hunts(result, 'Clybel WMA', 'Small Game').filter((h) => h.specifications.includes('Hunt & Learn'));
    expect(rabbit.flatMap(ranges)).toEqual(['12/9-12/9', '1/5-1/7']);
    // "Youth only on Youth Waterfowl Days." says nothing of the other days.
    expect(stateSeason(result, 'Clybel WMA', 'Waterfowl').map((h) => h.specifications)).toEqual([
      ['Shooting Hours End at Noon'],
    ]);
  });

  it('keeps the box whose prose also closes something (Cedar Grove, Scotland Road, Spirit Creek Forest)', () => {
    for (const area of ['Cedar Grove VPA', 'Scotland Road VPA', 'Spirit Creek Forest WMA']) {
      expect(stateSeason(result, area, 'Deer').map((h) => h.weapon_type)).toEqual(['Archery']);
      expect(stateSeason(result, area, 'Small Game').map((h) => h.weapon_type)).toEqual(['Small Game Weapons']);
    }
  });

  it('ends the deer and bear seasons at Tallulah Gorge on Jan. 1', () => {
    const [draft] = stateSeason(result, 'Tallulah Gorge WMA', 'Deer');
    expect(draft?.animals).toEqual(['Deer', 'Bear']);
    expect(draft?.season_limit).toEqual({ to: { month: 1, day: 1 } });
  });

  it('gives the state season in the prose beside the listed quota hunts (B. F. Grant, Phinizy Swamp)', () => {
    const [grant] = stateSeason(result, 'B. F. Grant WMA', 'Waterfowl');
    expect(grant?.location_name).toBe('B. F. Grant WMA'); // "for rest of WMA", not the MARSH ponds of its label
    const [phinizy] = stateSeason(result, 'Phinizy Swamp WMA', 'Waterfowl');
    expect(phinizy?.weekdays).toEqual(['Wed', 'Sat']);
    expect(hunts(result, 'Phinizy Swamp WMA', 'Waterfowl').length).toBeGreaterThan(1);
  });

  it('reads a state season printed across a hyphen ("state water-" / "fowl season", Big Dukes Pond)', () => {
    const [draft] = stateSeason(result, 'Big Dukes Pond WMA', 'Waterfowl');
    expect(draft?.weekdays).toEqual(['Wed', 'Sat']);
    expect(draft?.source_text).toContain('water- fowl'); // the words as printed
  });

  it('names the part of the area the prose opens (Rocky Mountain, "Heath Lake: State season.")', () => {
    expect(stateSeason(result, 'Rocky Mountain', 'Waterfowl').map((h) => h.location_name)).toEqual([
      'Rocky Mountain Recreation Area & PFA (Heath Lake)',
    ]);
  });
});

describe('2024–2025 booklet', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings(range(30, 51), '2024');
  });

  it('gives a part of the area its own waterfowl days, and the rest the season (Big Lazer Creek, West Point)', () => {
    const places = (area: string): unknown[] =>
      stateSeason(result, area, 'Waterfowl').map((h) => [h.location_name, h.weekdays]);
    expect(places('Big Lazer Creek WMA')).toEqual([
      ['Big Lazer Creek WMA', []],
      ['Big Lazer Creek WMA (Big Lazer Creek PFA)', ['Wed', 'Sat']],
    ]);
    expect(places('West Point WMA')).toEqual([
      ['West Point WMA', []],
      ['West Point WMA (Daniels Pond and Pond 1)', ['Sat']],
    ]);
  });

  it('ends the deer season at Elbert County on Jan. 1', () => {
    expect(stateSeason(result, 'Elbert County WMA', 'Deer').map((h) => h.season_limit)).toEqual([
      { to: { month: 1, day: 1 } },
    ]);
  });

  it('gives archery only to the animals the line names (Cedar Grove, Scotland Road, Sparks Cut Off)', () => {
    for (const area of ['Cedar Grove VPA', 'Scotland Road VPA', 'Sparks Cut Off VPA']) {
      const [deer] = hunts(result, area, 'Deer');
      const [smallGame] = hunts(result, area, 'Small Game');
      expect([deer?.weapon_type, ranges(deer)]).toEqual(['Archery', ['9/14-1/12']]);
      expect([smallGame?.weapon_type, ranges(smallGame)]).toEqual(['Small Game Weapons', ['9/14-1/12']]);
      expect(smallGame?.specifications).not.toContain('Archery Only Area');
    }
  });

  it('reads a date with its point misplaced ("Jan .12", Chattahoochee Fall Line VPA Tracts)', () => {
    const deer = hunts(result, 'Chattahoochee Fall Line WMA—VPA Tracts', 'Deer');
    expect(deer.map(ranges)).toEqual([['9/14-1/12']]);
  });

  it('keeps the small game season that leaves out quail (Featherfield)', () => {
    expect(stateSeason(result, 'Featherfield WMA', 'Small Game')).toHaveLength(1);
  });
});

describe('2025–2026 booklet', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings(range(30, 51), '2025');
  });

  it('opens only the part of the area the prose names, when it gives the rest no season (Big Lazer Creek)', () => {
    const waterfowl = stateSeason(result, 'Big Lazer Creek WMA', 'Waterfowl');
    expect(waterfowl.map((h) => [h.location_name, h.weekdays])).toEqual([
      ['Big Lazer Creek WMA (Big Lazer Creek PFA)', ['Wed', 'Sat']],
    ]);
  });

  it('leaves out the early antlerless season Richmond Hill does not have', () => {
    expect(stateSeason(result, 'Richmond Hill WMA', 'Deer').map((h) => h.season_limit)).toEqual([
      { without: [{ start: { month: 10, day: 4 }, end: { month: 10, day: 5 } }] },
    ]);
  });

  it('starts quail at Flint River the day after the date its wrapped line names', () => {
    const quail = hunts(result, 'Flint River WMA', 'Quail');
    expect(quail.map((h) => [h.follows_state_season, h.season_limit, h.weekdays])).toEqual([
      [true, { from: { month: 11, day: 16 } }, ['Sun', 'Wed']],
    ]);
  });

  it('gives deer a bow and small game its own weapon (Sprewell Bluff East)', () => {
    expect(stateSeason(result, 'Sprewell Bluff WMA — East', 'Deer').map((h) => h.weapon_type)).toEqual(['Archery']);
    expect(stateSeason(result, 'Sprewell Bluff WMA — East', 'Small Game').map((h) => h.weapon_type)).toEqual([
      'Small Game Weapons',
    ]);
  });

  it('reads the animals named in front of a state season (Moody Forest, "Squirrel & Waterfowl state season")', () => {
    const seasons = result.hunts.filter((h) => h.location_name.startsWith('Moody Forest') && h.follows_state_season);
    expect(new Set(seasons.flatMap((h) => h.animals))).toEqual(new Set(['Squirrel', 'Waterfowl']));
    expect(seasons.every((h) => !h.location_name.includes('('))).toBe(true);
  });

  it('gives no season to a box that opens with "No hunt this year" (Little Ocmulgee alligators)', () => {
    expect(hunts(result, 'Little Ocmulgee State Park', 'Alligator')).toEqual([]);
  });

  it('goes on with dates broken inside their list, though the line starts at the margin (Big Hammock)', () => {
    const archery = hunts(result, 'Big Hammock WMA', 'Deer').find((h) => h.weapon_type === 'Archery');
    expect(ranges(archery)).toEqual(['9/13-10/8', '10/12-10/24', '11/10-1/11']);
  });
});

describe('2026–2027 booklet', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings([...range(34, 52), ...range(54, 59)]);
  });
  const generalLeavesOut = (area: string): readonly string[] | undefined =>
    stateSeason(result, area, 'Small Game')[0]?.except_animals;

  it('reads quail at Flint River as Sundays and Wednesdays of the state season, in place of the daily one', () => {
    const quail = hunts(result, 'Flint River WMA', 'Quail');
    expect(quail.map((h) => [h.follows_state_season, h.season_limit, h.weekdays])).toEqual([
      [true, { from: { month: 11, day: 12 } }, ['Sun', 'Wed']],
    ]);
    expect(generalLeavesOut('Flint River WMA')).toEqual(['Quail']);
  });

  it('leaves quail out of the general season where the area lists quail dates, said to be the only ones or not', () => {
    for (const area of [
      'Albany Nursery WMA',
      'Alexander WMA',
      'Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard',
      'John’s Mountain WMA',
    ]) {
      expect(generalLeavesOut(area)).toEqual(['Quail']);
    }
    // No quail dates of its own: the state's.
    expect(generalLeavesOut('Allatoona WMA')).toBeUndefined();
  });

  it('keeps the daily quail season of the national forest only east of I-75, the west listing dates of its own', () => {
    const forest = 'Chattahoochee National Forest (Outside of WMAS)';
    expect(generalLeavesOut(forest)).toEqual(['Quail']);
    const quail = hunts(result, forest, 'Quail');
    expect(quail.map((h) => [h.location_name, h.follows_state_season, ranges(h), h.except_animals])).toEqual([
      [`${forest} (West of I-75)`, false, ['1/1-1/31'], undefined],
      [`${forest} (East of I-75)`, true, [], undefined],
    ]);
  });

  it("leaves out the animals the area's notes or the season's own close", () => {
    expect(generalLeavesOut('Elmodel WMA')).toEqual(['Quail', 'Fox', 'Bobcat']);
    expect(generalLeavesOut('Featherfield WMA')).toEqual(['Fox', 'Bobcat', 'Quail']);
    expect(generalLeavesOut('Upatoi Natural Area')).toEqual(['Quail', 'Bobcat', 'Fox']);
    expect(generalLeavesOut('Doerun Pitcherplant Bog WMA')).toEqual(['Fox', 'Bobcat']);
    // A note about a part of the area, or about firearms, closes nothing.
    expect(generalLeavesOut('Clayhole Swamp WMA')).toBeUndefined();
    expect(generalLeavesOut('Bullard Creek WMA')).toBeUndefined();
  });

  it('keeps Conasauga River waterfowl to the Saturdays of January, and Flat Creek to the last split', () => {
    const [conasauga] = stateSeason(result, 'Conasauga River WMA', 'Waterfowl');
    expect(conasauga?.season_limit).toEqual({ from: { month: 1, day: 1 }, to: { month: 1, day: 31 } });
    expect(conasauga?.weekdays).toEqual(['Sat']);
    expect(stateSeason(result, 'Flat Creek PFA', 'Waterfowl')[0]?.season_limit).toEqual({ lastSplit: true });
  });

  it('reads every quail day at Alexander, whose list goes on in a second line', () => {
    const quail = hunts(result, 'Alexander WMA', 'Quail').flatMap(ranges);
    expect(quail).toHaveLength(27);
    expect(quail.slice(-2)).toEqual(['2/9-2/9', '2/13-2/13']);
  });
});

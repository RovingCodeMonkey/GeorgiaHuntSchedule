import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt, RawDateRange } from '../../src/domain/hunt.js';
import { areaKey } from '../../src/parser/text.js';
import { buildLocationIndex } from '../../src/services/locations.js';
import { resolveStateSeasons } from '../../src/services/state-seasons.js';

const range = (from: string, to: string): RawDateRange => {
  const [sm, sd] = from.split('/').map(Number);
  const [em, ed] = to.split('/').map(Number);
  return { start: { month: sm ?? 0, day: sd ?? 0 }, end: { month: em ?? 0, day: ed ?? 0 } };
};

function draft(values: Partial<DraftHunt>): DraftHunt {
  return {
    origin: 'parser',
    page: 1,
    area_key: 'x',
    location_type: 'WMA',
    location_name: 'Bartram Forest WMA',
    counties: [],
    animals: ['Deer'],
    weapon_type: 'Not Specified',
    date_ranges: [],
    follows_state_season: false,
    dates_not_published: false,
    weekdays: [],
    specifications: [],
    quota_slots: null,
    bag_limit_notes: '',
    source_text: 'DEER: State seasons.',
    ...values,
  };
}

const zoneRow = (zone: string, weapon: string, ...ranges: RawDateRange[]): DraftHunt =>
  draft({
    location_type: 'County Zone',
    location_name: `Zone ${zone}`,
    weapon_type: weapon,
    date_ranges: ranges,
    source_text: `${zone.toUpperCase()}: ${weapon}`,
  });

const STATEWIDE = [
  zoneRow('Green', 'Archery', range('9/12', '1/10')),
  zoneRow('Green', 'Primitive Weapons', range('10/10', '10/16')),
  zoneRow('Green', 'Firearms', range('10/17', '11/27'), range('11/28', '1/1')),
  zoneRow('Orange', 'Archery', range('9/12', '10/9')),
  zoneRow('Orange', 'Firearms', range('10/17', '1/15')),
];

function resolve(zones: string[], hunt: DraftHunt): DraftHunt[] {
  const locations = buildLocationIndex([
    { name: hunt.location_name, key: areaKey(hunt.location_name), zones, counties: ['Baldwin'], position: null },
  ]);
  return resolveStateSeasons([hunt], STATEWIDE, locations, georgiaProfile).drafts;
}

const days = (h: DraftHunt): string[] =>
  h.date_ranges.map(
    (r) => `${String(r.start.month)}/${String(r.start.day)}-${String(r.end.month)}/${String(r.end.day)}`,
  );

describe('resolveStateSeasons', () => {
  it("gives a place its land's counties or none, never the draft's own guess", () => {
    const guess = draft({ origin: 'llm', counties: ['Hart'] });
    expect(resolve(['Green'], guess).map((r) => r.counties)).toEqual([['Baldwin']]);
    const unlinked = resolveStateSeasons([guess], STATEWIDE, buildLocationIndex([]), georgiaProfile).drafts;
    expect(unlinked.map((r) => r.counties)).toEqual([[]]);
    // A statewide row prints its own.
    const statewide = { ...guess, location_type: 'Statewide' as const, location_name: 'Statewide' };
    expect(resolve([], statewide).map((r) => r.counties)).toEqual([['Hart']]);
  });

  it('clones every zone weapon for an ordinary "State seasons" deer listing', () => {
    const rows = resolve(['Green'], draft({ follows_state_season: true }));
    expect(rows.map((r) => r.weapon_type)).toEqual(['Archery', 'Primitive Weapons', 'Firearms']);
  });

  it('gives an archery-only area one Archery span, first opening to last closing', () => {
    const rows = resolve(
      ['Green'],
      draft({ weapon_type: 'Archery', follows_state_season: true, specifications: ['Archery Only Area'] }),
    );
    expect(rows.map((r) => [r.weapon_type, days(r)])).toEqual([['Archery', ['9/12-1/10']]]);
    expect(rows[0]?.specifications).toEqual(['Archery Only Area', 'State Season']);
  });

  it('gives each weapon of an "ARCHERY & PRIMITIVE" label its own season, never the state\'s firearms season', () => {
    const ofLabel = (weapon: string): DraftHunt =>
      draft({ weapon_type: weapon, follows_state_season: true, own_weapon_season: true });
    const rows = [...resolve(['Green'], ofLabel('Archery')), ...resolve(['Green'], ofLabel('Primitive Weapons'))];
    expect(rows.map((r) => [r.weapon_type, days(r), r.specifications])).toEqual([
      ['Archery', ['9/12-1/10'], ['State Season']],
      ['Primitive Weapons', ['10/10-10/16'], ['State Season']],
    ]);
  });

  it("leaves a label's weapon without dates where only other zones have its season", () => {
    const primitive = draft({ weapon_type: 'Primitive Weapons', follows_state_season: true, own_weapon_season: true });
    expect(resolve(['Orange'], primitive).map((r) => [r.weapon_type, days(r)])).toEqual([['Primitive Weapons', []]]);
  });

  it('follows the one season small game has under a "SHOTGUN & ARCHERY" label', () => {
    const squirrel = { location_type: 'Statewide' as const, location_name: 'Statewide', animals: ['Squirrel'] };
    const label = { weapon_type: 'Shotgun & Archery', follows_state_season: true, own_weapon_season: true };
    const { drafts, warnings } = resolveStateSeasons(
      [draft({ ...label, animals: ['Squirrel'] })],
      [...STATEWIDE, draft({ ...squirrel, weapon_type: 'Small Game Weapons', date_ranges: [range('8/15', '2/28')] })],
      buildLocationIndex([]),
      georgiaProfile,
    );
    expect(drafts.map((r) => [r.weapon_type, days(r)])).toEqual([['Shotgun & Archery', ['8/15-2/28']]]);
    expect(warnings).toEqual([]);
  });

  describe('a limited state season', () => {
    const limited = (season_limit: DraftHunt['season_limit']): [string, string[]][] =>
      resolve(['Green'], draft({ follows_state_season: true, ...(season_limit ? { season_limit } : {}) })).map((r) => [
        r.weapon_type,
        days(r),
      ]);

    it('ends "through Jan. 1", and drops the ranges that open later', () => {
      expect(limited({ to: { month: 11, day: 27 } })).toEqual([
        ['Archery', ['9/12-11/27']],
        ['Primitive Weapons', ['10/10-10/16']],
        ['Firearms', ['10/17-11/27']],
      ]);
      // January comes after October in a hunt year.
      expect(limited({ to: { month: 1, day: 1 } })[0]).toEqual(['Archery', ['9/12-1/1']]);
    });

    it('starts "after" a date, and leaves out a season that is over by then', () => {
      expect(limited({ from: { month: 12, day: 1 } })).toEqual([
        ['Archery', ['12/1-1/10']],
        ['Firearms', ['12/1-1/1']],
      ]);
    });

    it('leaves out the season named by its dates', () => {
      expect(limited({ without: [range('10/10', '10/16')] }).map(([weapon]) => weapon)).toEqual([
        'Archery',
        'Firearms',
      ]);
    });

    it('keeps only the last split', () => {
      expect(limited({ lastSplit: true })).toEqual([['Firearms', ['11/28-1/1']]]);
    });
  });

  it('leaves out of a general season the animals with one of their own', () => {
    const statewide = ['Squirrel', 'Quail'].map((animal) =>
      draft({
        location_type: 'Statewide',
        location_name: 'Statewide',
        animals: [animal],
        weapon_type: 'Small Game Weapons',
        date_ranges: [range('8/15', '2/28')],
      }),
    );
    const general = draft({ animals: ['Small Game'], follows_state_season: true, except_animals: ['Quail'] });
    const { drafts } = resolveStateSeasons([general], statewide, buildLocationIndex([]), georgiaProfile);
    expect(drafts.map((r) => r.animals)).toEqual([['Squirrel']]);
  });

  describe('waterfowl "during state season dates that overlap with small game dates"', () => {
    const duck = draft({
      location_type: 'Statewide',
      location_name: 'Statewide',
      animals: ['Duck'],
      date_ranges: [range('11/21', '11/29'), range('12/12', '1/31')],
    });
    const text = 'Waterfowl allowed during state season dates that overlap with small game dates.';
    const waterfowl = draft({ animals: ['Duck'], follows_state_season: true, source_text: text });
    const smallGame = (values: Partial<DraftHunt>): DraftHunt =>
      draft({ animals: ['Small Game'], weapon_type: 'Small Game Weapons', source_text: '', ...values });
    const duckDays = (...others: DraftHunt[]): string[][] =>
      resolveStateSeasons([waterfowl, ...others], [duck], buildLocationIndex([]), georgiaProfile)
        .drafts.filter((r) => r.animals.includes('Duck'))
        .map(days);

    it("is open on the area's own small game dates only, never on its Hunt & Learn days", () => {
      const open = smallGame({ date_ranges: [range('8/15', '9/25'), range('11/22', '12/11'), range('12/13', '1/7')] });
      const learn = smallGame({ date_ranges: [range('1/8', '1/10')], specifications: ['Hunt & Learn'] });
      expect(duckDays(open, learn)).toEqual([['11/22-11/29', '12/13-1/7']]);
    });

    it("keeps the state season where small game follows the state's, or prints no dates", () => {
      const whole = [['11/21-11/29', '12/12-1/31']];
      expect(duckDays(smallGame({ follows_state_season: true }))).toEqual(whole);
      expect(duckDays()).toEqual(whole);
      expect(duckDays(smallGame({ area_key: 'elsewhere', date_ranges: [range('12/1', '12/2')] }))).toEqual(whole);
    });
  });

  it('gives a split archery-only area one span per zone', () => {
    const rows = resolve(
      ['Green', 'Orange'],
      draft({ weapon_type: 'Archery', follows_state_season: true, specifications: ['Archery Only Area'] }),
    );
    expect(rows.map((r) => [r.weapon_type, days(r), r.bag_limit_notes])).toEqual([
      ['Archery', ['9/12-1/10'], 'Zone Green portion'],
      ['Archery', ['9/12-1/15'], 'Zone Orange portion'],
    ]);
  });
});

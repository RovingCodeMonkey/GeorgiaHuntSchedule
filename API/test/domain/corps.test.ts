import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  CorpsLandsSeedSchema,
  corpsRows,
  corpsSourceZones,
  type CorpsHunt,
  type CorpsLand,
  type CorpsProject,
} from '../../src/domain/corps.js';
import type { HogSourceHunt } from '../../src/domain/feral-hogs.js';

const rule = georgiaProfile.corps;

let nextId = 1;
function season(over: Partial<HogSourceHunt>): HogSourceHunt {
  return {
    id: nextId++,
    seasonStartYear: 2026,
    locationType: 'County Zone',
    locationName: 'Zone Green',
    publicLandId: null,
    counties: [],
    animal: 'Deer',
    weaponType: 'Archery',
    startDate: '2026-09-12',
    endDate: '2026-10-09',
    tags: [],
    bagLimitNotes: '',
    sourcePage: 15,
    sourceText: '',
    ...over,
  };
}

function project(hunts: CorpsHunt[]): CorpsProject {
  return {
    key: 'lake',
    land: 'Some Lake (USACE)',
    name: 'Some Lake',
    phone: null,
    url: null,
    permit: { needed: 'yes', text: null, url: null },
    rules: [],
    hunts,
    sources: [],
    as_of: '2026-12-15',
  };
}

function land(hunts: CorpsHunt[], counties = ['Bartow']): CorpsLand {
  return { publicLandId: 7, name: 'Some Lake (USACE)', counties, project: project(hunts) };
}

const hunt = (over: Partial<CorpsHunt>): CorpsHunt => ({
  animal: 'Deer',
  weapon: null,
  during: null,
  note: null,
  ...over,
});

const zones = new Map([
  ['Zone Green', ['Bartow', 'Cherokee']],
  ['Zone Gray', ['Cobb']],
]);

describe('corpsSourceZones', () => {
  it('keeps the zones holding the land’s counties, without county lists, private lands or specialty seasons', () => {
    const green = season({});
    const gray = season({ locationName: 'Zone Gray', endDate: '2027-01-31' });
    const list = season({ locationName: 'Extended Archery Counties', counties: ['Bartow'] });
    const youth = season({ tags: ['Youth'] });
    const found = corpsSourceZones([green, gray, list, youth], 'Deer', ['Bartow'], zones, rule);
    expect(found).toEqual([[green]]);
  });

  it('falls back to the statewide public-land seasons', () => {
    const anywhere = season({ locationType: 'Statewide', locationName: 'Statewide', animal: 'Turkey' });
    const publicOnes = season({
      locationType: 'Statewide',
      locationName: 'Statewide (WMAs, VPAs & National Forest)',
      animal: 'Turkey',
    });
    const privateOnes = season({
      locationType: 'Statewide',
      locationName: 'Statewide (Private Lands)',
      animal: 'Turkey',
    });
    expect(corpsSourceZones([anywhere, publicOnes, privateOnes], 'Turkey', ['Bartow'], zones, rule)).toEqual([
      [publicOnes],
    ]);
  });
});

describe('corpsRows', () => {
  it('runs an animal’s seasons together under the one weapon allowed', () => {
    const sources = [
      season({}),
      season({ weaponType: 'Primitive Weapons', startDate: '2026-10-10', endDate: '2026-10-16' }),
      season({
        weaponType: 'Firearms',
        startDate: '2026-10-17',
        endDate: '2027-01-10',
        tags: ['Either-Sex'],
        bagLimitNotes: '10 antlerless',
      }),
    ];
    const rows = corpsRows(
      2026,
      [land([hunt({ weapon: 'Archery', note: 'Only in the marked areas' })])],
      sources,
      zones,
      rule,
    );
    expect(rows).toMatchObject([
      {
        publicLandId: 7,
        locationType: 'Federal Land',
        locationName: 'Some Lake (USACE)',
        animal: 'Deer',
        weaponType: 'Archery',
        startDate: '2026-09-12',
        endDate: '2027-01-10',
        specifications: [],
        bagLimitNotes: 'Only in the marked areas. 10 antlerless.',
      },
    ]);
    expect(rows[0]?.sourceIds).toHaveLength(3);
  });

  it('copies each season with its weapon and tags when the project keeps Georgia’s weapons', () => {
    const sources = [
      season({ tags: ['Either-Sex'], bagLimitNotes: '12 deer' }),
      season({ weaponType: 'Firearms', startDate: '2026-10-17', endDate: '2027-01-10', tags: ['Either-Sex'] }),
    ];
    const rows = corpsRows(2026, [land([hunt({})])], sources, zones, rule);
    expect(rows.map((r) => [r.weaponType, r.startDate, r.endDate, r.specifications, r.bagLimitNotes])).toEqual([
      ['Archery', '2026-09-12', '2026-10-09', ['Either-Sex'], '12 deer'],
      ['Firearms', '2026-10-17', '2027-01-10', ['Either-Sex'], ''],
    ]);
  });

  it('counts only the days every zone of the land is open', () => {
    const sources = [season({}), season({ locationName: 'Zone Gray', endDate: '2027-01-31' })];
    const rows = corpsRows(2026, [land([hunt({ weapon: 'Archery' })], ['Bartow', 'Cobb'])], sources, zones, rule);
    expect(rows.map((r) => [r.startDate, r.endDate])).toEqual([['2026-09-12', '2026-10-09']]);
  });

  it('follows another animal’s seasons for a hunt during them', () => {
    const rows = corpsRows(
      2026,
      [land([hunt({ animal: 'Feral Hog', weapon: 'Archery', during: 'Deer' })])],
      [season({})],
      zones,
      rule,
    );
    expect(rows.map((r) => [r.animal, r.weaponType, r.startDate, r.endDate])).toEqual([
      ['Feral Hog', 'Archery', '2026-09-12', '2026-10-09'],
    ]);
  });

  describe('bag rules', () => {
    const quality = 'In Troup County, only bucks with at least 4 points on one side may be taken.';
    const notes = (wanted: CorpsHunt, sources: HogSourceHunt[], counties = ['Bartow']): string[] =>
      corpsRows(2026, [land([wanted], counties)], sources, zones, rule).map((r) => r.bagLimitNotes);

    it('puts the project’s note before the zone’s bag rules', () => {
      expect(notes(hunt({ note: 'Bows only near the dam' }), [season({ bagLimitNotes: quality })])).toEqual([
        `Bows only near the dam. ${quality}`,
      ]);
    });

    it('keeps a note the seasons of a weapon-cut run share once', () => {
      const sources = [
        season({ bagLimitNotes: quality }),
        season({ weaponType: 'Firearms', startDate: '2026-10-10', endDate: '2027-01-10', bagLimitNotes: quality }),
      ];
      expect(notes(hunt({ weapon: 'Archery' }), sources)).toEqual([quality]);
    });

    it('keeps both zones’ notes for a lake in two zones', () => {
      const sources = [
        season({ bagLimitNotes: quality }),
        season({ locationName: 'Zone Gray', bagLimitNotes: 'Antlerless deer on either-sex days only.' }),
      ];
      expect(notes(hunt({ weapon: 'Archery' }), sources, ['Bartow', 'Cobb'])).toEqual([
        `${quality} Antlerless deer on either-sex days only.`,
      ]);
    });

    it('leaves deer bag rules off a hunt during deer season', () => {
      const wanted = hunt({ animal: 'Feral Hog', weapon: 'Archery', during: 'Deer', note: 'No dogs' });
      expect(notes(wanted, [season({ bagLimitNotes: quality })])).toEqual(['No dogs']);
      expect(notes({ ...wanted, note: null }, [season({ bagLimitNotes: quality })])).toEqual(['']);
    });
  });

  it('makes nothing for an animal the booklet lists at the land', () => {
    const rows = corpsRows(2026, [land([hunt({})])], [season({})], zones, rule, new Map([[7, new Set(['Deer'])]]));
    expect(rows).toEqual([]);
  });
});

describe('CorpsLandsSeedSchema', () => {
  it('refuses a project key or land twice, and non-web links', () => {
    const base = { format: 'ga-hunts/corps-lands/v1', projects: [project([]), project([])] };
    expect(CorpsLandsSeedSchema.safeParse(base).success).toBe(false);
    const link = { format: 'ga-hunts/corps-lands/v1', projects: [{ ...project([]), url: 'javascript:alert(1)' }] };
    expect(CorpsLandsSeedSchema.safeParse(link).success).toBe(false);
  });
});

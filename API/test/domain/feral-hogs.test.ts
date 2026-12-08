import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  hogEvidence,
  hogRows,
  hogRuleApplies,
  hogSourceText,
  hogStatus,
  hogWeapon,
  type HogSourceHunt,
} from '../../src/domain/feral-hogs.js';
import { SPECIFICATION_TAGS } from '../../src/domain/vocabulary.js';
import type { LocationType } from '../../src/domain/hunt.js';

const rule = georgiaProfile.feralHogs;

function hunt(over: Partial<HogSourceHunt> & Pick<HogSourceHunt, 'id'>): HogSourceHunt {
  return {
    seasonStartYear: 2026,
    locationType: 'WMA',
    locationName: 'Test WMA',
    publicLandId: 1,
    counties: ['Wheeler'],
    animal: 'Deer',
    weaponType: 'Archery',
    startDate: '2026-09-12',
    endDate: '2026-10-09',
    tags: [],
    bagLimitNotes: '',
    sourcePage: 40,
    sourceText: 'Archery Sept. 12 - Oct. 9',
    ...over,
  };
}

describe('hogWeapon', () => {
  const of = (animal: string, weaponType: string, extra: Partial<HogSourceHunt> = {}) =>
    hogWeapon({ ...hunt({ id: 1, animal, weaponType }), ...extra }, rule);

  it('keeps deer and bear weapons', () => {
    expect(of('Deer', 'Archery')?.weapon).toBe('Archery');
    expect(of('Deer', 'Primitive Weapons')?.weapon).toBe('Primitive Weapons');
    expect(of('Bear', 'Firearms')?.weapon).toBe('Firearms');
    expect(of('Deer', 'Not Specified')?.weapon).toBe('Not Specified');
  });

  it('gives turkey seasons with no weapon "Turkey Weapons"', () => {
    expect(of('Turkey', 'Not Specified')?.weapon).toBe('Turkey Weapons');
    expect(of('Turkey', 'Archery')?.weapon).toBe('Archery');
  });

  it('gives small game seasons small game weapons, never falconry or trapping', () => {
    expect(of('Squirrel', 'Not Specified')?.weapon).toBe('Small Game Weapons');
    expect(of('Rabbit', 'Small Game Weapons')?.weapon).toBe('Small Game Weapons');
    expect(of('Small Game', 'Archery')?.weapon).toBe('Archery');
    expect(of('Quail', 'Falconry')).toBeNull();
    expect(of('Raccoon', 'Trapping')).toBeNull();
  });

  it('makes nothing from other seasons or from hog hunts themselves', () => {
    expect(of('Duck', 'Not Specified')).toBeNull();
    expect(of('Alligator', 'Not Specified')).toBeNull();
    expect(of('Coyote', 'Not Specified')).toBeNull();
    expect(of('Feral Hog', 'Not Specified')).toBeNull();
  });

  it('follows a line that lets hogs be taken, with dogs when it says so', () => {
    const withDogs = of('Coyote', 'Not Specified', { bagLimitNotes: 'Feral hogs may be hunted and taken with dogs.' });
    expect(withDogs).toEqual({ weapon: 'Not Specified', tags: ['Dog Hunting'] });
    const noDogs = of('Coyote', 'Not Specified', { bagLimitNotes: 'Feral hogs may also be taken. No dogs allowed.' });
    expect(noDogs).toEqual({ weapon: 'Not Specified', tags: [] });
    expect(of('Coyote', 'Archery', { sourceText: 'May 16-31. Archery only coyote & hog season.' })?.weapon).toBe(
      'Archery',
    );
  });

  it('keeps specialty tags, dogs and archery-only areas, and drops deer-only tags', () => {
    expect(of('Deer', 'Firearms', { tags: ['Quota', 'Buck Only', 'Sign-in Required', 'Archery Only Area'] })).toEqual({
      weapon: 'Firearms',
      tags: ['Archery Only Area', 'Quota'],
    });
  });
});

describe('hogRuleApplies', () => {
  it('covers WMAs, PFAs, VPAs, parks and National Forest land only', () => {
    expect(hogRuleApplies('WMA', 'Any WMA', rule)).toBe(true);
    expect(hogRuleApplies('State Park', 'Any Park', rule)).toBe(true);
    expect(hogRuleApplies('Federal Land', 'Oconee National Forest (Outside of WMAS)', rule)).toBe(true);
    expect(hogRuleApplies('Federal Land', 'Bond Swamp NWR', rule)).toBe(false);
    expect(hogRuleApplies('Statewide', 'Statewide', rule)).toBe(false);
    expect(hogRuleApplies('County Zone', 'Zone Yellow', rule)).toBe(false);
  });
});

describe('hogStatus', () => {
  const marks = [
    { publicLandId: 1, locationName: '', status: 'yes' as const, note: null },
    { publicLandId: 1, locationName: 'Test WMA (Youth Area)', status: 'no' as const, note: null },
    { publicLandId: 3, locationName: '', status: 'no' as const, note: null },
  ];
  it("takes the section's mark, then the land's, then the evidence", () => {
    expect(hogStatus(1, 'Test WMA', marks, new Set())).toEqual({ status: 'yes', source: 'staff' });
    expect(hogStatus(1, 'test wma (youth area)', marks, new Set())).toEqual({ status: 'no', source: 'staff' });
    expect(hogStatus(2, 'Other WMA', marks, new Set([2]))).toEqual({ status: 'yes', source: 'evidence' });
    expect(hogStatus(3, null, marks, new Set([3]))).toEqual({ status: 'no', source: 'staff' });
    expect(hogStatus(4, null, marks, new Set())).toEqual({ status: 'unknown', source: 'none' });
  });
});

describe('hogRows', () => {
  const yes = () => true;

  it('merges overlapping and touching seasons with the same weapon and tags', () => {
    const rows = hogRows(
      [
        hunt({ id: 1, startDate: '2026-09-12', endDate: '2026-10-09' }),
        hunt({ id: 2, startDate: '2026-10-10', endDate: '2026-10-16', sourcePage: 39 }),
        hunt({ id: 3, startDate: '2026-12-01', endDate: '2026-12-05' }),
        hunt({ id: 4, weaponType: 'Firearms', startDate: '2026-10-17', endDate: '2026-11-01' }),
        hunt({ id: 5, tags: ['Quota'], startDate: '2026-09-15', endDate: '2026-09-16' }),
      ],
      yes,
      rule,
    );
    expect(rows.map((r) => [r.weaponType, r.startDate, r.endDate, r.specifications, r.sourceIds])).toEqual([
      ['Archery', '2026-09-12', '2026-10-16', [], [1, 2]],
      ['Archery', '2026-09-15', '2026-09-16', ['Quota'], [5]],
      ['Firearms', '2026-10-17', '2026-11-01', [], [4]],
      ['Archery', '2026-12-01', '2026-12-05', [], [3]],
    ]);
    const [first] = rows;
    expect(first?.animal).toBe('Feral Hog');
    expect(first?.sourcePage).toBe(39);
    expect(first?.bagLimitNotes).toBe(rule.notes);
    expect(first?.sourceText).toBe(
      'Feral hogs may be taken during: Deer · Archery, 2026-09-12 – 2026-10-09; Deer · Archery, 2026-10-10 – 2026-10-16',
    );
  });

  it('makes one undated row per weapon from undated seasons', () => {
    const rows = hogRows(
      [
        hunt({ id: 1, startDate: null, endDate: null, tags: ['Dates Not Published'] }),
        hunt({ id: 2, startDate: null, endDate: null, tags: ['Dates Not Published'] }),
      ],
      yes,
      rule,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.specifications).toEqual(['Dates Not Published']);
  });

  it('skips places without hogs, without the rule, and hunts without a land', () => {
    const rows = hogRows(
      [
        hunt({ id: 1, publicLandId: 2 }),
        hunt({ id: 2, locationType: 'Federal Land', locationName: 'Bond Swamp NWR' }),
        hunt({ id: 3, publicLandId: null }),
        hunt({ id: 4, locationName: 'Test WMA (Youth Area)' }),
      ],
      (land, name) => land === 1 && name === 'Test WMA',
      rule,
    );
    expect(rows).toEqual([]);
  });

  it('reads the source text of several seasons once each', () => {
    expect(
      hogSourceText([
        { animal: 'Turkey', weaponType: 'Not Specified', startDate: '2027-03-21', endDate: '2027-05-15' },
        { animal: 'Turkey', weaponType: 'Not Specified', startDate: '2027-03-21', endDate: '2027-05-15' },
        { animal: 'Deer', weaponType: 'Archery', startDate: null, endDate: null },
      ]),
    ).toBe(
      'Feral hogs may be taken during: Turkey · Not Specified, 2027-03-21 – 2027-05-15; Deer · Archery, dates not published',
    );
  });
});

/** The committed seed's rows as the rule reads them (lands numbered by name key). */
function seedHunts(season: number): HogSourceHunt[] {
  const file = readFileSync(new URL(`../../seed/hunts-${String(season)}.json`, import.meta.url), 'utf8');
  const { records } = JSON.parse(file) as {
    records: {
      location_type: LocationType;
      location_name: string;
      counties: string[];
      animal: string;
      weapon_type: string;
      start_date: string | null;
      end_date: string | null;
      specifications: string[];
      bag_limit_notes: string;
      source_page: number;
      source_text: string;
      publicLandKey: string | null;
    }[];
  };
  const canonical = new Set<string>(SPECIFICATION_TAGS);
  const lands = new Map<string, number>();
  return records.map((r, i) => {
    let land: number | null = null;
    if (r.publicLandKey !== null) {
      land = lands.get(r.publicLandKey) ?? lands.size + 1;
      lands.set(r.publicLandKey, land);
    }
    return {
      id: i + 1,
      seasonStartYear: season,
      locationType: r.location_type,
      locationName: r.location_name,
      publicLandId: land,
      counties: r.counties,
      animal: r.animal,
      weaponType: r.weapon_type,
      startDate: r.start_date,
      endDate: r.end_date,
      tags: r.specifications.filter((s) => canonical.has(s)),
      bagLimitNotes: r.bag_limit_notes,
      sourcePage: r.source_page,
      sourceText: r.source_text,
    };
  });
}

describe.each([2025, 2026])('the %i booklet', (season) => {
  const hunts = seedHunts(season);
  const evidence = hogEvidence(hunts, rule);
  const lands = new Set(evidence.map((e) => e.publicLandId));
  const rows = hogRows(hunts, (land) => lands.has(land), rule);

  it('finds hog evidence at dozens of lands', () => {
    expect(lands.size).toBeGreaterThan(30);
    expect(evidence.some((e) => e.locationName === 'Alligator Creek WMA' && e.kind === 'text')).toBe(true);
    expect(evidence.some((e) => e.locationName === 'Ossabaw Island WMA' && e.kind === 'hunt')).toBe(true);
  });

  it('makes valid hog rows from their seasons', () => {
    expect(rows.length).toBeGreaterThan(100);
    for (const row of rows) {
      expect(row.startDate === null).toBe(row.endDate === null);
      if (row.startDate === null) {
        expect(row.specifications.some((t) => t === 'State Season' || t === 'Dates Not Published')).toBe(true);
      }
      expect(['Statewide', 'County Zone']).not.toContain(row.locationType);
    }
    const alligator = rows.filter((r) => r.locationName === 'Alligator Creek WMA');
    expect(alligator.map((r) => r.weaponType)).toEqual(expect.arrayContaining(['Archery', 'Turkey Weapons']));
  });

  it('merges seasons into fewer hog rows', () => {
    const sources = rows.reduce((n, r) => n + r.sourceIds.length, 0);
    expect(rows.length).toBeLessThan(sources);
  });
});

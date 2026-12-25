import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HuntInput, SeasonImport, Stores } from '../../../src/domain/stores.js';
import { listAll, memoryStores } from '../../helpers/stores.js';

const hunt = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow', 'Cherokee'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: ['Quota', 'Sign-in Required', 'Quota: 30', 'Days: Wed, Sat'],
  bag_limit_notes: '',
  source_page: 34,
  source_text: '» Q30 Sept. 12-Oct. 16',
  publicLandKey: 'ALLATOONA WMA',
  ...overrides,
});

const season = (records: HuntInput[], seasonStartYear = 2026): SeasonImport => ({
  seasonStartYear,
  sourceFile: 'regs.pdf',
  fileSha256: 'abc',
  llmCalls: 0,
  warnings: [],
  records,
});

describe('SqliteHuntStore.importSeason', () => {
  let stores: Stores;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: ['Green'], counties: ['Bartow'], position: null },
    ]);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('stores rows with lookups, counties, full specification text and a public land link', async () => {
    const summary = await stores.hunts.importSeason(season([hunt()]));
    expect(summary).toEqual({
      importId: 1,
      seasonStartYear: 2026,
      rowsInserted: 1,
      rowsReplaced: 0,
      rowsUpdated: 0,
      rowsKept: 0,
    });

    const [stored] = await listAll(stores);
    expect(stored).toMatchObject({
      animal: 'Deer',
      weapon_type: 'Archery',
      counties: ['Bartow', 'Cherokee'],
      specifications: ['Quota', 'Sign-in Required', 'Quota: 30', 'Days: Wed, Sat'],
    });
    expect(stored?.publicLandId).not.toBeNull();
  });

  it('keeps every id and version on an identical re-import', async () => {
    const records = [hunt(), hunt({ start_date: '2026-11-01', end_date: '2026-11-05', weapon_type: 'Firearms' })];
    await stores.hunts.importSeason(season(records));
    const before = await listAll(stores);
    const again = await stores.hunts.importSeason(season(records));

    expect(again).toMatchObject({ rowsInserted: 0, rowsUpdated: 2, rowsReplaced: 0, rowsKept: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => [h.id, h.version])).toEqual(before.map((h) => [h.id, h.version]));
    expect(stored.every((h) => h.importId === 2)).toBe(true);
  });

  it('updates a changed hunt in place: same id, new values and links, next version', async () => {
    await stores.hunts.importSeason(season([hunt()]));
    const [old] = await listAll(stores);
    await stores.hunts.importSeason(
      season([
        hunt({
          start_date: '2026-09-19',
          end_date: '2026-10-20',
          counties: ['Bartow', 'Paulding'],
          specifications: ['Youth'],
          bag_limit_notes: 'Two deer',
          source_page: 36,
          source_text: 'reprinted',
        }),
      ]),
    );

    const stored = await listAll(stores);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: old?.id,
      importId: 2,
      version: (old?.version ?? 0) + 1,
      start_date: '2026-09-19',
      end_date: '2026-10-20',
      counties: ['Bartow', 'Paulding'],
      specifications: ['Youth'],
      specificationTags: ['Youth'],
      bag_limit_notes: 'Two deer',
      source_page: 36,
      source_text: 'reprinted',
    });
  });

  it('updates an overlapping range and keeps a non-overlapping one', async () => {
    await stores.hunts.importSeason(
      season([hunt(), hunt({ start_date: '2026-12-01', end_date: '2026-12-31', source_text: 'december' })]),
    );
    const [first] = await listAll(stores);
    const summary = await stores.hunts.importSeason(
      season([hunt({ start_date: '2026-10-10', end_date: '2026-10-25' })]),
    );

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 0, rowsInserted: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => [h.start_date, h.end_date])).toEqual([
      ['2026-10-10', '2026-10-25'],
      ['2026-12-01', '2026-12-31'],
    ]);
    expect(stored[0]?.id).toBe(first?.id);
  });

  it('merges ranges the booklet now prints as one: keeps the best overlap, drops the other', async () => {
    await stores.hunts.importSeason(
      season([
        hunt({ start_date: '2026-09-12', end_date: '2026-09-20', source_text: 'short' }),
        hunt({ start_date: '2026-09-21', end_date: '2026-10-16', source_text: 'long' }),
      ]),
    );
    const [, long] = await listAll(stores);
    const summary = await stores.hunts.importSeason(season([hunt()]));

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 1, rowsInserted: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => h.id)).toEqual([long?.id]);
    expect(stored[0]?.source_text).toBe('» Q30 Sept. 12-Oct. 16');
  });

  it('splits a range the booklet now prints as two: the first keeps the id, the second is new', async () => {
    await stores.hunts.importSeason(season([hunt()]));
    const [old] = await listAll(stores);
    const summary = await stores.hunts.importSeason(
      season([
        hunt({ start_date: '2026-09-12', end_date: '2026-09-30' }),
        hunt({ start_date: '2026-10-01', end_date: '2026-10-16' }),
      ]),
    );

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsInserted: 1, rowsReplaced: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => [h.id, h.start_date])).toEqual([
      [old?.id, '2026-09-12'],
      [expect.any(Number), '2026-10-01'],
    ]);
  });

  it('keeps overlapping hunts of one booklet apart: each record updates its own row', async () => {
    const season2 = [hunt(), hunt({ start_date: '2026-10-01', end_date: '2026-10-05', source_text: 'quota' })];
    await stores.hunts.importSeason(season(season2));
    const before = await listAll(stores);
    const summary = await stores.hunts.importSeason(season([...season2].reverse()));

    expect(summary).toMatchObject({ rowsUpdated: 2, rowsReplaced: 0, rowsInserted: 0 });
    const after = await listAll(stores);
    expect(after.map((h) => [h.id, h.source_text])).toEqual(before.map((h) => [h.id, h.source_text]));
  });

  it('treats touching ranges as overlapping (inclusive) but ignores other weapons and animals', async () => {
    await stores.hunts.importSeason(season([hunt(), hunt({ weapon_type: 'Firearms' }), hunt({ animal: 'Bear' })]));
    const summary = await stores.hunts.importSeason(
      season([hunt({ start_date: '2026-10-16', end_date: '2026-10-20' })]),
    );

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsInserted: 0 });
    expect(await listAll(stores)).toHaveLength(3);
  });

  it('lets a record that now names its weapon update the "Not Specified" row (same id, next version)', async () => {
    await stores.hunts.importSeason(season([hunt({ weapon_type: 'Not Specified' })]));
    const [old] = await listAll(stores);
    const summary = await stores.hunts.importSeason(season([hunt({ specifications: ['Archery Only Area'] })]));

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsInserted: 0, rowsReplaced: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => [h.id, h.version, h.weapon_type])).toEqual([
      [old?.id, (old?.version ?? 0) + 1, 'Archery'],
    ]);
  });

  it('lets an archery-only area’s Archery record update a small game row of the default weapon', async () => {
    const rabbit = (weapon: string, specifications: string[] = []): HuntInput =>
      hunt({ animal: 'Rabbit', weapon_type: weapon, specifications });
    await stores.hunts.importSeason(season([rabbit('Small Game Weapons')]));
    const [old] = await listAll(stores);
    const summary = await stores.hunts.importSeason(season([rabbit('Archery', ['Archery Only Area'])]));

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsInserted: 0, rowsReplaced: 0 });
    expect((await listAll(stores)).map((h) => [h.id, h.weapon_type])).toEqual([[old?.id, 'Archery']]);
    // Outside an archery-only area the default weapon is still another weapon.
    const squirrel = (weapon: string): HuntInput => hunt({ animal: 'Squirrel', weapon_type: weapon });
    await stores.hunts.importSeason(season([squirrel('Small Game Weapons')]));
    const again = await stores.hunts.importSeason(season([squirrel('Archery')]));
    expect(again).toMatchObject({ rowsUpdated: 0, rowsInserted: 1 });
  });

  it('keeps a "Not Specified" row for a record that is still Not Specified, before a named weapon takes it', async () => {
    await stores.hunts.importSeason(season([hunt({ weapon_type: 'Not Specified' }), hunt({ weapon_type: 'Archery' })]));
    const before = await listAll(stores);
    const summary = await stores.hunts.importSeason(
      season([hunt({ weapon_type: 'Archery' }), hunt({ weapon_type: 'Not Specified' })]),
    );

    expect(summary).toMatchObject({ rowsUpdated: 2, rowsInserted: 0, rowsReplaced: 0 });
    const after = await listAll(stores);
    expect(after.map((h) => [h.id, h.weapon_type])).toEqual(before.map((h) => [h.id, h.weapon_type]));
  });

  it('folds an archery-only area’s state-season rows of every zone weapon into its one Archery span', async () => {
    const stateSeason = (weapon: string, start: string, end: string): HuntInput =>
      hunt({ weapon_type: weapon, start_date: start, end_date: end, specifications: ['State Season'] });
    await stores.hunts.importSeason(
      season([
        stateSeason('Archery', '2026-09-12', '2027-01-10'),
        stateSeason('Primitive Weapons', '2026-10-10', '2026-10-16'),
        stateSeason('Firearms', '2026-10-17', '2027-01-01'),
        hunt({ weapon_type: 'Firearms', start_date: '2026-11-01', end_date: '2026-11-03', source_text: 'quota' }),
      ]),
    );
    const [archery] = await listAll(stores);
    const summary = await stores.hunts.importSeason(
      season([
        hunt({
          start_date: '2026-09-12',
          end_date: '2027-01-10',
          specifications: ['Archery Only Area', 'State Season'],
        }),
      ]),
    );

    // The printed Firearms hunt isn't a state-season row: it stays.
    expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 2, rowsInserted: 0 });
    const stored = await listAll(stores);
    expect(stored.map((h) => [h.id, h.weapon_type])).toEqual([
      [archery?.id, 'Archery'],
      [expect.any(Number), 'Firearms'],
    ]);
  });

  it('moves rows named after an "Archery & Primitive" label to the area, keeping their ids', async () => {
    const row = (name: string, weapon: string, start: string, end: string, state = true): HuntInput =>
      hunt({
        location_name: name,
        weapon_type: weapon,
        start_date: start,
        end_date: end,
        specifications: state ? ['State Season'] : [],
        source_text: state ? 'State seasons' : 'Oct. 17-Jan. 1',
      });
    for (const label of ['Archery & Primitive', 'Archery & Primitive Weapons']) {
      const area = label.endsWith('Weapons') ? 'Big Dukes Pond WMA' : 'Germany Creek WMA';
      const old = `${area} (${label})`;
      await stores.hunts.importSeason(
        season([
          row(old, 'Firearms', '2026-09-12', '2026-10-09'),
          row(old, 'Firearms', '2026-10-10', '2026-10-16'),
          row(old, 'Firearms', '2026-10-03', '2026-10-04'),
          row(old, 'Firearms', '2026-10-17', '2027-01-10'),
          row(old, 'Firearms', '2026-10-17', '2027-01-01', false),
        ]),
      );
      const before = await listAll(stores, { locationNames: [old] });
      const idOf = (start: string, end: string): number | undefined =>
        before.find((h) => h.start_date === start && h.end_date === end)?.id;
      const records = [
        row(area, 'Archery', '2026-09-12', '2026-10-09'),
        row(area, 'Primitive Weapons', '2026-10-10', '2026-10-16'),
        row(area, 'Firearms', '2026-10-17', '2027-01-01', false),
      ];
      const summary = await stores.hunts.importSeason(season(records));

      // The state's firearms spans, which the area doesn't have, merge into the hunts they overlap.
      expect(summary).toMatchObject({ rowsUpdated: 3, rowsReplaced: 2, rowsInserted: 0 });
      expect(await listAll(stores, { locationNames: [old] })).toEqual([]);
      const after = await listAll(stores, { locationNames: [area] });
      expect(after.map((h) => [h.id, h.weapon_type, h.end_date])).toEqual(
        expect.arrayContaining([
          [idOf('2026-09-12', '2026-10-09'), 'Archery', '2026-10-09'],
          [idOf('2026-10-10', '2026-10-16'), 'Primitive Weapons', '2026-10-16'],
          [idOf('2026-10-17', '2027-01-01'), 'Firearms', '2027-01-01'],
        ]),
      );
      expect(after).toHaveLength(3);
    }
  });

  it("merges the state seasons a label's line doesn't mean into the one it does", async () => {
    const row = (weapon: string, start: string, end: string, state: string | null): HuntInput =>
      hunt({
        location_name: 'Clarks Hill WMA - East',
        weapon_type: weapon,
        start_date: start,
        end_date: end,
        specifications: state === null ? [] : ['State Season'],
        source_text: state === null ? 'Sept. 12-23' : `State season. → Zone Green: GREEN: ${state}`,
      });
    const archery = row('Archery', '2026-09-12', '2026-09-23', null);
    const primitive = row('Primitive Weapons', '2026-10-10', '2026-10-16', 'Primitive Weapons');
    // The state's archery and firearms seasons, once stored as primitive weapons hunts.
    const extra = [
      row('Primitive Weapons', '2026-09-12', '2026-10-09', 'Archery'),
      row('Primitive Weapons', '2026-10-17', '2027-01-10', 'Firearms'),
    ];
    // Other hunts that stay: another year's, and another line's.
    const otherYear = extra.map((r) => ({ ...r, start_date: '2025-10-18', end_date: '2025-10-19' })).slice(0, 1);
    const otherLine = { ...primitive, start_date: '2027-01-01', end_date: '2027-01-03', source_text: 'Jan. 1-3' };
    await stores.hunts.importSeason(season(otherYear, 2025));
    await stores.hunts.importSeason(season([archery, ...extra, primitive, otherLine]));
    const ids = async (): Promise<Map<string, number>> =>
      new Map((await listAll(stores)).map((h) => [`${h.weapon_type} ${h.start_date ?? ''}`, h.id]));
    const before = await ids();

    const summary = await stores.hunts.importSeason(season([archery, primitive, otherLine]));

    expect(summary).toMatchObject({ rowsUpdated: 3, rowsReplaced: 2, rowsInserted: 0 });
    const kept = [
      'Archery 2026-09-12',
      'Primitive Weapons 2025-10-18',
      'Primitive Weapons 2026-10-10',
      'Primitive Weapons 2027-01-01',
    ];
    const after = await ids();
    expect([...after.keys()].sort()).toEqual(kept);
    for (const key of kept) expect(after.get(key)).toBe(before.get(key));
  });

  describe('a line that says archery only, once stored with every state weapon', () => {
    const line = 'DEER: State seasons; archery only. → Zone Green: GREEN:';
    const row = (weapon: string, start: string, end: string, source: string): HuntInput =>
      hunt({
        location_name: 'Walton WMA',
        weapon_type: weapon,
        start_date: start,
        end_date: end,
        specifications: source.includes('→') ? ['State Season'] : [],
        source_text: source,
      });
    const old = [
      row('Archery', '2026-09-12', '2026-10-09', `${line} Archery`),
      row('Primitive Weapons', '2026-10-10', '2026-10-16', `${line} Primitive Weapons`),
      row('Firearms', '2026-10-17', '2027-01-10', `${line} Firearms`),
    ];
    const bow = old.map((r) => ({ ...r, weapon_type: 'Archery' }));
    const byStart = async (): Promise<[string | null, string, number][]> =>
      (await listAll(stores))
        .map((h): [string | null, string, number] => [h.start_date, h.weapon_type, h.id])
        .sort((a, b) => a[2] - b[2]);

    it('turns each hunt into the archery hunt of the same days, keeping its id', async () => {
      await stores.hunts.importSeason(season(old));
      const before = await byStart();
      const summary = await stores.hunts.importSeason(season(bow));
      expect(summary).toMatchObject({ rowsUpdated: 3, rowsReplaced: 0, rowsInserted: 0 });
      expect(await byStart()).toEqual(before.map(([start, , id]) => [start, 'Archery', id]));
    });

    it('merges the old hunts away when the line now gives fewer', async () => {
      await stores.hunts.importSeason(season(old));
      const summary = await stores.hunts.importSeason(season(bow.slice(0, 1)));
      expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 2, rowsInserted: 0 });
    });

    it('leaves a firearms hunt from another line alone', async () => {
      const printed = row('Firearms', '2026-10-17', '2026-10-20', 'Oct. 17-20');
      await stores.hunts.importSeason(season([printed]));
      const summary = await stores.hunts.importSeason(season([...bow, printed]));
      expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 0, rowsInserted: 3 });
      expect((await byStart())[0]).toEqual(['2026-10-17', 'Firearms', 1]);
    });
  });

  it.each([
    ['QUAIL: Sun. & Wed. during state season after Nov. 15.', 'Nov. 15.'],
    ['Sundays, Wednesdays during State Season after Nov. 11', 'Sundays, Wednesdays during State Season after Nov. 11'],
  ])('merges the day once read from a limited season into that season ("%s")', async (line, oldSource) => {
    const quail = (start: string, end: string, source: string, name = 'Flint River WMA'): HuntInput =>
      hunt({
        location_name: name,
        animal: 'Quail',
        weapon_type: 'Small Game Weapons',
        start_date: start,
        end_date: end,
        specifications: source.includes('→') ? ['State Season'] : [],
        source_text: source,
      });
    const limited = quail('2026-11-16', '2027-02-28', `${line} → Statewide: Quail`);
    // Not the same hunt: another day of the area, and a hunt that stores no line.
    const others = [
      quail('2026-11-07', '2026-11-07', 'Nov. 7'),
      quail('2026-11-08', '2026-11-08', ''),
      quail('2026-11-11', '2026-11-11', oldSource, 'Joe Kurz WMA'),
    ];
    await stores.hunts.importSeason(season([quail('2026-11-11', '2026-11-11', oldSource), ...others]));
    const summary = await stores.hunts.importSeason(season([limited, ...others]));
    expect(summary).toMatchObject({ rowsUpdated: 4, rowsReplaced: 0, rowsInserted: 0 });
    const at = await listAll(stores, { locationNames: ['Flint River WMA'] });
    expect(at.map((h) => [h.id, h.start_date]).sort()).toEqual([
      [1, '2026-11-16'],
      [2, '2026-11-07'],
      [3, '2026-11-08'],
    ]);
  });

  it('gives a small game hunt its own weapon where the line says "archery only for deer", keeping its id', async () => {
    const line = 'Sept. 14-Jan. 12. Archery only for deer.';
    const row = (animal: string, weapon: string, source = line): HuntInput =>
      hunt({
        location_name: 'Sparks Cut Off VPA',
        animal,
        weapon_type: weapon,
        specifications: [],
        source_text: source,
      });
    const other = row('Small Game', 'Archery', 'Sept. 14-Jan. 12, archery only');
    await stores.hunts.importSeason(season([row('Deer', 'Archery'), row('Small Game', 'Archery'), other]));
    const summary = await stores.hunts.importSeason(
      season([row('Deer', 'Archery'), row('Small Game', 'Small Game Weapons'), other]),
    );
    expect(summary).toMatchObject({ rowsUpdated: 3, rowsReplaced: 0, rowsInserted: 0 });
    expect((await listAll(stores)).map((h) => [h.id, h.animal, h.weapon_type]).sort()).toEqual([
      [1, 'Deer', 'Archery'],
      [2, 'Small Game', 'Small Game Weapons'],
      [3, 'Small Game', 'Archery'],
    ]);
  });

  it('matches undated rows within the same season only', async () => {
    const undated = hunt({ start_date: null, end_date: null, specifications: ['Dates Not Published'] });
    await stores.hunts.importSeason(season([undated], 2025));
    await stores.hunts.importSeason(season([undated], 2026));
    const summary = await stores.hunts.importSeason(season([undated], 2026));

    expect(summary).toMatchObject({ rowsUpdated: 1, rowsInserted: 0 });
    expect((await listAll(stores)).map((h) => h.seasonStartYear).sort()).toEqual([2025, 2026]);
  });

  it('never lets rows of one import replace each other', async () => {
    const summary = await stores.hunts.importSeason(
      season([hunt({ bag_limit_notes: 'Zone Orange portion' }), hunt({ bag_limit_notes: 'Zone Green portion' })]),
    );
    expect(summary).toMatchObject({ rowsReplaced: 0, rowsUpdated: 0, rowsInserted: 2 });
    expect(await listAll(stores)).toHaveLength(2);
  });

  it('filters by season and location', async () => {
    await stores.hunts.importSeason(season([hunt()], 2025));
    await stores.hunts.importSeason(season([hunt({ location_name: 'Other WMA', publicLandKey: null })], 2026));
    expect(await listAll(stores, { seasonStartYears: [2025] })).toHaveLength(1);
    expect(await listAll(stores, { locationNames: ['Other WMA'] })).toHaveLength(1);
  });
});

describe('SqliteHuntStore.locationSummary', () => {
  let stores: Stores;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: ['Green'], counties: ['Bartow'], position: null },
      { name: 'Bartram Forest WMA', locationType: 'WMA', zones: ['Green'], counties: ['Baldwin'], position: null },
    ]);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('flags lands where a matching hunt is in an archery-only area', async () => {
    await stores.hunts.importSeason(
      season([
        hunt(),
        hunt({
          location_name: 'Bartram Forest WMA',
          publicLandKey: 'BARTRAM FOREST WMA',
          specifications: ['Archery Only Area', 'Sign-in Required'],
        }),
      ]),
    );
    const { lands } = await stores.hunts.locationSummary();
    // Lands in the order they were added: Allatoona, then Bartram Forest.
    const byId = [...lands].sort((a, b) => a.publicLandId - b.publicLandId);
    expect(byId.map((l) => l.archeryOnly)).toEqual([false, true]);
  });
});

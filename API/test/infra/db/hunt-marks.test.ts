import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HuntMarkBodySchema, MAX_MARKS_PER_USER, type MarkView } from '../../../src/domain/marks.js';
import type { HuntInput, SeasonImport, Stores } from '../../../src/domain/stores.js';
import { authApp, inviteVia, type AuthApp } from '../../helpers/auth.js';
import { listAll } from '../../helpers/stores.js';

const hunt = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: [],
  bag_limit_notes: '',
  source_page: 34,
  source_text: 'Sept. 12-Oct. 16',
  publicLandKey: null,
  ...overrides,
});

const season = (records: HuntInput[]): SeasonImport => ({
  seasonStartYear: 2026,
  sourceFile: 'regs.pdf',
  fileSha256: 'abc',
  llmCalls: 0,
  warnings: [],
  records,
});

const actor = { userId: null, label: 'test', requestId: null };

describe('SqliteHuntMarkStore', () => {
  let ctx: AuthApp;
  let stores: Stores;
  let ann: string;
  let bob: string;
  let ids: number[];

  beforeEach(async () => {
    ctx = authApp();
    stores = ctx.stores;
    ann = (await inviteVia(ctx.auth, 'ann@example.org', 'user')).userId;
    bob = (await inviteVia(ctx.auth, 'bob@example.org', 'user')).userId;
    await stores.hunts.importSeason(
      season([hunt(), hunt({ animal: 'Bear', start_date: '2026-10-01', end_date: '2026-10-05' })]),
    );
    ids = (await listAll(stores)).map((h) => h.id);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('sets, replaces and clears a mark, with the hunt’s place, animal and weapon', async () => {
    const [deer = 0] = ids;
    expect(await stores.marks.set(ann, deer, 'interested')).toMatchObject({
      huntId: deer,
      status: 'interested',
      seasonStartYear: 2026,
      locationName: 'Allatoona WMA',
      animal: 'Deer',
      weaponType: 'Archery',
      publicLandId: null,
    });
    await stores.marks.set(ann, deer, 'going');
    expect((await stores.marks.list(ann)).map((m) => [m.huntId, m.status])).toEqual([[deer, 'going']]);
    expect(await stores.marks.list(bob)).toEqual([]);

    await stores.marks.clear(ann, deer);
    await stores.marks.clear(ann, deer);
    expect(await stores.marks.list(ann)).toEqual([]);
  });

  it('refuses an unknown hunt', async () => {
    await expect(stores.marks.set(ann, 99_999, 'going')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps the "My marks" choice per user, in order, the default until set', async () => {
    expect(await stores.marks.getShowMarks(ann)).toEqual(['none', 'interested', 'going']);
    await stores.marks.setShowMarks(ann, ['going']);
    await stores.marks.setShowMarks(ann, ['ignored', 'none']);
    expect(await stores.marks.getShowMarks(ann)).toEqual(['none', 'ignored']);
    expect(await stores.marks.getShowMarks(bob)).toEqual(['none', 'interested', 'going']);
    await stores.marks.setShowMarks(ann, ['going', 'interested', 'none']);
    expect(await stores.marks.getShowMarks(ann)).toEqual(['none', 'interested', 'going']);
  });

  it('filters searches by one user’s marks', async () => {
    await stores.hunts.importSeason(
      season([hunt({ animal: 'Turkey', start_date: '2026-11-01', end_date: '2026-11-05' })]),
    );
    const all = await listAll(stores);
    const idOf = (animal: string) => all.find((h) => h.animal === animal)?.id ?? 0;
    await stores.marks.set(ann, idOf('Deer'), 'interested');
    await stores.marks.set(ann, idOf('Bear'), 'going');
    await stores.marks.set(ann, idOf('Turkey'), 'ignored');
    await stores.marks.set(bob, idOf('Deer'), 'going');
    const huntsOf = async (userId: string, show: MarkView[]) =>
      (await listAll(stores, { markedBy: { userId, show } })).map((h) => h.animal).sort();

    expect(await huntsOf(ann, ['going'])).toEqual(['Bear']);
    expect(await huntsOf(ann, ['interested'])).toEqual(['Deer']);
    expect(await huntsOf(ann, ['interested', 'going'])).toEqual(['Bear', 'Deer']);
    expect(await huntsOf(ann, ['ignored'])).toEqual(['Turkey']);
    // The default hides only Ignored hunts; with every kind ticked, nothing is hidden.
    expect(await huntsOf(ann, ['none', 'interested', 'going'])).toEqual(['Bear', 'Deer']);
    expect(await huntsOf(ann, ['none', 'interested', 'going', 'ignored'])).toEqual(['Bear', 'Deer', 'Turkey']);
    expect(await huntsOf(ann, ['none', 'ignored'])).toEqual(['Turkey']);
    expect(await huntsOf(bob, ['interested'])).toEqual([]);
    expect(await huntsOf(bob, ['none', 'interested'])).toEqual(['Bear', 'Turkey']);
  });

  it('ignores a whole hunt: its days go, and no days may be given', async () => {
    const [deer = 0] = ids; // Sep 12 – Oct 16
    await stores.marks.set(ann, deer, 'going', [
      { from: '2026-10-03', to: '2026-10-06' },
      { from: '2026-10-10', to: '2026-10-11' },
    ]);
    expect(await stores.marks.set(ann, deer, 'ignored')).toMatchObject({ status: 'ignored', days: null });
    // Even when days are passed straight to the store, an Ignored mark keeps none.
    await stores.marks.set(ann, deer, 'going', [{ from: '2026-10-03', to: '2026-10-06' }]);
    expect(await stores.marks.set(ann, deer, 'ignored', [{ from: '2026-10-03', to: '2026-10-06' }])).toMatchObject({
      status: 'ignored',
      days: null,
    });
    expect(
      HuntMarkBodySchema.safeParse({ status: 'ignored', days: [{ from: '2026-10-03', to: '2026-10-06' }] }).success,
    ).toBe(false);
    expect(HuntMarkBodySchema.safeParse({ status: 'ignored', days: null }).success).toBe(true);
  });

  it('goes with a deleted hunt', async () => {
    const [deer = 0] = ids;
    await stores.marks.set(ann, deer, 'going');
    await stores.hunts.deleteHunt(deer, 1, actor);
    expect(await stores.marks.list(ann)).toEqual([]);
  });

  it('survives a re-import (the hunt keeps its id)', async () => {
    const [deer = 0] = ids;
    await stores.marks.set(ann, deer, 'going');
    await stores.hunts.importSeason(season([hunt({ source_text: 'reprinted' })]));
    expect((await stores.marks.list(ann)).map((m) => m.huntId)).toEqual([deer]);
  });

  it('moves marks when a re-import merges hunts: going wins, then interested, then the newer mark', async () => {
    const carol = (await inviteVia(ctx.auth, 'carol@example.org', 'user')).userId;
    const dan = (await inviteVia(ctx.auth, 'dan@example.org', 'user')).userId;
    await stores.hunts.importSeason(
      season([
        hunt({ start_date: '2026-11-01', end_date: '2026-11-05', source_text: 'short' }),
        hunt({ start_date: '2026-11-06', end_date: '2026-11-30', source_text: 'long' }),
      ]),
    );
    const all = await listAll(stores);
    const short = all.find((h) => h.source_text === 'short')?.id ?? 0;
    const long = all.find((h) => h.source_text === 'long')?.id ?? 0;
    await stores.marks.set(ann, short, 'going');
    await stores.marks.set(ann, long, 'interested');
    await stores.marks.set(bob, short, 'interested');
    await stores.marks.set(carol, long, 'interested');
    await stores.marks.set(carol, short, 'interested');
    // Dan ignored the kept hunt last: a plan on the absorbed one still wins.
    await stores.marks.set(dan, short, 'interested');
    await stores.marks.set(dan, long, 'ignored');

    // One record now covers both: the longer overlap keeps its id, the other is absorbed.
    await stores.hunts.importSeason(season([hunt(), hunt({ start_date: '2026-11-01', end_date: '2026-11-30' })]));
    expect((await listAll(stores)).some((h) => h.id === short)).toBe(false);
    const statusOn = async (userId: string) => (await stores.marks.list(userId)).map((m) => [m.huntId, m.status]);
    expect(await statusOn(ann)).toEqual([[long, 'going']]);
    expect(await statusOn(bob)).toEqual([[long, 'interested']]);
    expect(await statusOn(carol)).toEqual([[long, 'interested']]);
    expect(await statusOn(dan)).toEqual([[long, 'interested']]);
  });

  describe('a hunt its printed line no longer gives, with none to merge into', () => {
    const line = 'State Seasons → Statewide:';
    const smallGame = (animal: string, overrides: Partial<HuntInput> = {}): HuntInput =>
      hunt({
        location_name: 'Elmodel WMA',
        animal,
        weapon_type: 'Small Game Weapons',
        start_date: '2026-12-01',
        end_date: '2027-02-28',
        specifications: ['State Season'],
        source_text: `${line} ${animal}`,
        ...overrides,
      });
    const before = [smallGame('Squirrel'), smallGame('Fox'), smallGame('Bobcat')];
    const at = async (name = 'Elmodel WMA'): Promise<[string, number][]> =>
      (await listAll(stores, { locationNames: [name] })).map((h) => [h.animal, h.id]);

    it('goes, but stays with a warning for staff while a user has it', async () => {
      await stores.hunts.importSeason(season(before));
      const fox = (await at()).find(([animal]) => animal === 'Fox')?.[1] ?? 0;
      await stores.marks.set(ann, fox, 'interested');

      const summary = await stores.hunts.importSeason(season([smallGame('Squirrel')]));
      expect(summary).toMatchObject({ rowsUpdated: 1, rowsReplaced: 1, rowsInserted: 0 });
      expect((await at()).map(([animal]) => animal).sort()).toEqual(['Fox', 'Squirrel']);
      expect((await stores.marks.list(ann)).map((m) => m.huntId)).toEqual([fox]);
      const run = await stores.hunts.getImport(summary.importId);
      expect(run?.warnings).toEqual([expect.stringContaining(`hunt #${String(fox)} (Elmodel WMA, Fox)`)]);

      // Nobody has it any more: the next import takes it out.
      await stores.marks.clear(ann, fox);
      await stores.hunts.importSeason(season([smallGame('Squirrel')]));
      expect((await at()).map(([animal]) => animal)).toEqual(['Squirrel']);
    });

    it('stays while a trip plans it, marked or not', async () => {
      await stores.hunts.importSeason(season(before));
      const fox = (await at()).find(([animal]) => animal === 'Fox')?.[1] ?? 0;
      const trip = { name: 'Foxes', from: '2026-12-05', to: '2026-12-06', invite: [], note: '' };
      await stores.trips.create(ann, { ...trip, hunts: [{ huntId: fox }] }, '2026-11-01');
      await stores.marks.clear(ann, fox);
      await stores.hunts.importSeason(season([smallGame('Squirrel')]));
      expect((await at()).map(([animal]) => animal).sort()).toEqual(['Fox', 'Squirrel']);
    });

    it('stays when the import did not read its line there, or staff own it', async () => {
      const others = [
        smallGame('Quail', { source_text: 'Dec. 5, 19' }),
        smallGame('Fox', { location_name: 'Silver Lake WMA' }),
        smallGame('Rabbit', { source_text: 'SMALL GAME: State seasons except … → Statewide: Rabbit' }),
      ];
      await stores.hunts.importSeason(season([...before, ...others]));
      const edited = (await listAll(stores)).find((h) => h.animal === 'Bobcat');
      if (!edited) throw new Error('no bobcat hunt');
      const { publicLandId, ...values } = edited;
      await stores.hunts.updateHunt(
        edited.id,
        { ...values, publicLandId, bag_limit_notes: 'Checked' },
        edited.version,
        actor,
      );
      await stores.hunts.importSeason(season([smallGame('Squirrel')]));
      expect((await at()).map(([animal]) => animal).sort()).toEqual(['Bobcat', 'Quail', 'Rabbit', 'Squirrel']);
      expect((await at('Silver Lake WMA')).map(([animal]) => animal)).toEqual(['Fox']);
    });

    it('moves to the part of the area that keeps the season, with its marks (quail in the national forest)', async () => {
      const inForest = (animal: string, part = '', overrides: Partial<HuntInput> = {}): HuntInput =>
        smallGame(animal, { location_name: `Forest (Outside of WMAS)${part}`, ...overrides });
      const west = inForest('Quail', ' (West of I-75)', {
        start_date: '2027-01-01',
        end_date: '2027-01-31',
        specifications: [],
        source_text: 'Jan. 1-31',
      });
      await stores.hunts.importSeason(season([inForest('Squirrel'), inForest('Quail'), west]));
      const quail = (await at('Forest (Outside of WMAS)')).find(([animal]) => animal === 'Quail')?.[1] ?? 0;
      const westId = (await at(west.location_name))[0]?.[1];
      await stores.marks.set(ann, quail, 'going');

      const east = inForest('Quail', ' (East of I-75)');
      const after = await stores.hunts.importSeason(season([inForest('Squirrel'), east, west]));
      expect(after).toMatchObject({ rowsUpdated: 3, rowsReplaced: 0, rowsInserted: 0 });
      expect(await at(east.location_name)).toEqual([['Quail', quail]]);
      expect(await at(west.location_name)).toEqual([['Quail', westId]]);
      expect((await at('Forest (Outside of WMAS)')).map(([animal]) => animal)).toEqual(['Squirrel']);
      expect((await stores.marks.list(ann)).map((m) => m.huntId)).toEqual([quail]);

      // An import that gives the whole area's season too keeps that row where it is.
      await stores.hunts.importSeason(season([inForest('Rabbit')]));
      const rabbit = await at('Forest (Outside of WMAS)');
      await stores.hunts.importSeason(season([inForest('Rabbit', ' (East of I-75)'), inForest('Rabbit')]));
      expect(await at('Forest (Outside of WMAS)')).toEqual(rabbit.filter(([animal]) => animal === 'Rabbit'));
    });
  });

  it('keeps the days a mark covers, inside the hunt’s own dates', async () => {
    const [deer = 0] = ids; // Sep 12 – Oct 16
    const days = [{ from: '2026-10-03', to: '2026-10-06' }];
    expect(await stores.marks.set(ann, deer, 'interested', days)).toMatchObject({ status: 'interested', days });
    // A status change alone keeps the days; null clears them.
    expect(await stores.marks.set(ann, deer, 'going')).toMatchObject({ status: 'going', days });
    expect(await stores.marks.set(ann, deer, 'going', null)).toMatchObject({ days: null });

    await expect(
      stores.marks.set(ann, deer, 'going', [{ from: '2026-09-01', to: '2026-09-20' }]),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await stores.hunts.importSeason(season([hunt({ location_name: 'Undated WMA', start_date: null, end_date: null })]));
    const undated = (await listAll(stores)).find((h) => h.location_name === 'Undated WMA')?.id ?? 0;
    await expect(stores.marks.set(ann, undated, 'going', days)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('keeps several batches of days, merged, and returns the hunt’s dates', async () => {
    const [deer = 0] = ids; // Sep 12 – Oct 16
    const mark = await stores.marks.set(ann, deer, 'going', [
      { from: '2026-09-26', to: '2026-09-27' },
      { from: '2026-09-12', to: '2026-09-16' },
      { from: '2026-09-17', to: '2026-09-17' }, // touches the first five days
      { from: '2026-09-19', to: '2026-09-20' },
      { from: '2026-09-19', to: '2026-09-19' }, // inside the weekend
    ]);
    expect(mark).toMatchObject({
      days: [
        { from: '2026-09-12', to: '2026-09-17' },
        { from: '2026-09-19', to: '2026-09-20' },
        { from: '2026-09-26', to: '2026-09-27' },
      ],
      startDate: '2026-09-12',
      endDate: '2026-10-16',
    });
    // Every day of the hunt is the whole hunt.
    const whole = await stores.marks.set(ann, deer, 'going', [
      { from: '2026-09-12', to: '2026-09-30' },
      { from: '2026-10-01', to: '2026-10-16' },
    ]);
    expect(whole.days).toBeNull();
    // One range outside the hunt refuses the lot.
    await expect(
      stores.marks.set(ann, deer, 'going', [
        { from: '2026-09-12', to: '2026-09-13' },
        { from: '2026-10-17', to: '2026-10-18' },
      ]),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('reads ranges that no longer fit the hunt as left out, and moves fitting days with merged marks', async () => {
    const [deer = 0] = ids; // Sep 12 – Oct 16
    const carol = (await inviteVia(ctx.auth, 'carol@example.org', 'user')).userId;
    await stores.marks.set(ann, deer, 'going', [{ from: '2026-10-10', to: '2026-10-16' }]);
    await stores.marks.set(bob, deer, 'going', [{ from: '2026-09-12', to: '2026-09-14' }]);
    await stores.marks.set(carol, deer, 'going', [
      { from: '2026-09-12', to: '2026-09-13' },
      { from: '2026-10-10', to: '2026-10-16' },
    ]);
    // The booklet now ends the hunt on Oct 12: Ann's days no longer fit, Bob's still do, Carol keeps her first batch.
    await stores.hunts.importSeason(season([hunt({ end_date: '2026-10-12' })]));
    const byUser = async (userId: string) => (await stores.marks.list(userId)).map((m) => [m.huntId, m.days]);
    expect(await byUser(ann)).toEqual([[deer, null]]);
    expect(await byUser(bob)).toEqual([[deer, [{ from: '2026-09-12', to: '2026-09-14' }]]]);
    expect(await byUser(carol)).toEqual([[deer, [{ from: '2026-09-12', to: '2026-09-13' }]]]);
  });

  // Slow on purpose: it really stores the maximum number of marks.
  it('caps the marks one user keeps', async () => {
    const records = Array.from({ length: MAX_MARKS_PER_USER + 1 }, (_, i) =>
      hunt({ location_name: `Area ${String(i)}`, start_date: null, end_date: null, specifications: [] }),
    );
    await stores.hunts.importSeason(season(records));
    const many = (await listAll(stores)).filter((h) => h.location_name.startsWith('Area ')).map((h) => h.id);
    for (const id of many.slice(0, MAX_MARKS_PER_USER)) await stores.marks.set(ann, id, 'interested');
    await expect(stores.marks.set(ann, many[MAX_MARKS_PER_USER] ?? 0, 'going')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // Changing an existing mark is still allowed at the cap.
    await stores.marks.set(ann, many[0] ?? 0, 'going');
  }, 60_000);
});

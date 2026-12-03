import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditActor, HuntChange, HuntInput, SeasonImport, Stores } from '../../../src/domain/stores.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: 'r1' };

const booklet = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: ['Quota', 'Quota: 30'],
  bag_limit_notes: '',
  source_page: 34,
  source_text: 'Sept. 12-Oct. 16',
  publicLandKey: 'ALLATOONA WMA',
  ...overrides,
});

const season = (records: HuntInput[]): SeasonImport => ({
  seasonStartYear: 2026,
  sourceFile: 'regs.pdf',
  fileSha256: 'abc',
  llmCalls: 0,
  warnings: ['from the parser'],
  records,
});

/** A stored hunt's editable fields with some of them changed. */
async function changed(stores: Stores, id: number, overrides: Partial<HuntChange>): Promise<HuntChange> {
  const h = await stores.hunts.getHunt(id);
  if (!h) throw new Error('missing hunt');
  return {
    location_type: h.location_type,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specifications,
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
    publicLandId: h.publicLandId,
    ...overrides,
  };
}

describe('staff hunt edits', () => {
  let stores: Stores;
  let id: number;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 34.2, lon: -84.7 } },
    ]);
    await stores.hunts.importSeason(season([booklet()]));
    const { hunts } = await stores.hunts.searchHunts();
    id = hunts[0]?.id ?? 0;
  });
  afterEach(async () => {
    await stores.close();
  });

  it('marks an edited row as manual, keeps the booklet version and audits the change', async () => {
    const updated = await stores.hunts.updateHunt(
      id,
      await changed(stores, id, { end_date: '2026-10-20', counties: ['Cherokee'] }),
      1,
      actor,
    );
    expect(updated).toMatchObject({
      origin: 'manual',
      version: 2,
      end_date: '2026-10-20',
      counties: ['Cherokee'],
      editedBy: 'staff@example.org',
      revertible: true,
      specificationTags: ['Quota'],
    });

    const { entries } = await stores.audit.list({ entity: 'hunt', entityId: String(id) });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'hunt.update', actorUserId: 'u1', requestId: 'r1' });
    expect(entries[0]?.before).toMatchObject({ end_date: '2026-10-16', version: 1 });
    expect(entries[0]?.after).toMatchObject({ end_date: '2026-10-20', version: 2 });
  });

  it('refuses an edit based on a stale version, changing nothing', async () => {
    await stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'first' }), 1, actor);
    await expect(
      stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'second' }), 1, actor),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await stores.hunts.getHunt(id))?.bag_limit_notes).toBe('first');
    expect((await stores.audit.list()).total).toBe(1);
  });

  it('rejects an unknown public land', async () => {
    await expect(
      stores.hunts.updateHunt(id, await changed(stores, id, { publicLandId: 999 }), 1, actor),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('reverts to the booklet version', async () => {
    await stores.hunts.updateHunt(id, await changed(stores, id, { end_date: '2026-10-20' }), 1, actor);
    await stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'again' }), 2, actor);
    const reverted = await stores.hunts.revertHunt(id, 3, actor);
    expect(reverted).toMatchObject({
      origin: 'import',
      version: 4,
      end_date: '2026-10-16',
      bag_limit_notes: '',
      revertible: false,
      editedBy: null,
    });
    await expect(stores.hunts.revertHunt(id, 4, actor)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('adds hunts by hand to an imported season only', async () => {
    const change = await changed(stores, id, { animal: 'Feral Hog', location_name: 'Allatoona WMA (North)' });
    const created = await stores.hunts.createHunt(2026, change, actor);
    expect(created).toMatchObject({ origin: 'manual', version: 1, animal: 'Feral Hog', revertible: false });
    await expect(stores.hunts.createHunt(2031, change, actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('deletes with the current version only', async () => {
    await expect(stores.hunts.deleteHunt(id, 7, actor)).rejects.toMatchObject({ code: 'CONFLICT' });
    await stores.hunts.deleteHunt(id, 1, actor);
    expect(await stores.hunts.getHunt(id)).toBeNull();
    await expect(stores.hunts.deleteHunt(id, 1, actor)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('filters by origin and by text', async () => {
    await stores.hunts.createHunt(
      2026,
      await changed(stores, id, { animal: 'Bear', bag_limit_notes: 'Check 50% of stations' }),
      actor,
    );
    expect((await stores.hunts.searchHunts({ origins: ['manual'] })).total).toBe(1);
    expect((await stores.hunts.searchHunts({ origins: ['import'] })).total).toBe(1);
    expect((await stores.hunts.searchHunts({ text: '50%' })).hunts.map((h) => h.animal)).toEqual(['Bear']);
    expect((await stores.hunts.searchHunts({ text: 'allatoona' })).total).toBe(2);
  });

  it('counts staff rows per season', async () => {
    await stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'x' }), 1, actor);
    expect(await stores.hunts.seasonStats()).toEqual([{ seasonStartYear: 2026, hunts: 1, manual: 1 }]);
  });
});

describe('re-importing a season with staff rows', () => {
  let stores: Stores;
  let id: number;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await stores.hunts.importSeason(season([booklet(), booklet({ animal: 'Bear' })]));
    const { hunts } = await stores.hunts.searchHunts({ animals: ['Deer'] });
    id = hunts[0]?.id ?? 0;
  });
  afterEach(async () => {
    await stores.close();
  });

  it('keeps an edited row, skips the booklet row it covers and warns', async () => {
    await stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'Corrected' }), 1, actor);

    const summary = await stores.hunts.importSeason(season([booklet(), booklet({ animal: 'Bear' })]));
    expect(summary).toMatchObject({ rowsInserted: 1, rowsReplaced: 1, rowsKept: 1 });

    const deer = (await stores.hunts.searchHunts({ animals: ['Deer'] })).hunts;
    expect(deer).toHaveLength(1);
    expect(deer[0]).toMatchObject({ id, origin: 'manual', bag_limit_notes: 'Corrected' });

    const [latest] = await stores.hunts.listImports();
    expect(latest?.warnings[0]).toBe('from the parser');
    expect(latest?.warnings[1]).toMatch(/Kept staff-edited hunt #\d+ \(Allatoona WMA, Deer, Archery\)/);
  });

  it('recognises the booklet row by the values it was edited from, and reverts to the newest one', async () => {
    // A booklet typo fixed by hand: the dates no longer overlap the booklet's.
    await stores.hunts.updateHunt(
      id,
      await changed(stores, id, { start_date: '2026-11-01', end_date: '2026-11-30' }),
      1,
      actor,
    );
    const summary = await stores.hunts.importSeason(
      season([booklet({ source_text: 'reprinted' }), booklet({ animal: 'Bear' })]),
    );
    expect(summary.rowsKept).toBe(1);
    expect((await stores.hunts.searchHunts({ animals: ['Deer'] })).total).toBe(1);

    const reverted = await stores.hunts.revertHunt(id, 2, actor);
    expect(reverted).toMatchObject({ start_date: '2026-09-12', source_text: 'reprinted', origin: 'import' });
  });

  it('keeps staff rows when the season is exported and replayed (seed files)', async () => {
    await stores.hunts.updateHunt(id, await changed(stores, id, { bag_limit_notes: 'Corrected' }), 1, actor);
    const exported = await stores.hunts.exportSeason(2026);
    expect(exported.records.filter((r) => r.origin === 'manual')).toHaveLength(1);
    expect(exported.records.filter((r) => r.origin === undefined)).toHaveLength(1);

    const fresh = memoryStores();
    await fresh.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await fresh.hunts.importSeason(exported);
    expect((await fresh.hunts.searchHunts({ origins: ['manual'] })).hunts[0]?.bag_limit_notes).toBe('Corrected');
    await fresh.close();
  });
});

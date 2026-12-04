import { beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { NotFoundError } from '../../src/domain/errors.js';
import type { HarvestSourceRow } from '../../src/domain/harvest.js';
import type { AuditActor, HuntInput, Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { importHarvestStats, relinkHarvestStats } from '../../src/services/harvest-stats.js';
import { memoryStores } from '../helpers/stores.js';

const ACTOR: AuditActor = { userId: null, label: 'test', requestId: null };

const hunt = (over: Partial<HuntInput>): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Berry College WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: null,
  end_date: null,
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'BERRY COLLEGE WMA',
  ...over,
});

/** Labelled hunts of the 2025 season (the label is kept in source_text). */
const HUNTS: Record<string, Partial<HuntInput>> = {
  deerFirearms: { start_date: '2025-10-29', end_date: '2025-11-01', specifications: ['Bonus'] },
  bearFirearms: { animal: 'Bear', start_date: '2025-10-29', end_date: '2025-11-01' },
  deerFirearmsYouth: { start_date: '2025-11-22', end_date: '2025-11-23', specifications: ['Youth'] },
  deerFirearmsGeneral: { start_date: '2025-11-22', end_date: '2025-11-23' },
  deerFirearmsDec: { start_date: '2025-12-03', end_date: '2025-12-06' },
  deerArcheryEarly: { weapon_type: 'Archery', start_date: '2025-09-13', end_date: '2025-10-28' },
  deerArcheryLate: { weapon_type: 'Archery', start_date: '2025-11-02', end_date: '2025-11-14' },
  deerArcherySpecialty: {
    weapon_type: 'Archery',
    start_date: '2026-01-03',
    end_date: '2026-01-04',
    specifications: ['Specialty'],
  },
  // A sub-area listed under its own name but linked to the same land.
  subAreaPrimitive: {
    location_name: 'Berry College WMA (Sub Area)',
    weapon_type: 'Primitive Weapons',
    start_date: '2025-10-18',
    end_date: '2025-10-24',
  },
  // A place with no public-land row, and a booklet weapon the summaries call "Firearms".
  parkShotgun: {
    location_type: 'State Park',
    location_name: 'Otting Tract WMA',
    publicLandKey: null,
    weapon_type: 'Shotgun Only',
    start_date: '2025-11-27',
    end_date: '2025-11-30',
  },
};

const row = (objectId: number, wmaName: string, huntLabel: string, counts: Partial<HarvestSourceRow> = {}) => ({
  objectId,
  wmaName,
  hunt: huntLabel,
  numHunters: 100,
  numBucks: 7,
  numDoes: 3,
  totalDeer: 10,
  totalBears: 1,
  ...counts,
});

const ROWS: HarvestSourceRow[] = [
  row(1, 'Berry College WMA', 'Deer/Bear Firearms Bonus Either Sex Last Day Oct 29-Nov 01 1000', {
    numHunters: 461,
    numBucks: 77,
    numDoes: 8,
    totalDeer: 85,
    totalBears: 0,
  }),
  row(2, 'Berry College WMA', 'Deer Youth Firearms Either Sex Nov 22-Nov 23'),
  row(3, 'Berry College WMA', 'Deer Firearms Either Sex Dec 02-Dec 05'), // a day off: overlap
  row(4, 'Berry College WMA', 'Deer Archery Either Sex'), // whole archery season
  row(5, 'Berry College WMA', 'Deer Specialty Archery Either Sex Jan 03-Jan 04'),
  row(6, 'Berry College WMA', 'Deer Primitive Weapons Either Sex Oct 18-Oct 24'),
  row(7, 'Otting WMA', 'Deer Mobility Impaired Firearms Either Sex Nov 27-Nov 30'),
  row(8, 'Johns Mountain WMA', 'Deer Firearms Either Sex Nov 01-Nov 02'),
  row(9, 'Berry College WMA', 'Feral Hogs Firearms Oct 01-Oct 03'),
  row(10, 'Berry College WMA', 'Deer Firearms Either Sex Feb 20-Feb 21'), // no such hunt
  row(11, 'Berry College WMA', '10/2/2020-10/4/2020'),
];

const source = (rows: HarvestSourceRow[]) => ({ fetchSeason: () => Promise.resolve(rows) });

describe('importHarvestStats', () => {
  let stores: Stores;
  let ids: Map<string, number>;

  const seed = async (): Promise<Map<string, number>> => {
    const labels = Object.keys(HUNTS);
    await stores.hunts.importSeason({
      seasonStartYear: 2025,
      sourceFile: '2025.pdf',
      fileSha256: String(Math.random()),
      llmCalls: 0,
      warnings: [],
      records: labels.map((label) => hunt({ ...HUNTS[label], source_text: label })),
    });
    const { hunts } = await stores.hunts.searchHunts({}, { limit: 1000 });
    return new Map(hunts.map((h) => [h.source_text, h.id]));
  };
  const run = (rows = ROWS) =>
    importHarvestStats(
      2025,
      { source: source(rows), stores, profile: georgiaProfile, logger: createLogger('error') },
      ACTOR,
    );
  const huntsOf = async (sourceHunt: string, animal = 'Deer'): Promise<string[]> => {
    const stat = (await stores.harvestStats.list({ seasonStartYears: [2025] })).find(
      (s) => s.sourceHunt === sourceHunt && s.animal === animal,
    );
    const names = new Map([...ids].map(([label, id]) => [id, label]));
    return (stat?.huntIds ?? []).map((id) => names.get(id) ?? String(id)).sort();
  };

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Berry College WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    ids = await seed();
  });

  it('stores one statistic per animal, with bucks and does for deer only', async () => {
    const summary = await run();
    const label = 'Deer/Bear Firearms Bonus Either Sex Last Day Oct 29-Nov 01 1000';
    const stats = (await stores.harvestStats.list()).filter((s) => s.sourceHunt === label);
    expect(stats.map((s) => [s.animal, s.hunterNumber, s.harvestedMale, s.harvestedFemale, s.harvestedTotal])).toEqual([
      ['Bear', 461, null, null, 0],
      ['Deer', 461, 77, 8, 85],
    ]);
    expect(stats[0]?.publicLandName).toBe('Berry College WMA');
    expect(summary).toMatchObject({ rowsFetched: 11, rowsSkipped: 1, statsStored: 9 });
  });

  it('links statistics to hunts by dates, tags, sub-areas and compatible weapons', async () => {
    await run();
    expect(await huntsOf('Deer/Bear Firearms Bonus Either Sex Last Day Oct 29-Nov 01 1000')).toEqual(['deerFirearms']);
    expect(await huntsOf('Deer/Bear Firearms Bonus Either Sex Last Day Oct 29-Nov 01 1000', 'Bear')).toEqual([
      'bearFirearms',
    ]);
    // Same dates: the youth hunt wins on its tag.
    expect(await huntsOf('Deer Youth Firearms Either Sex Nov 22-Nov 23')).toEqual(['deerFirearmsYouth']);
    expect(await huntsOf('Deer Firearms Either Sex Dec 02-Dec 05')).toEqual(['deerFirearmsDec']);
    // Undated: every archery hunt a dated statistic hasn't taken.
    expect(await huntsOf('Deer Archery Either Sex')).toEqual(['deerArcheryEarly', 'deerArcheryLate']);
    expect(await huntsOf('Deer Specialty Archery Either Sex Jan 03-Jan 04')).toEqual(['deerArcherySpecialty']);
    expect(await huntsOf('Deer Primitive Weapons Either Sex Oct 18-Oct 24')).toEqual(['subAreaPrimitive']);
    expect(await huntsOf('Deer Mobility Impaired Firearms Either Sex Nov 27-Nov 30')).toEqual(['parkShotgun']);
  });

  it('reports what it could not match', async () => {
    const summary = await run();
    expect(summary.unmatchedWmas).toEqual(['Johns Mountain WMA']);
    expect(summary.unparsedLabels).toEqual([{ sourceName: 'Berry College WMA', hunt: '10/2/2020-10/4/2020' }]);
    expect(summary.unlinkedStats).toEqual([
      { place: 'Berry College WMA', hunt: 'Deer: Deer Firearms Either Sex Feb 20-Feb 21' },
    ]);
    expect(summary.fuzzyWmas).toEqual([{ sourceName: 'Otting WMA', matchedName: 'Otting Tract WMA', method: 'loose' }]);
    expect(summary).toMatchObject({ statsLinked: 8 });
  });

  it('replaces the season on a second import and records it in the audit log', async () => {
    await run();
    await run(ROWS.slice(0, 2));
    expect(await stores.harvestStats.list({ seasonStartYears: [2025] })).toHaveLength(3);
    const audit = await stores.audit.list({ entity: 'harvest' });
    expect(audit.total).toBe(2);
    expect(audit.entries[0]).toMatchObject({ action: 'harvest.import', entityId: '2025', before: { stats: 9 } });
  });

  it('keeps the stored season when the source has nothing', async () => {
    await run();
    await expect(run([])).rejects.toBeInstanceOf(NotFoundError);
    expect(await stores.harvestStats.list()).toHaveLength(9);
  });

  it('keeps its links when the season is re-imported (hunt ids stay), and relinking agrees', async () => {
    await run();
    // Same booklet rows again: they update the old ones in place.
    const before = ids;
    ids = await seed();
    expect(ids).toEqual(before);
    expect(await huntsOf('Deer Youth Firearms Either Sex Nov 22-Nov 23')).toEqual(['deerFirearmsYouth']);
    await relinkHarvestStats(stores, 2025);
    expect(await huntsOf('Deer Youth Firearms Either Sex Nov 22-Nov 23')).toEqual(['deerFirearmsYouth']);
    const youth = ids.get('deerFirearmsYouth') ?? 0;
    const byHunt = await stores.harvestStats.list({ huntIds: [youth] });
    expect(byHunt.map((s) => s.sourceHunt)).toEqual(['Deer Youth Firearms Either Sex Nov 22-Nov 23']);
  });
});

describe('harvest history', () => {
  let stores: Stores;
  const logger = createLogger('error');

  const importBooklet = (sha: string) =>
    stores.hunts.importSeason({
      seasonStartYear: 2025,
      sourceFile: '2025.pdf',
      fileSha256: sha,
      llmCalls: 0,
      warnings: [],
      records: Object.keys(HUNTS).map((label) => hunt({ ...HUNTS[label], source_text: label })),
    });
  // Object ids are unique across the source's seasons.
  const importYear = (year: number, rows: HarvestSourceRow[]) =>
    importHarvestStats(
      year,
      {
        source: source(rows.map((r) => ({ ...r, objectId: r.objectId + year * 100 }))),
        stores,
        profile: georgiaProfile,
        logger,
      },
      ACTOR,
    );
  const byLabel = async () => {
    const { hunts } = await stores.hunts.searchHunts({}, { limit: 1000 });
    return new Map(hunts.map((h) => [h.source_text, h]));
  };

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Berry College WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await importBooklet('x');
  });

  it("gives hunts earlier seasons' results, matching a season that has no hunts of its own", async () => {
    // 2024 has no booklet here; its dates land within a day or two of 2025's.
    const summary = await importYear(2024, ROWS.slice(0, 1));
    expect(summary).toMatchObject({ statsStored: 2, huntsLinked: 0, unlinkedStats: [], huntsWithHistory: 2 });
    await importYear(2025, ROWS); // the hunts' own season never counts
    const hunts = await byLabel();
    expect(hunts.get('deerFirearms')?.harvest).toMatchObject({
      lastSeason: 2024,
      lastHunters: 461,
      lastHarvest: 85,
      lastSuccess: 85 / 461,
      avgSeasons: 1,
    });
    expect(hunts.get('bearFirearms')?.harvest).toMatchObject({ lastHarvest: 0, lastSuccess: 0 });
    expect(hunts.get('deerArcheryLate')?.harvest).toBeNull();
  });

  it('sorts on history with hunts that have none last, either way', async () => {
    await importYear(2024, [
      ...ROWS.slice(0, 1),
      row(2, 'Berry College WMA', 'Deer Youth Firearms Either Sex Nov 23-Nov 24', { numHunters: 10, totalDeer: 5 }),
    ]);
    const order = async (descending: boolean) =>
      (
        await stores.hunts.searchHunts(
          { animals: ['Deer'] },
          { limit: 100, sort: [{ key: 'avg_success', descending }] },
        )
      ).hunts.map((h) => h.harvest?.avgSuccess ?? null);
    const ascending = await order(false);
    const descending = await order(true);
    // The youth hunt (5 of 10) beats the open one (85 of 461) even after both are steadied.
    const [low = 0, high = 0] = ascending.map((v) => v ?? 0);
    expect(low).toBeLessThan(high);
    expect(descending.slice(0, 2)).toEqual([high, low]);
    for (const list of [ascending, descending]) expect(list.slice(2).every((v) => v === null)).toBe(true);
  });

  it('survives a re-import of the season (hunt ids stay), and relinking recomputes it', async () => {
    await importYear(2024, ROWS.slice(0, 1));
    await importBooklet('y');
    expect((await byLabel()).get('deerFirearms')?.harvest?.lastHunters).toBe(461);
    await relinkHarvestStats(stores, 2025);
    expect((await byLabel()).get('deerFirearms')?.harvest?.lastHunters).toBe(461);
  });
});

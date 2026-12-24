import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOOKLET_SEED_FORMAT,
  BookletSeedSchema,
  type BookletExtraction,
  type BookletSeed,
  type ListingExcerpt,
} from '../../src/domain/booklet.js';
import type { BookletSeedFiles } from '../../src/domain/seed.js';
import type { AuditActor, HuntInput, SeasonImport, Stores } from '../../src/domain/stores.js';
import { bookletText } from '../../src/infra/data/booklet-files.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  bookletSeedOf,
  huntBooklet,
  huntsWithExcerpt,
  landBooklet,
  seedBooklets,
  storeBooklet,
} from '../../src/services/booklet.js';
import { bookletOf } from '../../src/services/pipeline.js';
import { memoryStores } from '../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: 'r1' };
const SHA = 'a'.repeat(64);
const OTHER_SHA = 'b'.repeat(64);
const logger = createLogger('error');

const booklet = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: '2025-10-18',
  end_date: '2025-10-31',
  specifications: [],
  bag_limit_notes: '',
  source_page: 30,
  source_text: 'HC Oct. 18-31',
  publicLandKey: 'ALLATOONA WMA',
  ...overrides,
});

const season = (records: HuntInput[], fileSha256 = SHA): SeasonImport => ({
  seasonStartYear: 2025,
  sourceFile: 'regs-2025.pdf',
  fileSha256,
  llmCalls: 0,
  warnings: [],
  records,
});

const allatoona: ListingExcerpt = {
  kind: 'listing',
  name: 'Allatoona WMA',
  location_type: 'WMA',
  lines: [
    { kind: 'title', text: 'ALLATOONA WMA', page: 30, box: [292, 233, 74, 8] },
    { kind: 'box', text: 'DEER & BEAR', page: 30, box: [292, 201, 50, 7] },
    { kind: 'label', text: 'FIREARMS', page: 30, box: [292, 177, 37, 7] },
    {
      kind: 'hunt',
      text: 'Oct. 18-31',
      icons: [{ glyph: 'HC', name: 'Specialty Hunt' }],
      page: 30,
      box: [297, 169, 51, 7],
    },
    { kind: 'hunt', text: 'Nov. 1-Jan. 1', page: 30, box: [297, 161, 47, 7] },
  ],
};

/** Built as an import builds it: records, and each record's lines. */
const extraction: BookletExtraction = bookletOf(
  [{ key: 'ALLATOONA WMA', name: 'Allatoona WMA', type: 'WMA', lines: allatoona.lines }],
  [],
  [booklet(), booklet({ animal: 'Bear' }), booklet({ start_date: '2025-11-01', end_date: '2026-01-01' })],
  [
    { key: 'ALLATOONA WMA', lines: [3] },
    { key: 'ALLATOONA WMA', lines: [3] },
    { key: 'ALLATOONA WMA', lines: [4] },
  ],
);

const seedOf = (sha256 = SHA): BookletSeed => ({
  format: BOOKLET_SEED_FORMAT,
  seasonStartYear: 2025,
  source: { file: 'regs-2025.pdf', sha256 },
  excerpts: [...extraction.excerpts],
  links: [...extraction.links],
});

/** An in-memory seed folder whose file's hash is its text's (as the real one reads its bytes). */
function seedFolder(seed: BookletSeed | null, hash = 'h1'): BookletSeedFiles & { hash: string } {
  const folder = {
    hash,
    seasons: () => Promise.resolve(seed ? [seed.seasonStartYear] : []),
    read: (year: number) => Promise.resolve(seed?.seasonStartYear === year ? { seed, sha256: folder.hash } : null),
    write: () => Promise.resolve('booklet-2025.json'),
  };
  return folder;
}

describe('booklet excerpts', () => {
  let stores: Stores;
  let ids: Record<'deer' | 'bear' | 'late', number>;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 34.2, lon: -84.7 } },
    ]);
    await stores.hunts.importSeason(
      season([booklet(), booklet({ animal: 'Bear' }), booklet({ start_date: '2025-11-01', end_date: '2026-01-01' })]),
    );
    const { hunts } = await stores.hunts.searchHunts();
    const find = (animal: string, start: string): number =>
      hunts.find((h) => h.animal === animal && h.start_date === start)?.id ?? 0;
    ids = { deer: find('Deer', '2025-10-18'), bear: find('Bear', '2025-10-18'), late: find('Deer', '2025-11-01') };
  });
  afterEach(async () => {
    await stores.close();
  });

  it("merges one bullet's records into one link per identity and keeps only the excerpts used", () => {
    expect(extraction.excerpts.map((e) => [e.key, e.page_from, e.page_to])).toEqual([['ALLATOONA WMA', 30, 30]]);
    expect(extraction.links.map((l) => [l.animal, l.start_date, l.lines])).toEqual([
      ['Deer', '2025-10-18', [3]],
      ['Bear', '2025-10-18', [3]],
      ['Deer', '2025-11-01', [4]],
    ]);
  });

  it('finds each booklet hunt its listing and lines by its identity', async () => {
    await storeBooklet(stores, 2025, extraction, { file: 'regs-2025.pdf', sha256: SHA });
    const deer = await huntBooklet(stores, ids.deer);
    expect(deer).toMatchObject({
      season: 2025,
      file: 'regs-2025.pdf',
      lines: [3],
      staff_edited: false,
      excerpt: { key: 'ALLATOONA WMA', page_from: 30, page_to: 30, body: allatoona },
    });
    expect((await huntBooklet(stores, ids.bear))?.lines).toEqual([3]);
    expect((await huntBooklet(stores, ids.late))?.lines).toEqual([4]);
    expect(await huntsWithExcerpt(stores, [ids.deer, ids.late, 999])).toEqual(new Set([ids.deer, ids.late]));
  });

  it('finds a staff-edited hunt by the booklet values it was edited from, and none for a staff-added one', async () => {
    await storeBooklet(stores, 2025, extraction, { file: 'regs-2025.pdf', sha256: SHA });
    const before = await stores.hunts.getHunt(ids.deer);
    if (!before) throw new Error('missing hunt');
    await stores.hunts.updateHunt(
      ids.deer,
      { ...booklet(), start_date: '2025-10-19', publicLandId: before.publicLandId },
      before.version,
      actor,
    );
    expect(await huntBooklet(stores, ids.deer)).toMatchObject({ lines: [3], staff_edited: true });

    const added = await stores.hunts.createHunt(
      2025,
      { ...booklet({ weapon_type: 'Archery', start_date: '2025-09-13', end_date: '2025-10-17' }), publicLandId: null },
      actor,
    );
    expect(await huntBooklet(stores, added.id)).toBeNull();
  });

  it("lists a land's excerpts for one year, and nothing for a year without", async () => {
    await storeBooklet(stores, 2025, extraction, { file: 'regs-2025.pdf', sha256: SHA });
    const landId = (await stores.hunts.getHunt(ids.deer))?.publicLandId ?? 0;
    const land = await landBooklet(stores, landId, 2025);
    expect(land.file).toBe('regs-2025.pdf');
    expect(land.excerpts.map((e) => e.key)).toEqual(['ALLATOONA WMA']);
    expect(await landBooklet(stores, landId, 2024)).toEqual({ season: 2024, file: null, excerpts: [] });
  });

  it('counts the hunts with an excerpt and exports what it stored', async () => {
    await storeBooklet(stores, 2025, extraction, { file: 'regs-2025.pdf', sha256: SHA });
    expect(await stores.booklet.coverage(2025)).toEqual([
      { locationType: 'WMA', origin: 'import', hunts: 3, linked: 3 },
    ]);
    const exported = await bookletSeedOf(stores, 2025);
    expect(exported).toEqual(seedOf());
    expect(BookletSeedSchema.parse(JSON.parse(bookletText(seedOf())))).toEqual(seedOf());
  });

  it('exports the excerpts in the order they were stored, whatever their page', async () => {
    const [first] = extraction.excerpts;
    if (!first) throw new Error('no excerpt');
    const earlier = { ...first, key: 'table:25:0', page_from: 25, page_to: 25 };
    const stored = { excerpts: [first, earlier], links: [] };
    await storeBooklet(stores, 2025, stored, { file: 'regs-2025.pdf', sha256: SHA });
    expect((await bookletSeedOf(stores, 2025))?.excerpts).toEqual([first, earlier]);
  });

  it('replaces a year on the next store', async () => {
    await storeBooklet(stores, 2025, extraction, { file: 'regs-2025.pdf', sha256: SHA });
    await storeBooklet(stores, 2025, { excerpts: [], links: [] }, { file: 'regs-2025.pdf', sha256: SHA });
    expect(await huntBooklet(stores, ids.deer)).toBeNull();
  });

  describe('seed rule', () => {
    it('loads a changed file once, and not again while its hash is the same', async () => {
      const folder = seedFolder(seedOf());
      expect(await seedBooklets(stores, folder, logger)).toEqual({ loaded: [2025], refused: [] });
      expect((await stores.booklet.source(2025))?.seedSha256).toBe('h1');
      expect(await seedBooklets(stores, folder, logger)).toEqual({ loaded: [], refused: [] });
      folder.hash = 'h2';
      expect(await seedBooklets(stores, folder, logger)).toEqual({ loaded: [2025], refused: [] });
      expect((await huntBooklet(stores, ids.deer))?.lines).toEqual([3]);
    });

    it("refuses a file read from another booklet than the year's hunts", async () => {
      expect(await seedBooklets(stores, seedFolder(seedOf(OTHER_SHA)), logger)).toEqual({
        loaded: [],
        refused: [2025],
      });
      expect(await stores.booklet.source(2025)).toBeNull();
    });

    it('skips a year the database lacks', async () => {
      const other = memoryStores();
      try {
        expect(await seedBooklets(other, seedFolder(seedOf()), logger)).toEqual({ loaded: [], refused: [] });
      } finally {
        await other.close();
      }
    });
  });
});

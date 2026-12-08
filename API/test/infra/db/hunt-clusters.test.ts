import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import { resolveGroups } from '../../../src/domain/animal-groups.js';
import type { HuntFilter, HuntInput, Stores } from '../../../src/domain/stores.js';
import { memoryStores } from '../../helpers/stores.js';

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Alapaha WMA',
  counties: [],
  animal: 'Squirrel',
  weapon_type: 'Small Game Weapons',
  start_date: '2026-08-15',
  end_date: '2027-02-28',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'ALAPAHA WMA',
};

/** Rows keyed by a label (kept in source_text). */
const ROWS: Record<string, Partial<HuntInput>> = {
  squirrel: {},
  raccoon: { animal: 'Raccoon', bag_limit_notes: 'Raccoon: 1 daily' },
  opossum: { animal: 'Opossum' },
  quotaQuail: { animal: 'Quail', specifications: ['Quota'] },
  youthQuail: { animal: 'Quail', specifications: ['Youth'] },
  laterRabbit: { animal: 'Rabbit', start_date: '2026-11-15' },
  otherPlaceSquirrel: { location_name: 'Beaver Creek WMA', publicLandKey: null },
  deer: { animal: 'Deer', weapon_type: 'Archery', start_date: '2026-09-12', end_date: '2026-10-16' },
  dove: { animal: 'Dove', weapon_type: 'Not Specified', start_date: '2026-09-05', end_date: '2026-09-13' },
};

describe('clustered search', () => {
  let stores: Stores;
  let label: Map<number, string>;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Alapaha WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: Object.entries(ROWS).map(([l, row]) => ({ ...base, ...row, source_text: l })),
    });
    const { hunts } = await stores.hunts.searchHunts({}, { limit: 1000 });
    label = new Map(hunts.map((h) => [h.id, h.source_text]));
  });
  afterEach(async () => {
    await stores.close();
  });

  const groups = (...keys: string[]) => resolveGroups(keys, georgiaProfile.animalGroups);
  const search = async (filter: HuntFilter, limit = 100, offset = 0) => {
    const result = await stores.hunts.searchClusters(filter, { limit, offset });
    return {
      ...result,
      named: result.clusters.map((c) => [c.group, ...c.huntIds.map((id) => label.get(id))].join(' ')),
    };
  };

  it('joins rows that differ only in animal, and keeps tags, dates and places apart', async () => {
    const clusterGroups = groups('small-game');
    const result = await search({ animals: [...(clusterGroups[0]?.animals ?? []), 'Deer'], clusterGroups });
    // Default order: start date, location name, animal.
    expect(result.named).toEqual([
      'small-game opossum raccoon squirrel',
      'small-game quotaQuail',
      'small-game youthQuail',
      'small-game otherPlaceSquirrel',
      ' deer',
      'small-game laterRabbit',
    ]);
    expect(result).toMatchObject({ total: 6, huntTotal: 8 });
    expect(result.hunts.map((h) => label.get(h.id))).toEqual([
      'opossum',
      'raccoon',
      'squirrel',
      'quotaQuail',
      'youthQuail',
      'otherPlaceSquirrel',
      'deer',
      'laterRabbit',
    ]);
  });

  it('pages clusters, not hunts', async () => {
    const clusterGroups = groups('small-game');
    const page = await search({ animals: clusterGroups[0]?.animals ?? [], clusterGroups }, 2, 1);
    expect(page.named).toEqual(['small-game quotaQuail', 'small-game youthQuail']);
    expect(page.total).toBe(5);
  });

  it('puts an animal of two picked groups in the first', async () => {
    const clusterGroups = groups('trapping', 'small-game');
    expect(clusterGroups.map((g) => g.key)).toEqual(['small-game', 'trapping']);
    const result = await search({ animals: ['Raccoon', 'Opossum'], clusterGroups });
    expect(result.named).toEqual(['small-game opossum raccoon']);
  });

  it('follows the sort: a cluster sits where its first hunt sorts', async () => {
    const clusterGroups = groups('small-game', 'migratory-birds');
    const result = await stores.hunts.searchClusters(
      { animals: ['Squirrel', 'Raccoon', 'Dove'], clusterGroups },
      { sort: [{ key: 'start_date', descending: true }] },
    );
    expect(result.clusters.map((c) => c.huntIds.map((id) => label.get(id)))).toEqual([
      ['dove'],
      ['squirrel', 'raccoon'],
      ['otherPlaceSquirrel'],
    ]);
  });

  it('folds calendar bars of a picked group under its label', async () => {
    const clusterGroups = groups('small-game');
    const { spans } = await stores.hunts.calendarSpans(
      { animals: clusterGroups[0]?.animals ?? [], clusterGroups, specialty: { except: [] } },
      { from: '2026-08-09', to: '2026-08-15' },
    );
    expect(spans).toMatchObject([
      {
        animal: 'Small game',
        group: 'small-game',
        animals: ['Opossum', 'Raccoon', 'Squirrel'],
        from: '2026-08-15',
        opens: true,
        areas: 2,
        hunts: 4,
      },
    ]);
  });
});

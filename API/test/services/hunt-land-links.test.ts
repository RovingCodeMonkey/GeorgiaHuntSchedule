import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { LAND_LINK_VERSION, syncHuntLandLinks } from '../../src/services/hunt-land-links.js';
import { listAll, memoryStores } from '../helpers/stores.js';

const logger = createLogger('error');

const row = (values: Partial<HuntInput>): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Oconee WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'OCONEE WMA',
  ...values,
});

const FOREST = 'Oconee National Forest (Outside of WMAS)';

describe('syncHuntLandLinks', () => {
  let stores: Stores;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Oconee WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.0, lon: -83.0 } },
    ]);
    // The old prefix match linked the national forest's listing to Oconee WMA.
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [
        row({ source_text: 'wma bear', animal: 'Bear' }),
        row({ source_text: 'forest deer', location_type: 'Federal Land', location_name: FOREST }),
        row({
          source_text: 'forest turkey by staff',
          location_type: 'Federal Land',
          location_name: FOREST,
          animal: 'Turkey',
          weapon_type: 'Not Specified',
          start_date: '2027-03-21',
          end_date: '2027-05-15',
          origin: 'manual',
        }),
      ],
    });
  });
  afterEach(async () => {
    await stores.close();
  });

  const landAnimals = async (): Promise<readonly string[]> =>
    [...((await stores.publicLands.findNear({ lat: 33.0, lon: -83.0 }))[0]?.animals ?? [])].sort();
  const landOf = async (): Promise<Record<string, number | null>> =>
    Object.fromEntries((await listAll(stores)).map((h) => [h.source_text, h.publicLandId]));

  it('relinks booklet rows once per rule version, keeping staff rows and the land animals in step', async () => {
    const before = await landOf();
    expect(before['forest deer']).not.toBeNull();
    expect(await landAnimals()).toEqual(['Bear', 'Deer', 'Turkey']);

    expect(await syncHuntLandLinks(stores, georgiaProfile, logger)).toEqual([2026]);
    const after = await landOf();
    expect(after['forest deer']).toBeNull();
    expect(after['forest turkey by staff']).toBe(before['forest turkey by staff']);
    expect(after['wma bear']).toBe(before['wma bear']);
    expect(await landAnimals()).toEqual(['Bear', 'Turkey']);
    expect(await stores.hunts.landLinkVersion()).toBe(LAND_LINK_VERSION);

    // A row put back by hand stays: the rule ran for this version already.
    expect(await syncHuntLandLinks(stores, georgiaProfile, logger)).toEqual([]);
  });

  it("gives a hunt that moves the new land's counties, or none without a land", async () => {
    const countiesOf = async (): Promise<Record<string, readonly string[]>> =>
      Object.fromEntries((await listAll(stores)).map((h) => [h.source_text, h.counties]));
    const seed = (location_name: string, counties: string[]): Promise<unknown> =>
      stores.hunts.importSeason({
        seasonStartYear: 2025,
        sourceFile: '2025.pdf',
        fileSha256: '2025',
        llmCalls: 0,
        warnings: [],
        records: [
          row({ source_text: 'moves', location_name, counties, start_date: '2025-09-13', end_date: '2025-10-10' }),
          row({
            source_text: 'unlinks',
            location_type: 'Federal Land',
            location_name: FOREST,
            counties: ['Greene'],
            start_date: '2025-09-13',
            end_date: '2025-10-10',
          }),
        ],
      });
    await stores.publicLands.upsertLands([
      { name: 'Redlands WMA', locationType: 'WMA', zones: [], counties: ['Greene', 'Oconee'], position: null },
    ]);
    await seed('Redlands WMA', ['Hancock']);

    await syncHuntLandLinks(stores, georgiaProfile, logger);
    const after = await countiesOf();
    expect([...(after.moves ?? [])].sort()).toEqual(['Greene', 'Oconee']);
    expect(after.unlinks).toEqual([]);
  });

  it('records the version even when nothing changes', async () => {
    await syncHuntLandLinks(stores, georgiaProfile, logger);
    await stores.hunts.setLandLinkVersion('older');
    expect(await syncHuntLandLinks(stores, georgiaProfile, logger)).toEqual([]);
    expect(await stores.hunts.landLinkVersion()).toBe(LAND_LINK_VERSION);
  });

  it('lists booklet rows only in the stored links', async () => {
    expect(await stores.hunts.landLinks()).toEqual([
      {
        seasonStartYear: 2026,
        locationType: 'Federal Land',
        locationName: FOREST,
        publicLandId: expect.any(Number) as number,
        publicLandKey: 'OCONEE WMA',
      },
      {
        seasonStartYear: 2026,
        locationType: 'WMA',
        locationName: 'Oconee WMA',
        publicLandId: expect.any(Number) as number,
        publicLandKey: 'OCONEE WMA',
      },
    ]);
  });
});

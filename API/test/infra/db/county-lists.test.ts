import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HuntInput, Stores } from '../../../src/domain/stores.js';
import { memoryStores } from '../../helpers/stores.js';

const row = (overrides: Partial<HuntInput>): HuntInput => ({
  location_type: 'County Zone',
  location_name: 'Dog-Deer Permit Counties',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Not Specified',
  start_date: '2026-10-17',
  end_date: '2027-01-10',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: null,
  ...overrides,
});

describe('county lists (the Statewide map)', () => {
  let stores: Stores;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [
        row({ counties: ['Bulloch', 'Burke'] }),
        row({ counties: ['Baker', 'Burke'], start_date: '2026-10-18', end_date: '2027-01-15' }),
        row({ location_name: 'Extended Archery Counties', weapon_type: 'Archery', counties: ['Fulton'] }),
        // No counties: not a county list.
        row({ location_name: 'Zone Cyan' }),
        // Public land hunts list counties too, but aren't on the Statewide side.
        row({ location_type: 'WMA', location_name: 'Some WMA', counties: ['Bibb'] }),
      ],
    });
  });
  afterEach(async () => {
    await stores.close();
  });

  it('lists each statewide hunt name with the union of its hunts’ counties', async () => {
    expect(await stores.hunts.countyLists(2026)).toEqual([
      { locationName: 'Dog-Deer Permit Counties', counties: ['Baker', 'Bulloch', 'Burke'] },
      { locationName: 'Extended Archery Counties', counties: ['Fulton'] },
    ]);
    expect(await stores.hunts.countyLists(2025)).toEqual([]);
  });

  it('finds the hunts of one county', async () => {
    const { hunts } = await stores.hunts.searchHunts({ scope: 'statewide', counties: ['Baker'] });
    expect(hunts.map((h) => [h.location_name, h.start_date])).toEqual([['Dog-Deer Permit Counties', '2026-10-18']]);
  });
});

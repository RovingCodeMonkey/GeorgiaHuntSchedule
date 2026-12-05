import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import type { BearHarvestSeed } from '../../../src/domain/county-harvest.js';
import type { AuditActor, Stores } from '../../../src/domain/stores.js';
import { createLogger } from '../../../src/lib/logger.js';
import { readCountyShapes } from '../../../src/infra/data/zone-map-files.js';
import { matchBearWmas, seedBearHarvest, seedCountyAreas } from '../../../src/services/area-harvest.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };
const PDF = 'https://georgiawildlife.com/bear-2025.pdf';

function bearSeed(extra: Partial<BearHarvestSeed> = {}): BearHarvestSeed {
  return {
    format: 'ga-hunts/bear-harvest/v1',
    source: { key: 'ga-bear-pdf', name: 'Bear summaries', url: 'https://georgiawildlife.com/' },
    zones_source: PDF,
    zones: [{ season: 2025, north: 326, central: 7, south: 157 }],
    seasons: [
      {
        season: 2025,
        pdf: PDF,
        county_table: 'all',
        county_subtotal: { female: 3, male: 4 },
        wma_subtotal: { female: 2, male: 4 },
        counties: [
          { county: 'union', female: 1, male: 2 },
          { county: 'White', female: 2, male: 2 },
        ],
        wmas: [
          { wma: 'Coosawattee', female: 1, male: 1 },
          { wma: 'Coosawattee - Carter’s Lake', female: 0, male: 2 },
          { wma: 'Nowhere Tract', female: 1, male: 1 },
        ],
      },
      {
        season: 2019,
        pdf: PDF,
        county_table: 'outside-wmas',
        county_subtotal: { female: 5, male: 0 },
        wma_subtotal: { female: 0, male: 0 },
        counties: [{ county: 'White', female: 5, male: 0 }],
        wmas: [],
      },
    ],
    ...extra,
  };
}

describe('area harvest store (bear)', () => {
  let stores: Stores;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      {
        name: 'Coosawattee WMA',
        locationType: 'WMA',
        zones: [],
        counties: ['Gilmer', 'Murray', 'Union'], // the seed's "union" matches this spelling
        position: { lat: 34.7, lon: -84.6 },
      },
    ]);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('matches DNR’s WMA names to lands, adding up names on one land', async () => {
    const seed = bearSeed();
    const { lands, unmatched } = await matchBearWmas(stores, seed, georgiaProfile);
    expect([...lands.entries()]).toEqual([
      ['Coosawattee', 1],
      ['Coosawattee - Carter’s Lake', 1],
    ]);
    expect(unmatched).toEqual(['Nowhere Tract']);

    await stores.areaHarvest.replaceBear(seed, lands);
    expect(await stores.areaHarvest.landSeasons('Bear')).toEqual([
      { publicLandId: 1, season: 2025, harvested: 4, sourceNames: ['Coosawattee', 'Coosawattee - Carter’s Lake'] },
    ]);
    expect(await stores.areaHarvest.landSeasons('Bear', [])).toEqual([]);
    expect(await stores.areaHarvest.landSeasons('Bear', [2])).toEqual([]);
    expect(await stores.areaHarvest.landSeasons('Deer')).toEqual([]);
  });

  it('keeps county totals only from full county tables, and the zone totals', async () => {
    await stores.areaHarvest.replaceBear(bearSeed(), new Map());
    expect(await stores.areaHarvest.countySeasons('Bear')).toEqual([
      { place: 'Union', season: 2025, harvested: 3 },
      { place: 'White', season: 2025, harvested: 4 },
    ]);
    expect(await stores.areaHarvest.regionSeasons('Bear')).toEqual([
      { place: 'central', season: 2025, harvested: 7 },
      { place: 'north', season: 2025, harvested: 326 },
      { place: 'south', season: 2025, harvested: 157 },
    ]);
  });

  it('follows county merges, and a county with harvest figures cannot be deleted', async () => {
    await stores.areaHarvest.replaceBear(bearSeed(), new Map());
    const whiteId = (await stores.lookups.list('county')).find((c) => c.name === 'White')?.id ?? 0;
    await expect(stores.lookups.remove('county', whiteId, actor)).rejects.toMatchObject({ code: 'CONFLICT' });
    const typo = await stores.lookups.create('county', 'Whyte', actor);
    await stores.lookups.merge('county', whiteId, typo.id, actor);
    expect((await stores.areaHarvest.countySeasons('Bear')).map((r) => r.place)).toEqual(['Union', 'Whyte']);
  });

  it('loads the committed summaries when they differ from the stored copy, and only then', async () => {
    const logger = createLogger('error');
    let seed = bearSeed();
    const files = { read: () => Promise.resolve(seed) };
    expect(await seedBearHarvest(stores, files, georgiaProfile, logger)).toBe(true);
    expect(await seedBearHarvest(stores, files, georgiaProfile, logger)).toBe(false);
    seed = bearSeed({ zones: [{ season: 2025, north: 330, central: 7, south: 157 }] });
    expect(await seedBearHarvest(stores, files, georgiaProfile, logger)).toBe(true);
    expect((await stores.areaHarvest.regionSeasons('Bear')).find((r) => r.place === 'north')?.harvested).toBe(330);
    expect(await seedBearHarvest(stores, { read: () => Promise.resolve(null) }, georgiaProfile, logger)).toBe(false);
  });

  it('stores county areas from the outlines for counties it has, once, without creating counties', async () => {
    const logger = createLogger('error');
    const outlines = await readCountyShapes('seed');
    expect(await seedCountyAreas(stores, outlines, logger)).toBe(3); // Gilmer, Murray, Union
    expect(await seedCountyAreas(stores, outlines, logger)).toBe(0);
    const areas = await stores.areaHarvest.countyAreas();
    expect([...areas.keys()].sort()).toEqual(['Gilmer', 'Murray', 'Union']);
    expect(areas.get('Union')).toBeGreaterThan(320);
    expect(areas.get('Union')).toBeLessThan(330);
    expect((await stores.lookups.list('county')).length).toBe(3);
  });
});


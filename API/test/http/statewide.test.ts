import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Stores } from '../../src/domain/stores.js';
import type { ZoneMapResponse } from '../../src/domain/zone-map.js';
import { zoneMapSeedFiles } from '../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { seedMissingZoneMaps } from '../../src/services/seed.js';
import { memoryStores } from '../helpers/stores.js';

/** The committed seed folder: county outlines from the file, zones from the database. */
const app = (seedDir = 'seed', stores: Stores = memoryStores()) =>
  createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', SEED_DIR: seedDir }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });

/** A database with the committed zone maps loaded, as at start-up. */
async function withZoneMaps(): Promise<Stores> {
  const stores = memoryStores();
  await seedMissingZoneMaps(stores, zoneMapSeedFiles('seed'), ['deer-zones', 'bear-zones'], createLogger('error'));
  return stores;
}

async function withCountyList(): Promise<Stores> {
  const stores = await withZoneMaps();
  await stores.hunts.importSeason({
    seasonStartYear: 2026,
    sourceFile: '2026.pdf',
    fileSha256: '2026',
    llmCalls: 0,
    warnings: [],
    records: [
      {
        location_type: 'County Zone',
        location_name: 'Extended Archery Counties',
        counties: ['Fulton', 'Dekalb', 'Nowhere'],
        animal: 'Deer',
        weapon_type: 'Archery',
        start_date: '2026-09-12',
        end_date: '2027-01-31',
        specifications: [],
        bag_limit_notes: '',
        source_page: 1,
        source_text: '',
        publicLandKey: null,
      },
    ],
  });
  return stores;
}

const zonesOf = (body: ZoneMapResponse, layerId: string) =>
  new Map(body.layers.find((l) => l.id === layerId)?.areas.flatMap((a) => a.counties.map((c) => [c, a.name])));

describe('GET /api/statewide/zones', () => {
  it('gives every county outline and the year’s deer zones, bear zones and county lists', async () => {
    const gzipped = await app('seed', await withZoneMaps()).request('/api/statewide/zones?season=2026', {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(gzipped.headers.get('Content-Encoding')).toBe('gzip');

    const res = await app('seed', await withCountyList()).request('/api/statewide/zones?season=2026');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(res.headers.get('ETag')).toBeTruthy();
    const body = (await res.json()) as ZoneMapResponse;
    expect(body.counties.features).toHaveLength(159);
    expect(body.layers.map((l) => [l.id, l.kind])).toEqual([
      ['deer-zones', 'zones'],
      ['bear-zones', 'zones'],
      ['county-list:Extended Archery Counties', 'counties'],
    ]);

    const deer = zonesOf(body, 'deer-zones');
    expect(deer.size).toBe(159);
    expect(deer.get('Fulton')).toBe('Gray');
    expect(deer.get('Fannin')).toBe('Cyan');
    expect(deer.get('McIntosh')).toBe('Green');
    expect(body.layers[0]?.areas.map((a) => a.locationName).sort()).toEqual([
      'Zone Cyan',
      'Zone Gray',
      'Zone Green',
      'Zone Magenta',
      'Zone Orange',
      'Zone Yellow',
    ]);

    const bear = zonesOf(body, 'bear-zones');
    expect(bear.get('Rabun')).toBe('Northern');
    expect(bear.get('Carroll')).toBe('Northern');
    expect(bear.get('Bibb')).toBe('Central');
    expect(bear.get('Ware')).toBe('Southern');
    expect(bear.has('Clarke')).toBe(false);

    // Census names ("DeKalb"); names that aren't counties are left out.
    expect(body.layers[2]?.areas).toEqual([
      expect.objectContaining({ locationName: 'Extended Archery Counties', counties: ['DeKalb', 'Fulton'] }),
    ]);
  });

  it('has no layers for a year without zone maps or county lists', async () => {
    const stores = await withZoneMaps();
    const body = (await (
      await app('seed', stores).request('/api/statewide/zones?season=2001')
    ).json()) as ZoneMapResponse;
    expect(body.layers).toEqual([]);
    expect(body.counties.features).toHaveLength(159);
    // Zones come from the database, not the seed files.
    expect((await (await app().request('/api/statewide/zones?season=2026')).json()) as ZoneMapResponse).toMatchObject({
      layers: [],
    });
  });

  it('revalidates by ETag', async () => {
    const stores = await withZoneMaps();
    const first = await app('seed', stores).request('/api/statewide/zones?season=2026');
    const tag = first.headers.get('ETag') ?? '';
    const again = await app('seed', stores).request('/api/statewide/zones?season=2026', {
      headers: { 'If-None-Match': tag },
    });
    expect(again.status).toBe(304);
  });

  it('rejects a bad year, and is 404 without county outlines', async () => {
    expect((await app().request('/api/statewide/zones?season=abc')).status).toBe(400);
    expect((await app('test/no-such-folder').request('/api/statewide/zones?season=2026')).status).toBe(404);
  });
});

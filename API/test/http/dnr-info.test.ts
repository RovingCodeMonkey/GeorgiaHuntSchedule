import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { WmaInfoSeedFiles } from '../../src/domain/seed.js';
import type { Stores } from '../../src/domain/stores.js';
import {
  WMA_INFO_FORMAT,
  WMA_INFO_SOURCE_KEY,
  WmaInfoSeedSchema,
  yes,
  type WmaInfoRow,
  type WmaInfoSeed,
} from '../../src/domain/wma-info.js';
import type { PublicLandDto } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { applyLoad, stageFetch, syncSeedLoads } from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { importWmaInfo, matchWmaInfo } from '../../src/services/wma-info.js';
import { memoryStores } from '../helpers/stores.js';

const row = (name: string, crosswalk: string | null, flags: Partial<WmaInfoRow> = {}): WmaInfoRow => ({
  name,
  crosswalk,
  category: 'WMA',
  camping: false,
  ada: false,
  boat_ramp: false,
  dnr_url: null,
  lodging_url: null,
  ...flags,
});

const seedOf = (rows: WmaInfoRow[]): WmaInfoSeed => ({
  format: WMA_INFO_FORMAT,
  source: {
    key: WMA_INFO_SOURCE_KEY,
    name: 'Georgia DNR Wildlife Management Areas',
    url: 'https://georgiawildlife.com/',
  },
  fetched_at: '2026-12-05T00:00:00.000Z',
  rows,
});

const SEED = seedOf([
  row('CEDAR CREEK WMA', 'Cedar Creek WMA', {
    camping: true,
    dnr_url: 'https://georgiawildlife.com/cedar-creek-wma',
    lodging_url: 'https://georgiawildlife.com/cedar-creek-wma#accommodations',
  }),
  // Two DNR rows on one land: flags add up, the first row's links are kept.
  row('ALLATOONA WMA', 'Allatoona WMA', { ada: true, dnr_url: 'https://georgiawildlife.com/allatoona-wma' }),
  row('ALLATOONA WMA - BOAT RAMP', 'Allatoona WMA', { boat_ramp: true, dnr_url: 'https://georgiawildlife.com/other' }),
  // No crosswalk: matched by DNR's own name, through the profile's aliases.
  row('DOERUN PITCHER PLANT BOG WMA', null),
  row('SOME STATE PARK', 'Some State Park', { camping: true }),
]);

let stores: Stores;
const landIds = new Map<string, number>();
const idOf = (name: string): number => landIds.get(name) ?? 0;

beforeEach(async () => {
  stores = memoryStores();
  const land = (name: string) => ({
    name,
    locationType: 'WMA' as const,
    zones: [],
    counties: ['Jones'],
    position: { lat: 33, lon: -83.5 },
  });
  await stores.publicLands.upsertLands([
    land('Cedar Creek WMA'),
    land('Allatoona WMA'),
    land('Doerun Pitcherplant Bog WMA'),
    land('Dixon Memorial WMA'),
  ]);
  landIds.clear();
  for (const l of await stores.publicLands.listDetailed()) landIds.set(l.name, l.id);
});

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };

/** Data source deps with this file and this live layer (null: fetches off). */
function sourceDeps(file: () => WmaInfoSeed | null, live: (() => WmaInfoSeed) | null = null): DataSourceDeps {
  const files: WmaInfoSeedFiles = {
    read: () => Promise.resolve(file()),
    write: () => Promise.reject(new Error('not in tests')),
    text: (seed) => ({ name: 'wma-info.json', text: JSON.stringify(seed) }),
  };
  return {
    stores,
    profile: georgiaProfile,
    logger: createLogger('error'),
    harvestSource: null,
    harvestSourceUrl: null,
    harvestSeeds: null,
    turkeySource: null,
    turkeySeeds: null,
    wmaInfoSource: live && { fetch: () => Promise.resolve(live()) },
    wmaInfoSeeds: files,
    landOutlineSource: null,
    landShapeSeeds: null,
    landAreaSeeds: null,
    rutSeeds: null,
    mastSeeds: null,
    bearSeeds: null,
    noticeSeeds: null,
    countyNames: () => Promise.resolve([]),
    countyOutlines: () => Promise.resolve(null),
    archive: null,
    probes: null,
  };
}

describe('WMA info seed', () => {
  it('reads DNR flags as Y/N and keeps only web links', () => {
    expect([yes('Y'), yes(' y '), yes('N'), yes(null), yes('')]).toEqual([true, true, false, false, false]);
    const parsed = WmaInfoSeedSchema.parse(
      seedOf([row('A WMA', null, { dnr_url: 'http://www.georgiawildlife.com/a-wma' })]),
    );
    expect(parsed.rows[0]?.dnr_url).toBe('https://georgiawildlife.com/a-wma');
    expect(() => WmaInfoSeedSchema.parse(seedOf([row('A WMA', null, { dnr_url: 'javascript:alert(1)' })]))).toThrow();
  });

  it('matches rows by crosswalk name, then by DNR name, and lists the rest', async () => {
    const { lands, unmatched } = await matchWmaInfo(stores, SEED, georgiaProfile);
    expect(lands).toEqual(
      new Map([
        [0, idOf('Cedar Creek WMA')],
        [1, idOf('Allatoona WMA')],
        [2, idOf('Allatoona WMA')],
        [3, idOf('Doerun Pitcherplant Bog WMA')],
      ]),
    );
    expect(unmatched).toEqual(['Some State Park']);
  });

  it('stores one row per land, adding up flags and keeping the first links', async () => {
    expect(await importWmaInfo(stores, SEED, georgiaProfile)).toEqual({ matched: 3, unmatched: ['Some State Park'] });
    const info = await stores.dnrInfo.forLands([...landIds.values()]);
    expect(info.get(idOf('Allatoona WMA'))).toEqual({
      camping: false,
      ada: true,
      boat_ramp: true,
      dnr_url: 'https://georgiawildlife.com/allatoona-wma',
      lodging_url: null,
      source_names: ['ALLATOONA WMA', 'ALLATOONA WMA - BOAT RAMP'],
    });
    expect(info.has(idOf('Dixon Memorial WMA'))).toBe(false);
  });

  it('loads the committed file through the seed rule, and a changed file replaces a seeded one', async () => {
    let file: WmaInfoSeed | null = null;
    const deps = sourceDeps(() => file);
    expect(await syncSeedLoads(deps, ['wma-info'])).toEqual({ applied: [], staged: [], adopted: [] });
    file = SEED;
    expect(await syncSeedLoads(deps, ['wma-info'])).toEqual({ applied: ['wma-info'], staged: [], adopted: [] });
    expect(await syncSeedLoads(deps, ['wma-info'])).toEqual({ applied: [], staged: [], adopted: [] });

    file = seedOf([row('CEDAR CREEK WMA', 'Cedar Creek WMA', { boat_ramp: true })]);
    expect(await syncSeedLoads(deps, ['wma-info'])).toEqual({ applied: ['wma-info'], staged: [], adopted: [] });
    const info = await stores.dnrInfo.forLands([...landIds.values()]);
    expect([...info.keys()]).toEqual([idOf('Cedar Creek WMA')]); // the old rows went with the old copy
    expect(info.get(idOf('Cedar Creek WMA'))?.boat_ramp).toBe(true);
  });

  it('previews a fetch per land, and keeps staff’s values through it', async () => {
    let live = SEED;
    const deps = sourceDeps(
      () => null,
      () => live,
    );
    await applyLoad((await stageFetch('wma-info', null, deps, STAFF)).id, deps, STAFF);

    // Staff set Cedar Creek's amenities themselves.
    const cedar = idOf('Cedar Creek WMA');
    const { version } = await stores.dnrInfo.amenities(cedar);
    const staff = { camping: false, ada: true, boat_ramp: true, dnr_url: null, lodging_url: null };
    const set = await stores.dnrInfo.setStaffAmenities(cedar, staff, version, STAFF);
    expect(set.version).toBe(version + 1);
    expect(set.staff).toMatchObject({ ...staff, updated_by: 'staff@example.org' });
    expect(set.dnr?.camping).toBe(true);
    await expect(stores.dnrInfo.setStaffAmenities(cedar, staff, version, STAFF)).rejects.toThrow(
      /changed this public land/,
    );

    // DNR drops Cedar Creek's camping and adds a boat ramp at Dixon Memorial.
    live = seedOf([
      row('CEDAR CREEK WMA', 'Cedar Creek WMA'),
      ...SEED.rows.slice(1),
      row('DIXON MEMORIAL WMA', 'Dixon Memorial WMA', { boat_ramp: true }),
    ]);
    const load = await stageFetch('wma-info', null, deps, STAFF);
    expect(load.preview.counts).toEqual({ added: 1, changed: 1, removed: 0, unchanged: 2 });
    expect(load.preview.changes.map((c) => c.label)).toEqual(['Dixon Memorial WMA', 'Cedar Creek WMA']);
    expect(load.preview.warnings).toEqual(['Set by staff, so DNR’s new values won’t show there: Cedar Creek WMA']);
    expect(load.preview.notMatched).toEqual(['Some State Park']);
    await applyLoad(load.id, deps, STAFF);

    const info = await stores.dnrInfo.forLands([cedar, idOf('Dixon Memorial WMA')]);
    expect(info.get(cedar)).toMatchObject({ camping: false, ada: true, boat_ramp: true });
    expect(info.get(idOf('Dixon Memorial WMA'))?.boat_ramp).toBe(true);

    // "Use DNR's values" again.
    const cleared = await stores.dnrInfo.setStaffAmenities(cedar, null, version + 1, STAFF);
    expect(cleared.staff).toBeNull();
    expect((await stores.dnrInfo.forLands([cedar])).get(cedar)?.camping).toBe(false);
    const audit = await stores.audit.list({ entity: 'publicLand', entityId: String(cedar) });
    expect(audit.entries.map((e) => e.action)).toEqual(['amenities.clear', 'amenities.set']);
  });

  it('is sent with the area page', async () => {
    await importWmaInfo(stores, SEED, georgiaProfile);
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
    const get = async (name: string): Promise<PublicLandDto> =>
      (await (await app.request(`/api/public-lands/${String(idOf(name))}`)).json()) as PublicLandDto;
    expect((await get('Cedar Creek WMA')).dnrInfo).toEqual({
      camping: true,
      ada: false,
      boat_ramp: false,
      dnr_url: 'https://georgiawildlife.com/cedar-creek-wma',
      lodging_url: 'https://georgiawildlife.com/cedar-creek-wma#accommodations',
      source_names: ['CEDAR CREEK WMA'],
    });
    expect((await get('Dixon Memorial WMA')).dnrInfo).toBeNull();
  });
});

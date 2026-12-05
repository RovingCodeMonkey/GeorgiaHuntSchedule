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
import { importWmaInfo, matchWmaInfo, seedWmaInfo } from '../../src/services/wma-info.js';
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

const files = (seed: WmaInfoSeed | null): WmaInfoSeedFiles => ({
  read: () => Promise.resolve(seed),
  write: () => Promise.reject(new Error('not in tests')),
});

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

  it('loads the committed file at start-up only when it changed', async () => {
    const logger = createLogger('error');
    expect(await seedWmaInfo(stores, files(null), georgiaProfile, logger)).toBe(false);
    expect(await seedWmaInfo(stores, files(SEED), georgiaProfile, logger)).toBe(true);
    expect(await seedWmaInfo(stores, files(SEED), georgiaProfile, logger)).toBe(false);

    const fixed = seedOf([row('CEDAR CREEK WMA', 'Cedar Creek WMA', { boat_ramp: true })]);
    expect(await seedWmaInfo(stores, files(fixed), georgiaProfile, logger)).toBe(true);
    const info = await stores.dnrInfo.forLands([...landIds.values()]);
    expect([...info.keys()]).toEqual([idOf('Cedar Creek WMA')]); // the old rows went with the old copy
    expect(info.get(idOf('Cedar Creek WMA'))?.boat_ramp).toBe(true);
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

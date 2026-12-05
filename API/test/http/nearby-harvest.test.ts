import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { countyKey } from '../../src/domain/county-graph.js';
import type { BearHarvestSeed, TurkeySpring } from '../../src/domain/county-harvest.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import type {
  CountyHarvestResponse,
  HuntSearchResponse,
  NearbyBearHarvest,
  NearbyTurkeyHarvest,
  PublicLandDto,
} from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

const PDF = 'https://georgiawildlife.com/bear-2025.pdf';
const SOURCE = { name: 'Georgia DNR North Georgia Black Bear Harvest Summary', url: 'https://georgiawildlife.com/' };

const season = (
  year: number,
  counties: [string, number][],
  wmas: [string, number][],
): BearHarvestSeed['seasons'][0] => {
  const sum = (rows: [string, number][]): number => rows.reduce((n, [, v]) => n + v, 0);
  return {
    season: year,
    pdf: PDF,
    county_table: 'all',
    county_subtotal: { female: 0, male: sum(counties) },
    wma_subtotal: { female: 0, male: sum(wmas) },
    counties: counties.map(([county, male]) => ({ county, female: 0, male })),
    wmas: wmas.map(([wma, male]) => ({ wma, female: 0, male })),
  };
};

const BEAR: BearHarvestSeed = {
  format: 'ga-hunts/bear-harvest/v1',
  source: { key: 'ga-bear-pdf', ...SOURCE },
  zones_source: PDF,
  zones: [
    { season: 2024, north: 499, central: 5, south: 95 },
    { season: 2025, north: 326, central: 7, south: 157 },
  ],
  seasons: [
    season(
      2025,
      [
        ['Lumpkin', 24],
        ['White', 7],
        ['Bartow', 2],
      ],
      [['Chestatee', 25]],
    ),
    season(
      2024,
      [
        ['Lumpkin', 16],
        ['White', 5],
        ['Bartow', 2],
      ],
      [['Chestatee', 22]],
    ),
  ],
};

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Chestatee WMA',
  counties: [],
  animal: 'Bear',
  weapon_type: 'Firearms',
  start_date: '2026-10-01',
  end_date: '2026-10-10',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'CHESTATEE WMA',
};

const at = (name: string): Partial<HuntInput> => ({ location_name: name, publicLandKey: name.toUpperCase() });
const HUNTS: Record<string, Partial<HuntInput>> = {
  chestateeBear: {},
  chestateeDeer: { animal: 'Deer' },
  allatoonaBear: at('Allatoona WMA'),
  dixonBear: at('Dixon Memorial WMA'),
  emptyBear: at('Empty WMA'),
  chestateeTurkey: { animal: 'Turkey' },
  allatoonaTurkey: { ...at('Allatoona WMA'), animal: 'Turkey' },
};

const TURKEY_SOURCE = {
  key: 'ga-gamecheck-turkey',
  name: 'Georgia DNR Turkey Harvest Map (Game Check)',
  url: 'https://example.test/turkey',
};
const spring = (year: number, lumpkin: number, chestatee: number, poults: number): TurkeySpring => ({
  format: 'ga-hunts/turkey-harvest/v1',
  source: TURKEY_SOURCE,
  spring: year,
  season: year - 1,
  fetched_at: '2026-06-01T00:00:00Z',
  counties: [
    { county: 'Lumpkin', gobblers: lumpkin, physio_region: '2' },
    { county: 'White', gobblers: 10, physio_region: '2' },
    { county: 'Bartow', gobblers: 20, physio_region: '1' },
  ],
  wmas: [
    { name: 'Chestatee WMA', tract: null, gobblers: chestatee, area_sq_mi: 30 },
    { name: 'Allatoona WMA', tract: null, gobblers: 2, area_sq_mi: 40 },
  ],
  brood: [
    { region: '2', hens: 100, poults },
    { region: '1', hens: 50, poults: 100 },
  ],
});

let stores: Stores;
const app = () =>
  createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });
const landIds = new Map<string, number>();

beforeAll(async () => {
  stores = memoryStores();
  const land = (name: string, counties: string[]) => ({
    name,
    locationType: 'WMA' as const,
    zones: [],
    counties,
    position: { lat: 34, lon: -84 },
  });
  await stores.publicLands.upsertLands([
    land('Chestatee WMA', ['Lumpkin', 'White']),
    land('Allatoona WMA', ['Bartow']),
    land('Dixon Memorial WMA', ['Ware']),
    land('Empty WMA', ['Nowhere']),
  ]);
  for (const l of await stores.publicLands.listDetailed()) landIds.set(l.name, l.id);
  await stores.areaHarvest.replaceBear(BEAR, new Map([['Chestatee', landIds.get('Chestatee WMA') ?? 0]]));
  const turkeyLands = new Map([
    ['Chestatee WMA', landIds.get('Chestatee WMA') ?? 0],
    ['Allatoona WMA', landIds.get('Allatoona WMA') ?? 0],
  ]);
  await stores.areaHarvest.replaceTurkeySpring(spring(2025, 36, 8, 150), turkeyLands);
  await stores.areaHarvest.replaceTurkeySpring(spring(2026, 44, 12, 170), turkeyLands);
  // Every county 100 sq mi, so bears per 100 sq mi = bears a year.
  await stores.areaHarvest.fillCountyAreas(
    new Map(['Lumpkin', 'White', 'Bartow', 'Ware', 'Nowhere'].map((c) => [countyKey(c), 100])),
  );
  await stores.zoneMaps.replace('bear-zones', {
    format: 1,
    seasonStartYear: 2026,
    source: { file: '2026.pdf', page: 16 },
    zones: [{ name: 'Southern', color: '#888888', locationName: 'Southern Zone (Bear)', counties: ['Ware'] }],
  });
  await stores.hunts.importSeason({
    seasonStartYear: 2026,
    sourceFile: '2026.pdf',
    fileSha256: '2026',
    llmCalls: 0,
    warnings: [],
    records: Object.entries(HUNTS).map(([label, row]) => ({ ...base, ...row, source_text: label })),
  });
});
afterAll(async () => {
  await stores.close();
});

async function search(body: object): Promise<HuntSearchResponse> {
  const res = await app().request('/api/hunts/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ season: [2026], ...body }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as HuntSearchResponse;
}

const CHESTATEE: NearbyBearHarvest = {
  animal: 'Bear',
  level_range: ['moderate', 'high'],
  counties: [
    {
      name: 'Lumpkin',
      level: 'high',
      per_year: 20,
      per_100_sq_mi: 20,
      seasons: [
        { season: 2025, harvested: 24 },
        { season: 2024, harvested: 16 },
      ],
    },
    {
      name: 'White',
      level: 'moderate',
      per_year: 6,
      per_100_sq_mi: 6,
      seasons: [
        { season: 2025, harvested: 7 },
        { season: 2024, harvested: 5 },
      ],
    },
  ],
  land: {
    per_year: 23.5,
    seasons: [
      { season: 2025, harvested: 25 },
      { season: 2024, harvested: 22 },
    ],
    source_names: ['Chestatee'],
  },
  zone: null,
  source: SOURCE,
};

describe('bear harvest around an area', () => {
  it('comes with Bear hunts at a public land, never with other animals there', async () => {
    const byLabel = new Map((await search({})).hunts.map((h) => [h.source_text, h.nearby_harvest]));
    expect(byLabel.get('chestateeBear')).toEqual(CHESTATEE);
    expect(byLabel.get('chestateeDeer')).toBeNull();
    expect(byLabel.get('allatoonaBear')?.level_range).toEqual(['low', 'low']);
    expect(byLabel.get('emptyBear')).toBeNull();
  });

  it('gives the zone’s total where DNR reports no county figures', async () => {
    const hunt = (await search({})).hunts.find((h) => h.source_text === 'dixonBear');
    expect(hunt?.nearby_harvest).toMatchObject({
      level_range: null,
      counties: [{ name: 'Ware', level: null, per_year: null, per_100_sq_mi: null, seasons: [] }],
      land: null,
      zone: { region: 'south', per_year: 126 },
    });
  });

  it('sorts by it: highest county level, then birds on the land; other hunts last both ways', async () => {
    const order = async (sort: string): Promise<string[]> =>
      (await search({ sort: [sort] })).hunts.map((h) => h.source_text);
    // Bear and turkey levels rank alike: Chestatee High for both, Allatoona Moderate (turkey) and Low (bear).
    expect(await order('-nearby_harvest')).toEqual([
      'chestateeBear',
      'chestateeTurkey',
      'allatoonaTurkey',
      'allatoonaBear',
      'dixonBear',
      'chestateeDeer',
      'emptyBear',
    ]);
    expect(await order('nearby_harvest')).toEqual([
      'dixonBear',
      'allatoonaBear',
      'allatoonaTurkey',
      'chestateeTurkey',
      'chestateeBear',
      'chestateeDeer',
      'emptyBear',
    ]);
  });

  it('comes with the area page’s land, per animal', async () => {
    const res = await app().request(`/api/public-lands/${String(landIds.get('Chestatee WMA'))}`);
    expect(((await res.json()) as PublicLandDto).nearbyHarvest).toEqual({ bear: CHESTATEE, turkey: CHESTATEE_TURKEY });
    const empty = await app().request(`/api/public-lands/${String(landIds.get('Empty WMA'))}`);
    expect(((await empty.json()) as PublicLandDto).nearbyHarvest).toEqual({ bear: null, turkey: null });
  });
});

// Counties are 100 sq mi: Lumpkin 40 gobblers a spring is 0.4 per sq mi (High), White 10 is 0.1 (Low).
const CHESTATEE_TURKEY: NearbyTurkeyHarvest = {
  animal: 'Turkey',
  level_range: ['low', 'high'],
  counties: [
    {
      name: 'Lumpkin',
      level: 'high',
      per_year: 40,
      per_sq_mi: 0.4,
      springs: [
        { spring: 2026, harvested: 44 },
        { spring: 2025, harvested: 36 },
      ],
    },
    {
      name: 'White',
      level: 'low',
      per_year: 10,
      per_sq_mi: 0.1,
      springs: [
        { spring: 2026, harvested: 10 },
        { spring: 2025, harvested: 10 },
      ],
    },
  ],
  // 10 a spring on 30 sq mi: enough for a number and a rate.
  land: {
    kind: 'count',
    per_year: 10,
    per_sq_mi: 0.33,
    springs: [
      { spring: 2026, harvested: 12 },
      { spring: 2025, harvested: 8 },
    ],
    source_names: ['Chestatee WMA'],
  },
  brood: [
    {
      region: '2',
      region_name: 'Blue Ridge',
      survey_year: 2026,
      poults_per_hen: 1.7,
      average_per_hen: 1.6,
      average_years: 2,
    },
  ],
  source: { name: TURKEY_SOURCE.name, url: TURKEY_SOURCE.url },
};

describe('turkey harvest around an area', () => {
  it('comes with Turkey hunts at a public land, with Game Check on the land and the brood survey', async () => {
    const byLabel = new Map((await search({})).hunts.map((h) => [h.source_text, h.nearby_harvest]));
    expect(byLabel.get('chestateeTurkey')).toEqual(CHESTATEE_TURKEY);
    expect(byLabel.get('chestateeBear')?.animal).toBe('Bear');
  });

  it('says “a few” for fewer than five gobblers a spring on the land, with no rate', async () => {
    const hunt = (await search({})).hunts.find((h) => h.source_text === 'allatoonaTurkey');
    expect(hunt?.nearby_harvest).toMatchObject({
      animal: 'Turkey',
      level_range: ['moderate', 'moderate'],
      land: { kind: 'few', per_year: 2, per_sq_mi: null },
      brood: [{ region: '1', region_name: 'Ridge and Valley', poults_per_hen: 2 }],
    });
  });
});

describe('GET /api/county-harvest', () => {
  const get = async (query: string) => app().request(`/api/county-harvest${query}`);

  it('gives every county DNR reports for bear, per 100 sq mi, with levels and the source', async () => {
    const res = await get('?animal=Bear');
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBeTruthy();
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const body = (await res.json()) as CountyHarvestResponse;
    expect(body).toMatchObject({ animal: 'Bear', unit: 'bears_per_100_sq_mi', source: SOURCE });
    expect(body.levels.map((l) => l.level)).toEqual(['high', 'moderate', 'low', 'rare']);
    expect(body.counties.map((c) => [c.county, c.level, c.rate])).toEqual([
      ['Bartow', 'low', 2],
      ['Lumpkin', 'high', 20],
      ['White', 'moderate', 6],
    ]);
    expect(body.counties[1]?.years).toEqual([
      { year: 2025, harvested: 24 },
      { year: 2024, harvested: 16 },
    ]);
  });

  it('gives turkey per sq mi, its years as springs', async () => {
    const body = (await (await get('?animal=Turkey')).json()) as CountyHarvestResponse;
    expect(body.unit).toBe('gobblers_per_sq_mi');
    expect(body.counties.map((c) => [c.county, c.level, c.rate])).toEqual([
      ['Bartow', 'moderate', 0.2],
      ['Lumpkin', 'high', 0.4],
      ['White', 'low', 0.1],
    ]);
    expect(body.counties[1]?.years[0]).toEqual({ year: 2026, harvested: 44 });
  });

  it('refuses other animals', async () => {
    expect((await get('?animal=Deer')).status).toBe(400);
    expect((await get('')).status).toBe(400);
  });
});

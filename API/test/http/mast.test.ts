import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  MAST_FORMAT,
  MAST_SOURCE_KEY,
  MastSeedSchema,
  type MastRating,
  type MastRatings,
  type MastSeed,
  type MastSurvey,
} from '../../src/domain/mast.js';
import type { MastSeedFiles } from '../../src/domain/seed.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import type { HuntSearchResponse, PublicLandDto } from '../../src/http/rpc.js';
import { readMast } from '../../src/infra/data/mast-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { matchMastRoutes, seedMast } from '../../src/services/mast.js';
import { memoryStores } from '../helpers/stores.js';

const PDF = 'https://georgiawildlife.com/mast-2026.pdf';
const r = (
  white_oak: MastRating | null,
  red_oak: MastRating | null,
  chestnut_oak: MastRating | null,
  total_oak: MastRating | null,
  hickory: MastRating | null,
): MastRatings => ({ white_oak, red_oak, chestnut_oak, total_oak, hickory });

const survey = (season: number, routes: Record<string, MastRatings>): MastSurvey => ({
  season,
  surveyed_on: `${String(season)}-09-08`,
  pdf: PDF,
  routes: Object.entries(routes).map(([route, ratings]) => ({ route, ...ratings })),
  ecoregions: [{ ecoregion: 'blue_ridge', ...r('Good', 'Fair', 'Fair', 'Good', 'Fair') }],
  north_georgia: r('Good', 'Fair', 'Fair', 'Good', 'Fair'),
});

const SEED: MastSeed = {
  format: MAST_FORMAT,
  source: { key: MAST_SOURCE_KEY, name: 'Georgia DNR acorn survey', url: 'https://georgiawildlife.com/bear-info' },
  routes: [
    { route: 'Cohutta, Watson Gap', wma: 'Cohutta WMA', counties: [] },
    { route: 'Cohutta, West Cowpen', wma: 'Cohutta WMA', counties: [] },
    { route: 'Allatoona', wma: 'Allatoona WMA', counties: [] },
    { route: 'Lake Burton, Highway', wma: 'Lake Burton WMA', counties: [] },
    { route: 'Blue Ridge Lake', wma: null, counties: ['Fannin'] },
  ],
  surveys: [
    survey(2025, { 'Cohutta, Watson Gap': r('Good', 'Good', 'Good', 'Good', 'Good') }),
    survey(2026, {
      'Cohutta, Watson Gap': r('Poor', 'Poor', 'Poor', 'Poor', 'Poor'),
      'Cohutta, West Cowpen': r('Good', 'Good', 'Good', 'Good', 'Good'),
      Allatoona: r('Poor', 'Poor', 'Poor', 'Poor', null),
      'Blue Ridge Lake': r('Poor', 'Fair', 'Poor', 'Poor', 'Poor'),
    }),
  ],
};

let stores: Stores;
const landIds = new Map<string, number>();
const idOf = (name: string): number => landIds.get(name) ?? 0;
const files = (seed: MastSeed | null): MastSeedFiles => ({ read: () => Promise.resolve(seed) });
const logger = createLogger('error');

beforeEach(async () => {
  stores = memoryStores();
  const land = (name: string, counties: string[], locationType: 'WMA' | 'VPA' = 'WMA') => ({
    name,
    locationType,
    zones: [],
    counties,
    position: { lat: 34.8, lon: -84.5 },
  });
  await stores.publicLands.upsertLands([
    land('Cohutta WMA', ['Murray', 'Fannin', 'Gilmer']),
    land('Allatoona WMA', ['Bartow', 'Cherokee']),
    land('Blue Ridge WMA', ['Fannin', 'Union', 'Lumpkin']),
    land('Fannin Farm VPA', ['Fannin'], 'VPA'),
  ]);
  landIds.clear();
  for (const l of await stores.publicLands.listDetailed()) landIds.set(l.name, l.id);
});

describe('acorn survey seed', () => {
  it('refuses a survey route missing from the route table, and a route with both a WMA and counties', () => {
    const bad = { ...SEED, surveys: [survey(2026, { Nowhere: r('Good', null, null, 'Good', null) })] };
    expect(MastSeedSchema.safeParse(bad).success).toBe(false);
    const both = { ...SEED, routes: [{ route: 'X', wma: 'X WMA', counties: ['Fannin'] }], surveys: [] };
    expect(MastSeedSchema.safeParse(both).success).toBe(false);
  });

  it('parses the committed file', async () => {
    const seed = await readMast('seed');
    expect(seed?.surveys.map((s) => s.season)).toContain(2026);
  });

  it('links WMA routes to their land, and region routes to the WMAs in their counties', async () => {
    const { links, unmatched } = await matchMastRoutes(stores, SEED, georgiaProfile);
    expect(links).toEqual(
      expect.arrayContaining([
        { route: 'Cohutta, Watson Gap', landId: idOf('Cohutta WMA'), relation: 'own' },
        { route: 'Allatoona', landId: idOf('Allatoona WMA'), relation: 'own' },
        { route: 'Blue Ridge Lake', landId: idOf('Cohutta WMA'), relation: 'nearby' },
        { route: 'Blue Ridge Lake', landId: idOf('Blue Ridge WMA'), relation: 'nearby' },
      ]),
    );
    expect(links.some((l) => l.landId === idOf('Fannin Farm VPA'))).toBe(false); // WMAs only
    expect(unmatched).toEqual(['Lake Burton, Highway']);
  });

  it('loads at start-up only when the file changed', async () => {
    expect(await seedMast(stores, files(null), georgiaProfile, logger)).toBe(false);
    expect(await seedMast(stores, files(SEED), georgiaProfile, logger)).toBe(true);
    expect(await seedMast(stores, files(SEED), georgiaProfile, logger)).toBe(false);
    expect(await stores.mast.seasons()).toEqual([2025, 2026]);
    const next = { ...SEED, surveys: SEED.surveys.slice(1) };
    expect(await seedMast(stores, files(next), georgiaProfile, logger)).toBe(true);
    expect(await stores.mast.seasons()).toEqual([2026]);
  });
});

describe('acorn survey in responses', () => {
  const app = () =>
    createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger,
      profile: georgiaProfile,
      llm: null,
      stores,
    });
  const land = async (name: string): Promise<PublicLandDto> =>
    (await (await app().request(`/api/public-lands/${String(idOf(name))}`)).json()) as PublicLandDto;

  beforeEach(async () => {
    await seedMast(stores, files(SEED), georgiaProfile, logger);
  });

  it('gives an area its own routes first, then region routes, with last year and the region totals', async () => {
    const mast = (await land('Cohutta WMA')).mast;
    expect(mast).toMatchObject({
      season: 2026,
      surveyed_on: '2026-09-08',
      pdf: PDF,
      source: { name: 'Georgia DNR acorn survey', url: 'https://georgiawildlife.com/bear-info' },
      north_georgia: r('Good', 'Fair', 'Fair', 'Good', 'Fair'),
      ecoregions: [{ ecoregion: 'blue_ridge', name: 'Blue Ridge ("Mountain Region")' }],
    });
    expect(mast?.routes.map((x) => [x.route, x.relation, x.ratings.total_oak])).toEqual([
      ['Cohutta, Watson Gap', 'own', 'Poor'],
      ['Cohutta, West Cowpen', 'own', 'Good'],
      ['Blue Ridge Lake', 'nearby', 'Poor'],
    ]);
    expect(mast?.previous).toEqual({
      season: 2025,
      routes: [{ route: 'Cohutta, Watson Gap', relation: 'own', ratings: r('Good', 'Good', 'Good', 'Good', 'Good') }],
    });
    expect((await land('Allatoona WMA')).mast?.routes[0]?.ratings.hickory).toBeNull(); // blank in DNR's table
    expect((await land('Fannin Farm VPA')).mast).toBeNull();
  });

  it("puts the hunt year's survey on Bear hunts only", async () => {
    const hunt = (animal: string, season: number): HuntInput => ({
      location_type: 'WMA',
      location_name: 'Cohutta WMA',
      counties: [],
      animal,
      weapon_type: 'Firearms',
      start_date: `${String(season)}-12-01`,
      end_date: `${String(season)}-12-05`,
      specifications: [],
      bag_limit_notes: '',
      source_page: 1,
      source_text: `${animal} ${String(season)}`,
      publicLandKey: 'COHUTTA WMA',
    });
    for (const season of [2024, 2026]) {
      await stores.hunts.importSeason({
        seasonStartYear: season,
        sourceFile: `${String(season)}.pdf`,
        fileSha256: String(season),
        llmCalls: 0,
        warnings: [],
        records: [hunt('Bear', season), hunt('Deer', season)],
      });
    }
    const res = await app().request('/api/hunts/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ season: ['2026', '2024'], public_land: [String(idOf('Cohutta WMA'))] }),
    });
    const body = (await res.json()) as HuntSearchResponse;
    const of = (animal: string, season: number) =>
      body.hunts.find((h) => h.animal === animal && h.season_start_year === season)?.acorns;
    expect(of('Bear', 2026)).toEqual({
      season: 2026,
      surveyed_on: '2026-09-08',
      pdf: PDF,
      routes: [
        { route: 'Cohutta, Watson Gap', relation: 'own', total_oak: 'Poor' },
        { route: 'Cohutta, West Cowpen', relation: 'own', total_oak: 'Good' },
        { route: 'Blue Ridge Lake', relation: 'nearby', total_oak: 'Poor' },
      ],
      north_georgia: 'Good',
    });
    expect(of('Deer', 2026)).toBeNull();
    expect(of('Bear', 2024)).toBeNull(); // no survey that year
  });
});

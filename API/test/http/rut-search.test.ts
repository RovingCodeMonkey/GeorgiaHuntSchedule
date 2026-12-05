import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import type { CalendarResponse, HuntLocations, HuntSearchResponse, PublicLandDto } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Cedar Creek WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: null,
  end_date: null,
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'CEDAR CREEK WMA',
};

/** Hunt rows by label (kept in source_text). */
const HUNTS: Record<string, Partial<HuntInput>> = {
  // Jasper/Putnam peak Oct 27, Jones Nov 3: this one is in Jones's peak and Jasper/Putnam's post-rut.
  cedarFirearms: { weapon_type: 'Firearms', start_date: '2026-11-10', end_date: '2026-11-12' },
  // Pre-rut everywhere at Cedar Creek (Jasper/Putnam Sep 29–Oct 12, Jones Oct 6–19).
  cedarArchery: { start_date: '2026-09-12', end_date: '2026-10-09' },
  cedarBear: { animal: 'Bear', start_date: '2026-11-10', end_date: '2026-11-12' },
  cedarUndated: { weapon_type: 'Primitive', specifications: ['Dates Not Published'] },
  // Seminole peaks Dec 22: peak breeding Dec 22–Jan 4, post-rut Jan 5–18.
  seminoleFirearms: {
    location_name: 'Lake Seminole WMA',
    publicLandKey: 'LAKE SEMINOLE WMA',
    weapon_type: 'Firearms',
    start_date: '2026-12-26',
    end_date: '2027-01-10',
  },
  bareDeer: { location_name: 'Bare WMA', publicLandKey: 'BARE WMA', start_date: '2026-11-01', end_date: '2026-11-30' },
  statewideDeer: {
    location_type: 'Statewide',
    location_name: 'Statewide',
    publicLandKey: null,
    start_date: '2026-10-17',
    end_date: '2027-01-11',
  },
};

let stores: Stores;
const ids = new Map<string, number>();
const app = () =>
  createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });

beforeAll(async () => {
  stores = memoryStores();
  await stores.rut.replace({
    format: 'ga-hunts/rut/v1',
    source: { key: 'test', name: 'Rut map', url: 'https://georgiawildlife.com/rut-map' },
    counties: [
      { county: 'Jasper', peak_start: '10-27', low_sample: false },
      { county: 'Putnam', peak_start: '10-27', low_sample: false },
      { county: 'Jones', peak_start: '11-03', low_sample: false },
      { county: 'Seminole', peak_start: '12-22', low_sample: false },
      { county: 'Decatur', peak_start: '12-22', low_sample: true }, // made low-sample for the test
    ],
  });
  await stores.publicLands.upsertLands([
    {
      name: 'Cedar Creek WMA',
      locationType: 'WMA',
      zones: [],
      counties: ['Jones', 'Jasper', 'Putnam'],
      position: { lat: 33.2, lon: -83.5 },
    },
    {
      name: 'Lake Seminole WMA',
      locationType: 'WMA',
      zones: [],
      counties: ['Seminole', 'Decatur'],
      position: { lat: 30.8, lon: -84.8 },
    },
    { name: 'Bare WMA', locationType: 'WMA', zones: [], counties: ['Nowhere'], position: { lat: 32, lon: -83 } },
  ]);
  await stores.hunts.importSeason({
    seasonStartYear: 2026,
    sourceFile: '2026.pdf',
    fileSha256: '2026',
    llmCalls: 0,
    warnings: [],
    records: Object.entries(HUNTS).map(([label, row]) => ({ ...base, ...row, source_text: label })),
  });
  for (const h of (await stores.hunts.searchHunts({}, { limit: 1000 })).hunts) ids.set(h.source_text, h.id);
});
afterAll(async () => {
  await stores.close();
});

const post = (path: string, body: object) =>
  app().request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function found(body: object): Promise<string[]> {
  const res = await post('/api/hunts/search', { season: [2026], scope: 'public', ...body });
  expect(res.status).toBe(200);
  return ((await res.json()) as HuntSearchResponse).hunts.map((h) => h.source_text).sort();
}

describe('rut_stage search filter', () => {
  it('keeps Deer hunts open during the stage at any part of their area, never undated ones', async () => {
    expect(await found({ rut_stage: ['peak'] })).toEqual(['cedarFirearms', 'seminoleFirearms']);
    expect(await found({ rut_stage: ['post'] })).toEqual(['cedarFirearms', 'seminoleFirearms']);
    expect(await found({ rut_stage: ['pre'] })).toEqual(['cedarArchery']);
    expect(await found({ rut_stage: ['chasing', 'second'] })).toEqual([]);
  });

  it('needs the stage on a day inside the search window too', async () => {
    // Seminole's hunt is open Dec 26–Jan 10: peak until Jan 4, post-rut from Jan 5.
    expect(await found({ rut_stage: ['peak'], start_date: '2027-01-05' })).toEqual([]);
    expect(await found({ rut_stage: ['post'], start_date: '2027-01-05' })).toEqual(['seminoleFirearms']);
    expect(await found({ rut_stage: ['peak'], end_date: '2026-12-31' })).toEqual(['cedarFirearms', 'seminoleFirearms']);
  });

  it('returns only Deer hunts, whatever the Animal filter', async () => {
    expect(await found({ rut_stage: ['peak'], animal: ['Bear'] })).toEqual([]);
    expect(await found({ rut_stage: ['peak'], animal: ['Bear', 'Deer'] })).toEqual([
      'cedarFirearms',
      'seminoleFirearms',
    ]);
  });

  it('refuses the Statewide side and unknown stages', async () => {
    const statewide = await post('/api/hunts/search', { scope: 'statewide', rut_stage: ['peak'] });
    expect(statewide.status).toBe(400);
    expect(((await statewide.json()) as { error: { code: string } }).error.code).toBe('VALIDATION_FAILED');
    expect((await post('/api/hunts/search', { rut_stage: ['rutting'] })).status).toBe(400);
    expect((await app().request('/api/hunts?rut_stage=peak&rut_stage=post&season=2026')).status).toBe(200);
  });

  it('filters the map, the calendar and the export the same way', async () => {
    const locations = await post('/api/hunts/locations/search', { season: [2026], rut_stage: ['pre'] });
    const features = ((await locations.json()) as HuntLocations).features;
    expect(features.map((f) => f.properties.name)).toEqual(['Cedar Creek WMA']);
    expect(features[0]?.properties.rut?.parts.map((p) => p.peak_start)).toEqual(['10-27', '11-03']);

    // A land's point carries its rut only when it has matching Deer hunts.
    const bear = await post('/api/hunts/locations/search', { season: [2026], animal: ['Bear'] });
    const bearPoints = ((await bear.json()) as HuntLocations).features;
    expect(bearPoints.map((f) => [f.properties.name, f.properties.rut])).toEqual([['Cedar Creek WMA', null]]);

    const calendar = await post('/api/hunts/calendar/search', {
      season: [2026],
      rut_stage: ['peak'],
      from: '2026-11-01',
      to: '2026-11-30',
    });
    const events = ((await calendar.json()) as CalendarResponse).events;
    expect(events.map((e) => [e.date, e.kind, e.animal, e.weapon_type])).toEqual([
      ['2026-11-10', 'open', 'Deer', 'Firearms'],
      ['2026-11-12', 'close', 'Deer', 'Firearms'],
    ]);

    const csv = await (await post('/api/hunts/export', { season: [2026], rut_stage: ['pre'], format: 'csv' })).text();
    expect(csv.trim().split('\n')).toHaveLength(2); // header + cedarArchery
  });
});

describe('rut on hunts and areas', () => {
  it('gives Deer hunts at a public land one part per peak week, and nothing to others', async () => {
    const res = await post('/api/hunts/search', { season: [2026], sort: ['start_date'] });
    const byLabel = new Map(((await res.json()) as HuntSearchResponse).hunts.map((h) => [h.source_text, h.rut]));
    expect(byLabel.get('cedarFirearms')).toEqual({
      parts: [
        { peak_start: '10-27', counties: ['Jasper', 'Putnam'], low_sample: false },
        { peak_start: '11-03', counties: ['Jones'], low_sample: false },
      ],
    });
    // Same week, but the low-sample county is its own part, so "Less certain" sits only on it.
    expect(byLabel.get('seminoleFirearms')).toEqual({
      parts: [
        { peak_start: '12-22', counties: ['Seminole'], low_sample: false },
        { peak_start: '12-22', counties: ['Decatur'], low_sample: true },
      ],
    });
    expect(byLabel.get('cedarBear')).toBeNull();
    expect(byLabel.get('bareDeer')).toBeNull();
    expect(byLabel.get('statewideDeer')).toBeNull();
  });

  it('gives the area page the land’s rut, or null without rut data', async () => {
    const { hunts } = await stores.hunts.searchHunts({}, { limit: 1000 });
    const landOf = (label: string) => String(hunts.find((h) => h.source_text === label)?.publicLandId ?? 0);
    const land = async (label: string) =>
      (await (await app().request(`/api/public-lands/${landOf(label)}`)).json()) as PublicLandDto;
    expect((await land('cedarFirearms')).rut?.parts.map((p) => p.peak_start)).toEqual(['10-27', '11-03']);
    expect((await land('bareDeer')).rut).toBeNull();
  });

  it('sorts by the land’s earliest peak week, hunts without one last either way', async () => {
    const order = async (sort: string) => {
      const res = await post('/api/hunts/search', { season: [2026], sort: [sort, 'start_date'] });
      return ((await res.json()) as HuntSearchResponse).hunts.map((h) => h.source_text);
    };
    const withRut = ['cedarArchery', 'cedarFirearms', 'cedarUndated', 'seminoleFirearms'];
    const ascending = await order('rut');
    expect(ascending.slice(0, 4)).toEqual(withRut);
    expect(ascending.slice(4).sort()).toEqual(['bareDeer', 'cedarBear', 'statewideDeer']);
    const descending = await order('-rut');
    expect(descending.slice(0, 4)).toEqual(['seminoleFirearms', 'cedarArchery', 'cedarFirearms', 'cedarUndated']);
  });

  it('keeps the ids it was given', () => {
    expect(ids.size).toBe(Object.keys(HUNTS).length);
  });
});

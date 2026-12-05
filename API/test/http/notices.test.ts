import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import type { CountyNoticesResponse, HuntSearchResponse, PublicLandDto } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Grand Bay WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2027-01-11',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'GRAND BAY WMA',
};

/** Hunt rows by label (kept in source_text). */
const HUNTS: Record<string, Partial<HuntInput>> = {
  grandBayDeer: {},
  grandBayBear: { animal: 'Bear' },
  cedarDeer: { location_name: 'Cedar Creek WMA', publicLandKey: 'CEDAR CREEK WMA' },
  cyanZone: { location_type: 'County Zone', location_name: 'Zone Cyan', publicLandKey: null },
  grayZone: { location_type: 'County Zone', location_name: 'Zone Gray', publicLandKey: null },
  dogDeer: {
    location_type: 'County Zone',
    location_name: 'Dog-Deer Permit Counties',
    publicLandKey: null,
    counties: ['Colquitt', 'Cook'],
  },
  statewide: { location_type: 'Statewide', location_name: 'Statewide', publicLandKey: null },
};

let stores: Stores;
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
  await stores.notices.replace({
    kind: 'cwd',
    name: 'Chronic Wasting Disease Management Area',
    source_url: 'https://georgiawildlife.com/CWD',
    as_of: '2026-11-13',
    counties: [
      { county: 'Lowndes', since: null },
      { county: 'Lanier', since: null },
      { county: 'Cook', since: '2026-11-13' },
    ],
  });
  await stores.publicLands.upsertLands([
    {
      name: 'Grand Bay WMA',
      locationType: 'WMA',
      zones: [],
      counties: ['Lowndes', 'Lanier', 'Berrien'],
      position: { lat: 30.9, lon: -83.2 },
    },
    {
      name: 'Cedar Creek WMA',
      locationType: 'WMA',
      zones: [],
      counties: ['Jones', 'Jasper'],
      position: { lat: 33.2, lon: -83.5 },
    },
  ]);
  await stores.zoneMaps.replace('deer-zones', {
    format: 1,
    seasonStartYear: 2026,
    source: { file: '2026.pdf', page: 1 },
    zones: [
      { name: 'Cyan', color: '#00ffff', locationName: 'Zone Cyan', counties: ['Cook', 'Tift'] },
      { name: 'Gray', color: '#888888', locationName: 'Zone Gray', counties: ['Fulton'] },
    ],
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

async function noticesByHunt(): Promise<Record<string, unknown>> {
  const res = await app().request('/api/hunts/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ season: [2026], limit: 100 }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as HuntSearchResponse;
  return Object.fromEntries(body.hunts.map((h) => [h.source_text, h.notices]));
}

describe('CWD notices', () => {
  it('flags Deer hunts whose land, listed counties, zone or the whole state touches the CWD area', async () => {
    expect(await noticesByHunt()).toEqual({
      grandBayDeer: [{ kind: 'cwd', counties: ['Lanier', 'Lowndes'] }],
      grandBayBear: [], // deer only
      cedarDeer: [],
      cyanZone: [{ kind: 'cwd', counties: ['Cook'] }],
      grayZone: [],
      dogDeer: [{ kind: 'cwd', counties: ['Cook'] }],
      statewide: [{ kind: 'cwd', counties: ['Cook', 'Lanier', 'Lowndes'] }],
    });
  });

  it('lists a land’s notices on its area page', async () => {
    const res = await app().request('/api/public-lands/1');
    expect(res.status).toBe(200);
    expect(((await res.json()) as PublicLandDto).notices).toEqual([{ kind: 'cwd', counties: ['Lanier', 'Lowndes'] }]);
    const cedar = (await (await app().request('/api/public-lands/2')).json()) as PublicLandDto;
    expect(cedar.notices).toEqual([]);
  });

  it('serves the counties for the map, revalidated by ETag', async () => {
    const res = await app().request('/api/county-notices');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(res.headers.get('ETag')).toBeTruthy();
    expect((await res.json()) as CountyNoticesResponse).toEqual({
      notices: [
        {
          kind: 'cwd',
          source_url: 'https://georgiawildlife.com/CWD',
          counties: [
            { county: 'Cook', since: '2026-11-13' },
            { county: 'Lanier', since: null },
            { county: 'Lowndes', since: null },
          ],
        },
      ],
    });
  });
});

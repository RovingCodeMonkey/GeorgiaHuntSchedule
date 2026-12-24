import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { buildHuntExport } from '../../src/services/hunt-export.js';
import { listAll, memoryStores } from '../helpers/stores.js';

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Cedar Creek WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-11-10',
  end_date: '2026-11-12',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: 'deer',
  publicLandKey: 'CEDAR CREEK WMA',
};

let stores: Stores;
let landId: number;

beforeAll(async () => {
  stores = memoryStores();
  await stores.rut.replace({
    format: 'ga-hunts/rut/v1',
    source: { key: 'test', name: 'Rut map', url: 'https://georgiawildlife.com/rut-map' },
    counties: [
      { county: 'Jasper', peak_start: '10-27', low_sample: false },
      { county: 'Putnam', peak_start: '10-27', low_sample: false },
      { county: 'Decatur', peak_start: '12-22', low_sample: true },
    ],
  });
  await stores.notices.replace({
    kind: 'cwd',
    name: 'Chronic Wasting Disease Management Area',
    source_url: 'https://georgiawildlife.com/CWD',
    as_of: '2026-07-01',
    counties: [{ county: 'Decatur', since: null }],
  });
  await stores.publicLands.upsertLands([
    {
      name: 'Cedar Creek WMA',
      locationType: 'WMA',
      zones: [],
      counties: ['Jasper', 'Putnam', 'Decatur'],
      position: null,
    },
  ]);
  await stores.hunts.importSeason({
    seasonStartYear: 2026,
    sourceFile: '2026.pdf',
    fileSha256: '2026',
    llmCalls: 0,
    warnings: [],
    records: [
      base,
      { ...base, animal: 'Turkey', source_text: 'turkey' },
      {
        ...base,
        location_type: 'Statewide',
        location_name: 'Statewide',
        publicLandKey: null,
        source_text: 'statewide',
      },
    ],
  });
  landId = (await listAll(stores)).find((h) => h.publicLandId !== null)?.publicLandId ?? 0;
});
afterAll(async () => {
  await stores.close();
});

/** Every row of the Excel file by its source text: the last three columns. */
async function lastColumns(env: Record<string, string>): Promise<Record<string, unknown[]>> {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', ...env }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
  });
  const res = await app.request('/api/hunts/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format: 'xlsx' }),
  });
  expect(res.status).toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await res.arrayBuffer());
  const rows = (book.worksheets[0]?.getSheetValues() ?? []) as unknown[][];
  const header = rows[1] ?? [];
  const first = header.indexOf('Peak rut (est.)');
  expect(header.slice(first)).toEqual(['Peak rut (est.)', 'Notices', 'Area page']);
  const text = header.indexOf('Source Text');
  return Object.fromEntries(
    rows.slice(2).map((row) => [String(row[text]), [0, 1, 2].map((i) => row[first + i] ?? null)]),
  );
}

const CWD = 'Chronic Wasting Disease (CWD) Management Area';

describe('the export columns an assistant plans from', () => {
  it('gives each peak week with its counties, the notices and the area page, for deer; a turkey hunt only the page', async () => {
    const page = `https://hunts.example/hunt/georgia/area/${String(landId)}-cedar-creek-wma`;
    expect(await lastColumns({ APP_URL: 'https://hunts.example' })).toEqual({
      deer: ['2026-10-27 to 2026-11-09 (Jasper, Putnam); 2026-12-22 to 2027-01-04 (Decatur), less certain', CWD, page],
      turkey: [null, null, page],
      statewide: [null, CWD, null],
    });
  });

  it('leaves the area page empty on a site without a public address', async () => {
    expect((await lastColumns({})).deer?.[2]).toBeNull();
  });

  it('guards the new columns against formulas in CSV', async () => {
    const hunts = (await listAll(stores)).filter((h) => h.source_text === 'deer');
    const [id] = hunts.map((h) => h.id);
    const file = await buildHuntExport({
      format: 'csv',
      hunts,
      columns: ['notices', 'area-page'],
      antlers: new Map(),
      ruts: new Map(),
      notices: new Map([[id ?? 0, ['=1+1']]]),
      areaPages: new Map([[landId, '@home']]),
    });
    expect(Buffer.from(file).toString()).toContain(",'=1+1,'@home");
  });
});

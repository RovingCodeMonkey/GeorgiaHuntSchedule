import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntBookletDto, LandBookletDto } from '../../src/domain/booklet.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import type { HuntSearchResponse } from '../../src/http/routes/hunts.js';
import { createLogger } from '../../src/lib/logger.js';
import { storeBooklet } from '../../src/services/booklet.js';
import { bookletOf } from '../../src/services/pipeline.js';
import { memoryStores } from '../helpers/stores.js';

const SHA = 'c'.repeat(64);

const record = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: '2025-10-18',
  end_date: '2025-10-31',
  specifications: [],
  bag_limit_notes: '',
  source_page: 30,
  source_text: 'HC Oct. 18-31',
  publicLandKey: 'ALLATOONA WMA',
  ...overrides,
});

describe('booklet routes', () => {
  let stores: Stores;
  let app: ReturnType<typeof createApp>;
  let linked: number;
  let unlinked: number;
  let landId: number;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 34.2, lon: -84.7 } },
    ]);
    const records = [record(), record({ animal: 'Turkey', start_date: '2026-04-04', end_date: '2026-05-15' })];
    await stores.hunts.importSeason({
      seasonStartYear: 2025,
      sourceFile: 'regs-2025.pdf',
      fileSha256: SHA,
      llmCalls: 0,
      warnings: [],
      records,
    });
    // Only the first record came from a listing line (the second stands for an LLM row).
    const booklet = bookletOf(
      [
        {
          key: 'ALLATOONA WMA',
          name: 'Allatoona WMA',
          type: 'WMA',
          lines: [
            { kind: 'title', text: 'ALLATOONA WMA', page: 30, box: null },
            { kind: 'hunt', text: 'Oct. 18-31', page: 30, box: null },
          ],
        },
      ],
      [],
      records,
      [{ key: 'ALLATOONA WMA', lines: [1] }, null],
    );
    await storeBooklet(stores, 2025, booklet, { file: 'regs-2025.pdf', sha256: SHA });
    const { hunts } = await stores.hunts.searchHunts();
    linked = hunts.find((h) => h.animal === 'Deer')?.id ?? 0;
    unlinked = hunts.find((h) => h.animal === 'Turkey')?.id ?? 0;
    landId = hunts[0]?.publicLandId ?? 0;
    app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
  });
  afterEach(async () => {
    await stores.close();
  });

  it("returns a hunt's excerpt and lines, revalidated by ETag", async () => {
    const res = await app.request(`/api/hunts/${String(linked)}/booklet`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const body = (await res.json()) as HuntBookletDto;
    expect(body).toMatchObject({ season: 2025, file: 'regs-2025.pdf', lines: [1], staff_edited: false });
    expect(body.excerpt).toMatchObject({ key: 'ALLATOONA WMA', page_from: 30, body: { kind: 'listing' } });

    const tag = res.headers.get('etag') ?? '';
    expect(tag).not.toBe('');
    const again = await app.request(`/api/hunts/${String(linked)}/booklet`, { headers: { 'if-none-match': tag } });
    expect(again.status).toBe(304);
  });

  it('is a 404 for a hunt without an excerpt and a 400 for a bad id', async () => {
    expect((await app.request(`/api/hunts/${String(unlinked)}/booklet`)).status).toBe(404);
    expect((await app.request('/api/hunts/999999/booklet')).status).toBe(404);
    expect((await app.request('/api/hunts/abc/booklet')).status).toBe(400);
  });

  it('says in search results which hunts have one', async () => {
    const res = await app.request('/api/hunts/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ season: 2025 }),
    });
    const body = (await res.json()) as HuntSearchResponse;
    const flags = Object.fromEntries(body.hunts.map((h) => [h.animal, h.has_excerpt]));
    expect(flags).toEqual({ Deer: true, Turkey: false });
  });

  it("returns a land's listings for a hunt year", async () => {
    const res = await app.request(`/api/public-lands/${String(landId)}/booklet?season=2025`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as LandBookletDto;
    expect(body.file).toBe('regs-2025.pdf');
    expect(body.excerpts.map((e) => e.key)).toEqual(['ALLATOONA WMA']);

    const none = (await (
      await app.request(`/api/public-lands/${String(landId)}/booklet?season=2024`)
    ).json()) as LandBookletDto;
    expect(none).toEqual({ season: 2024, file: null, excerpts: [] });
    expect((await app.request(`/api/public-lands/${String(landId)}/booklet`)).status).toBe(400);
    expect((await app.request('/api/public-lands/999999/booklet?season=2025')).status).toBe(404);
  });
});

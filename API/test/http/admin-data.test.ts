import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  DataLoad,
  DataLoadSummary,
  DataSourceSummary,
  PlaceAlias,
  SourceCurrent,
} from '../../src/domain/data-sources.js';
import type { CheckReport, SourceProbes } from '../../src/domain/data-checks.js';
import type { HarvestSource, HarvestSourceRow } from '../../src/domain/harvest.js';
import { folderSourceArchive } from '../../src/infra/data/source-archive.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';

const DATA = '/api/admin/data';
const FETCH = `${DATA}/sources/wma-summaries/fetch`;

const row = (over: Partial<HarvestSourceRow> = {}): HarvestSourceRow => ({
  objectId: 1,
  wmaName: 'Near WMA',
  hunt: 'Deer Archery Either Sex',
  numHunters: 50,
  numBucks: 4,
  numDoes: 6,
  totalDeer: 10,
  totalBears: 0,
  ...over,
});

describe('data sources over HTTP', () => {
  let dir: string;
  let rows: HarvestSourceRow[];
  let ctx: AuthApp;
  let cookie: string;
  const source: HarvestSource = { fetchSeason: () => Promise.resolve(rows) };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'source-archive-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const fresh = async (): Promise<void> => {
    rows = [row()];
    ctx = authApp({}, { harvestSource: source, sourceArchive: folderSourceArchive(dir) });
    await seedHunts(ctx.stores);
    cookie = (await signedInUser(ctx, { totp: true })).cookie;
  };
  const post = async (path: string, json: unknown = {}): Promise<{ status: number; body: DataLoad }> => {
    const res = await ctx.request(path, { json, cookie });
    return { status: res.status, body: (await res.json()) as DataLoad };
  };
  const postAlias = async (json: unknown): Promise<{ status: number; body: PlaceAlias }> => {
    const res = await ctx.request(`${DATA}/aliases`, { json, cookie });
    return { status: res.status, body: (await res.json()) as PlaceAlias };
  };
  const get = async <T>(path: string): Promise<T> => (await (await ctx.request(path, { cookie })).json()) as T;
  const fetchSeason = async (): Promise<DataLoad> => {
    const { status, body } = await post(FETCH, { season: 2025 });
    expect(status).toBe(201);
    return body;
  };

  it('stages a fetch with its raw file, applies it, and lists it with its seed file', async () => {
    await fresh();
    const load = await fetchSeason();
    expect(load).toMatchObject({
      status: 'staged',
      baseLoadId: null,
      archiveKeys: [expect.stringMatching(/^raw\/wma-summaries\//)],
    });
    expect('input' in load).toBe(false);

    const sources = await get<DataSourceSummary[]>(`${DATA}/sources`);
    expect(sources).toEqual([
      expect.objectContaining({ key: 'wma-summaries', ways: ['fetch'], seasons: [], staged: 1, lastApplied: null }),
      expect.objectContaining({ key: 'turkey', ways: [], seasonUnit: 'spring', seasons: [], staged: 0 }),
      expect.objectContaining({
        key: 'bear',
        ways: ['upload', 'form'],
        uploadExtensions: ['pdf'],
        seasonal: true,
        seasons: [],
        staged: 0,
      }),
      expect.objectContaining({ key: 'wma-info', ways: [], seasonal: false, seasons: [], staged: 0 }),
      expect.objectContaining({
        key: 'land-outlines',
        ways: [],
        seasonal: false,
        seedFiles: ['Outlines', 'Marked areas'],
        staged: 0,
      }),
      expect.objectContaining({ key: 'corps-lands', ways: ['form'], seasonal: false, staged: 0 }),
      expect.objectContaining({
        key: 'rut',
        ways: ['upload', 'form'],
        uploadExtensions: ['json', 'csv'],
        seasonal: false,
        seasons: [],
        staged: 0,
      }),
      expect.objectContaining({ key: 'mast-routes', ways: ['form'], seasonal: false, seasons: [], staged: 0 }),
      expect.objectContaining({ key: 'mast', ways: ['form'], seasonal: true, seasons: [], staged: 0 }),
      expect.objectContaining({ key: 'cwd', ways: ['form'], seasonal: false, seasons: [], staged: 0 }),
      // Fetching the registry needs the daily checks' form posts, which this server doesn't have.
      expect.objectContaining({ key: 'deer-registry', ways: [], seasonal: false, staged: 0 }),
      expect.objectContaining({
        key: 'antlers',
        ways: ['upload', 'form'],
        uploadExtensions: ['json', 'csv', 'md', 'txt'],
        seasonal: false,
        staged: 0,
      }),
    ]);
    const file = await ctx.request(`${DATA}/loads/${String(load.id)}/files/1`, { cookie });
    expect(JSON.parse(await file.text())).toEqual(rows);
    expect((await ctx.request(`${DATA}/loads/${String(load.id)}/files/2`, { cookie })).status).toBe(404);

    expect((await post(`${DATA}/loads/${String(load.id)}/apply`)).body.status).toBe('applied');
    const after = await get<DataSourceSummary[]>(`${DATA}/sources`);
    expect(after[0]).toMatchObject({ seasons: [2025], staged: 0, lastApplied: { id: load.id } });
    const loads = await get<DataLoadSummary[]>(`${DATA}/sources/wma-summaries/loads?season=2025`);
    expect(loads.map((l) => l.id)).toEqual([load.id]);

    const seed = await ctx.request(`${DATA}/loads/${String(load.id)}/seed`, { cookie });
    expect(seed.headers.get('content-disposition')).toContain('harvest-2025.json');
    expect(await seed.text()).toContain('"seasonStartYear":2025');
  });

  it('refuses a stale preview (409) until it is previewed again, then supersedes the earlier load', async () => {
    await fresh();
    const first = await fetchSeason();
    rows = [row({ numHunters: 60 })];
    const second = await fetchSeason();
    expect((await post(`${DATA}/loads/${String(second.id)}/apply`)).status).toBe(200);

    expect((await post(`${DATA}/loads/${String(first.id)}/apply`)).status).toBe(409);
    const again = await post(`${DATA}/loads/${String(first.id)}/preview`);
    expect(again.body.baseLoadId).toBe(second.id);
    expect(again.body.preview.counts).toMatchObject({ changed: 1 });
    expect((await post(`${DATA}/loads/${String(first.id)}/apply`)).status).toBe(200);
    expect((await get<DataLoad>(`${DATA}/loads/${String(second.id)}`)).status).toBe('superseded');
  });

  it('restores a superseded load as a new staged one, and discards', async () => {
    await fresh();
    const first = await fetchSeason();
    await post(`${DATA}/loads/${String(first.id)}/apply`);
    rows = [row({ numHunters: 60 })];
    const second = await fetchSeason();
    await post(`${DATA}/loads/${String(second.id)}/apply`);

    const restored = await post(`${DATA}/loads/${String(first.id)}/restore`);
    expect(restored.status).toBe(201);
    expect(restored.body).toMatchObject({ origin: 'restore', restoredFrom: first.id, baseLoadId: second.id });
    const cells = restored.body.preview.changes[0];
    expect(cells?.before?.Hunters).toBe(60);
    expect(cells?.after?.Hunters).toBe(50);

    expect((await post(`${DATA}/loads/${String(restored.body.id)}/discard`)).status).toBe(200);
    expect((await post(`${DATA}/loads/${String(restored.body.id)}/apply`)).status).toBe(409);
    expect((await post(`${DATA}/loads/${String(restored.body.id)}/restore`)).status).toBe(409);
    expect((await post(`${DATA}/loads/9999/apply`)).status).toBe(404);
  });

  it('matches a name through a staff alias after a re-preview, and ignores one', async () => {
    await fresh();
    rows = [row(), row({ objectId: 2, wmaName: 'Zzyzx Tract' })];
    const load = await fetchSeason();
    expect(load.preview.notMatched).toEqual(['Zzyzx Tract']);
    expect(load.preview.warnings.join(' ')).toContain('matched none of our places');

    const land = (await ctx.stores.publicLands.listDetailed()).find((l) => l.name === 'Near WMA');
    const created = await postAlias({ source_name: 'Zzyzx Tract', public_land_id: land?.id });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ publicLandName: 'Near WMA', version: 1 });
    expect((await postAlias({ source_name: 'zzyzx  tract', ignore: true })).status).toBe(409);
    expect((await postAlias({ source_name: 'Other', ignore: true, location_name: 'X' })).status).toBe(400);

    const matched = await post(`${DATA}/loads/${String(load.id)}/preview`);
    expect(matched.body.preview.notMatched).toEqual([]);
    expect(matched.body.preview.looseMatches).toContainEqual({
      sourceName: 'Zzyzx Tract',
      matchedName: 'Near WMA',
      method: 'alias',
    });
    expect(matched.body.preview.counts.added).toBe(2);

    const put = await ctx.request(`${DATA}/aliases/${String(created.body.id)}`, {
      method: 'PUT',
      json: { source_name: 'Zzyzx Tract', ignore: true, version: 1 },
      cookie,
    });
    expect(put.status).toBe(200);
    const saved = await folderSourceArchive(dir).getSeed('place-aliases.json');
    expect(JSON.parse(saved ?? '')).toMatchObject({ aliases: [{ source_name: 'Zzyzx Tract', ignore: true }] });
    const ignored = await post(`${DATA}/loads/${String(load.id)}/preview`);
    expect(ignored.body.preview.notMatched).toEqual([]);
    expect(ignored.body.preview.counts.added).toBe(1);
    expect(ignored.body.preview.facts).toContainEqual({ label: 'Areas ignored by staff aliases', value: 1 });

    const stale = await ctx.request(`${DATA}/aliases/${String(created.body.id)}?version=1`, {
      method: 'DELETE',
      cookie,
    });
    expect(stale.status).toBe(409);
    const gone = await ctx.request(`${DATA}/aliases/${String(created.body.id)}?version=2`, {
      method: 'DELETE',
      cookie,
    });
    expect(gone.status).toBe(200);
    expect(await get<PlaceAlias[]>(`${DATA}/aliases`)).toEqual([]);
  });

  it('stages a typed CWD list from the applied one, and refuses a malformed one', async () => {
    await fresh();
    expect(await get<SourceCurrent>(`${DATA}/sources/cwd/current`)).toEqual({ input: null });
    const input = {
      kind: 'cwd',
      name: 'Chronic Wasting Disease Management Area',
      source_url: 'https://georgiawildlife.com/CWD',
      as_of: '2026-11-13',
      counties: [{ county: 'Lowndes', since: null }],
    };
    const first = await post(`${DATA}/sources/cwd/form`, { input });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ origin: 'form', status: 'staged', seasonStartYear: null });
    expect(first.body.preview.counts).toEqual({ added: 1, changed: 0, removed: 0, unchanged: 0 });
    await post(`${DATA}/loads/${String(first.body.id)}/apply`);
    expect(await get<SourceCurrent>(`${DATA}/sources/cwd/current`)).toEqual({ input });

    const bad = await post(`${DATA}/sources/cwd/form`, { input: { ...input, as_of: 'Nov 13' } });
    expect(bad.status).toBe(400);
    expect((await post(`${DATA}/sources/wma-summaries/form`, { season: 2025, input: {} })).status).toBe(404);
  });

  it('stages an uploaded rut map, archives the file, and refuses files it doesn’t take', async () => {
    await fresh();
    const upload = (name: string, text: string, fields: Record<string, string> = {}): Promise<Response> => {
      const form = new FormData();
      form.set('file', new File([text], name));
      for (const [key, value] of Object.entries(fields)) form.set(key, value);
      return ctx.request(`${DATA}/sources/rut/upload`, { body: form, cookie });
    };
    const fields = {
      source_key: 'ga-test',
      source_name: 'Test rut map',
      source_url: 'https://georgiawildlife.com/rut-map',
    };

    const res = await upload('rut.csv', 'county,peak_start,low_sample\nAppling,11/3,\nBacon,10-27,*', fields);
    expect(res.status).toBe(201);
    const load = (await res.json()) as DataLoad;
    expect(load).toMatchObject({
      origin: 'upload',
      status: 'staged',
      sourceUrl: fields.source_url,
      seasonStartYear: null,
    });
    expect(load.preview.counts.added).toBe(2);
    expect(load.archiveKeys).toHaveLength(1);
    const raw = await ctx.request(`${DATA}/loads/${String(load.id)}/files/1`, { cookie });
    expect(await raw.text()).toContain('Appling,11/3');

    expect((await upload('rut.pdf', 'x', fields)).status).toBe(400);
    expect((await upload('rut.csv', 'county,peak_start\nAppling,11-03')).status).toBe(400);
    expect((await upload('rut.csv', '', fields)).status).toBe(400);
    const turkey = new FormData();
    turkey.set('file', new File(['{}'], 'turkey.json'));
    expect((await ctx.request(`${DATA}/sources/turkey/upload`, { body: turkey, cookie })).status).toBe(404);
  });

  it('checks a source now when this server checks sources, and shows its badge', async () => {
    await fresh();
    expect((await ctx.request(`${DATA}/sources/cwd/check`, { json: {}, cookie })).status).toBe(404);

    const pages: string[] = [];
    const probes: SourceProbes = {
      layerEdited: () => Promise.reject(new Error('not asked')),
      groupFigures: () => Promise.reject(new Error('not asked')),
      file: () => Promise.reject(new Error('not asked')),
      page: (url) => {
        pages.push(url);
        return Promise.resolve({
          notModified: false,
          body: '<main><p>The current CMA includes Lowndes and Brooks counties.</p></main>',
          etag: '"1"',
          lastModified: null,
        });
      },
    };
    ctx = authApp({}, { harvestSource: source, sourceArchive: folderSourceArchive(dir), sourceProbes: probes });
    cookie = (await signedInUser(ctx, { totp: true })).cookie;
    const res = await ctx.request(`${DATA}/sources/cwd/check`, { json: {}, cookie });
    expect(res.status).toBe(200);
    const report = (await res.json()) as CheckReport;
    expect(report).toMatchObject({ sourceKey: 'cwd', outcome: 'staged', staged: [expect.any(Number)] });
    expect(pages).toEqual(['https://georgiawildlife.com/CWD']);

    const load = await get<DataLoad>(`${DATA}/loads/${String(report.staged[0])}`);
    expect(load).toMatchObject({ origin: 'auto', archiveKeys: [expect.stringMatching(/^raw\/cwd\/.+\.html$/)] });
    const sources = await get<DataSourceSummary[]>(`${DATA}/sources`);
    const cwd = sources.find((s) => s.key === 'cwd');
    expect(cwd).toMatchObject({ ways: ['form', 'check'], badge: { kind: 'review', label: '1 to review' } });
    expect(cwd?.lastChecked).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

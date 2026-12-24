import { beforeEach, describe, expect, it } from 'vitest';
import { dataSourceDeps } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { GroupFigures, PageProbe, SourceProbes } from '../../src/domain/data-checks.js';
import type { SourceKey } from '../../src/domain/data-sources.js';
import { UpstreamError } from '../../src/domain/errors.js';
import type { HarvestSourceRow } from '../../src/domain/harvest.js';
import type { Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import { landOutlines } from '../../src/services/data-sources/land-outlines.js';
import { applyLoad, listSources, stageFetch, stageForm } from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { once } from '../helpers/signal.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const LAYER = 'https://example.org/layer';
const CWD_URL = 'https://georgiawildlife.com/CWD';
const COUNTIES = ['Atkinson', 'Berrien', 'Brooks', 'Coffee', 'Cook', 'Lanier', 'Lowndes'];
/** Dec 5, 2026, 3 AM in Georgia. */
const NOW = new Date('2026-12-05T08:00:00.000Z');
const HOUR = 3_600_000;

const row = (hunters: number): HarvestSourceRow => ({
  objectId: 1,
  wmaName: 'Near WMA',
  hunt: 'Deer Archery Either Sex',
  numHunters: hunters,
  numBucks: 4,
  numDoes: 6,
  totalDeer: 10,
  totalBears: 0,
});

const figures = (hunters: number): GroupFigures => ({
  count: 1,
  sums: { num_hunters: hunters, total_deer: 10, total_bears: 0 },
});

const page = (sentence: string, etag = '"1"'): PageProbe => ({
  notModified: false,
  body: `<html><nav>Menu ${String(Math.random())}</nav><main><p>${sentence}</p></main><script>x()</script></html>`,
  etag,
  lastModified: null,
});

/** Probes whose answers the test sets, counting calls. */
function fakeProbes() {
  const state = {
    edited: 1000 as number | null,
    seasons: new Map<string, GroupFigures>([['2025', figures(50)]]),
    page: { notModified: true } as PageProbe,
    fail: null as Error | null,
    calls: [] as string[],
  };
  const probes: SourceProbes = {
    layerEdited: () => {
      state.calls.push('layer');
      return state.fail ? Promise.reject(state.fail) : Promise.resolve(state.edited);
    },
    groupFigures: () => {
      state.calls.push('figures');
      return Promise.resolve(new Map(state.seasons));
    },
    page: (_url, previous) => {
      state.calls.push(`page ${previous.etag ?? '-'}`);
      return Promise.resolve(state.page);
    },
    file: () => {
      state.calls.push('file');
      return Promise.resolve({ notModified: true });
    },
  };
  return { state, probes };
}

describe('the daily check', () => {
  let stores: Stores;
  let deps: DataSourceDeps;
  let fake: ReturnType<typeof fakeProbes>;
  let fetchedHunters: number;
  let fetches: number[];

  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
    fake = fakeProbes();
    fetchedHunters = 50;
    fetches = [];
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: {
        fetchSeason: (season) => {
          fetches.push(season);
          return Promise.resolve([row(fetchedHunters)]);
        },
      },
      harvestSourceUrl: LAYER,
      harvestSeeds: null,
      turkeySource: null,
      turkeySeeds: null,
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: null,
      landShapeSeeds: null,
      landAreaSeeds: null,
      rutSeeds: null,
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: null,
      countyNames: () => Promise.resolve(COUNTIES),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes: fake.probes,
    };
    await applyLoad((await stageFetch('wma-summaries', 2025, deps, STAFF)).id, deps, STAFF);
    fetches = [];
  });

  const check = (keys: SourceKey[], at = NOW, force = true, maxRequests = 40) =>
    runChecks(deps, { keys, force, maxRequests, now: () => at });

  it('compares a moved layer’s figures per season and downloads only a season whose figures changed', async () => {
    // First check: the layer's edit date is new to us, but 2025's figures match the applied load.
    const [first] = await check(['wma-summaries']);
    expect(first).toMatchObject({ outcome: 'changed', staged: [] });
    expect(first?.message).toMatch(/no season’s figures changed/);
    expect(fetches).toEqual([]);

    // Same edit date: nothing else is asked.
    fake.state.calls = [];
    expect((await check(['wma-summaries']))[0]?.outcome).toBe('unchanged');
    expect(fake.state.calls).toEqual(['layer']);

    // The layer moved and 2025's hunters changed; 2026 is still running, so it is left alone, and
    // 2023 is older history nobody loaded.
    fake.state.edited = 2000;
    fake.state.seasons = new Map([
      ['2023', figures(9)],
      ['2025', figures(60)],
      ['2026', figures(5)],
    ]);
    fetchedHunters = 60;
    const [staged] = await check(['wma-summaries']);
    expect(staged).toMatchObject({ outcome: 'staged', staged: [expect.any(Number)] });
    expect(fetches).toEqual([2025]);
    const load = await stores.dataLoads.get(staged?.staged[0] ?? 0);
    expect(load).toMatchObject({ origin: 'auto', status: 'staged', seasonStartYear: 2025, createdByLabel: 'check' });

    // Moved again, same rows as the staged load: nothing new is staged.
    fake.state.edited = 3000;
    expect(await check(['wma-summaries'])).toEqual([expect.objectContaining({ outcome: 'changed', staged: [] })]);

    const [wma] = await listSources(deps, NOW);
    expect(wma).toMatchObject({ ways: ['fetch', 'check'], badge: { kind: 'review', label: '1 to review' } });
  });

  it('skips a source that isn’t due, and stops a run at its request budget', async () => {
    await check(['wma-summaries']);
    expect((await check(['wma-summaries'], new Date(NOW.getTime() + HOUR), false))[0]).toMatchObject({
      outcome: 'skipped',
    });

    fake.state.edited = 2000;
    const reports = await check(['wma-summaries', 'cwd'], NOW, true, 1);
    expect(reports.map((r) => r.outcome)).toEqual(['budget', 'budget']);
    // Not saved as a check: the layer's new date is seen again next time.
    expect((await stores.sourceChecks.get('wma-summaries'))?.probes.layer?.dataLastEdit).toBe(1000);
  });

  it('backs off after failures and shows a failing check after three', async () => {
    fake.state.fail = new UpstreamError('The harvest data service answered HTTP 503');
    expect((await check(['wma-summaries']))[0]?.outcome).toBe('failed');
    const first = await stores.sourceChecks.get('wma-summaries');
    expect(first).toMatchObject({ failures: 1, lastError: 'The harvest data service answered HTTP 503' });
    // One day, less the slack that keeps the next morning's run on time.
    expect(first?.nextCheckAt).toBe(new Date(NOW.getTime() + 12 * HOUR).toISOString());
    expect((await check(['wma-summaries'], new Date(NOW.getTime() + HOUR), false))[0]?.outcome).toBe('skipped');

    await check(['wma-summaries']);
    await check(['wma-summaries']);
    const third = await stores.sourceChecks.get('wma-summaries');
    expect(third?.failures).toBe(3);
    expect(third?.nextCheckAt).toBe(new Date(NOW.getTime() + 4 * 24 * HOUR - 12 * HOUR).toISOString());
    expect((await listSources(deps, NOW))[0]?.badge).toMatchObject({ kind: 'failing', label: 'Check failing' });

    fake.state.fail = null;
    await check(['wma-summaries']);
    expect(await stores.sourceChecks.get('wma-summaries')).toMatchObject({ failures: 0, lastError: null });
    expect((await listSources(deps, NOW))[0]?.badge.kind).toBe('current');
  });

  it('ends at once at shutdown, without waiting for an answer or counting a failure', async () => {
    const stopping = new AbortController();
    const asked = once();
    deps = {
      ...deps,
      probes: {
        ...fake.probes,
        layerEdited: () => {
          asked.now();
          return new Promise(() => undefined);
        },
      },
    };
    const run = runChecks(deps, {
      keys: ['wma-summaries', 'cwd'],
      force: true,
      maxRequests: 40,
      now: () => NOW,
      signal: stopping.signal,
    });
    await asked.happened;
    stopping.abort();
    expect(await run).toEqual([]);
    expect(await stores.sourceChecks.get('wma-summaries')).toBeNull();
    // The next source was never asked, and the next run isn't held up.
    expect(fake.state.calls).toEqual([]);
    expect(await check(['cwd'])).toHaveLength(1);
  });

  describe('the CWD page', () => {
    beforeEach(async () => {
      const list = {
        kind: 'cwd',
        name: 'Chronic Wasting Disease Management Area',
        source_url: CWD_URL,
        as_of: '2026-11-13',
        counties: [
          { county: 'Lanier', since: '2026-11-13' },
          { county: 'Lowndes', since: null },
        ],
      };
      await applyLoad((await stageForm('cwd', null, list, deps, STAFF)).id, deps, STAFF);
    });

    it('stages the counties a changed page lists, keeping known dates, and asks conditionally next time', async () => {
      fake.state.page = page('The current CMA includes Lanier, Lowndes and Brooks counties.', '"7"');
      const [report] = await check(['cwd']);
      expect(report).toMatchObject({
        outcome: 'staged',
        message: 'The page lists Brooks, Lanier, Lowndes: staged for review',
      });
      const load = await stores.dataLoads.get(report?.staged[0] ?? 0);
      expect(load?.input).toMatchObject({
        source_url: CWD_URL,
        as_of: '2026-12-05',
        counties: [
          { county: 'Brooks', since: null },
          { county: 'Lanier', since: '2026-11-13' },
          { county: 'Lowndes', since: null },
        ],
      });
      expect(load?.preview.counts.added).toBe(1);

      fake.state.calls = [];
      fake.state.page = { notModified: true };
      expect((await check(['cwd']))[0]?.outcome).toBe('unchanged');
      expect(fake.state.calls).toEqual(['page "7"']);

      // A different list later replaces the suggestion still waiting.
      fake.state.page = page('The current CMA includes Lanier, Lowndes, Brooks and Cook counties.', '"8"');
      const [again] = await check(['cwd']);
      expect(await stores.dataLoads.get(report?.staged[0] ?? 0)).toMatchObject({ status: 'discarded' });
      expect(again?.staged).toHaveLength(1);
    });

    it('stages nothing when the page lists the same counties, and asks staff to look when it lists none', async () => {
      fake.state.page = page('The current CMA includes Lowndes and Lanier counties.');
      expect(await check(['cwd'])).toEqual([
        expect.objectContaining({
          outcome: 'changed',
          staged: [],
          message: 'The page changed; it lists the same counties',
        }),
      ]);

      fake.state.page = page('DNR is reviewing the CWD Management Area.', '"9"');
      expect((await check(['cwd']))[0]?.outcome).toBe('changed');
      const cwd = (await listSources(deps, NOW)).find((s) => s.key === 'cwd');
      expect(cwd?.badge.kind).toBe('attention');
      expect(cwd?.badge.detail).toMatch(/no county list/);

      // A 304 keeps the note until the page changes again.
      fake.state.page = { notModified: true };
      await check(['cwd']);
      expect((await stores.sourceChecks.get('cwd'))?.note).toMatch(/no county list/);
    });
  });

  it('isn’t offered without probes', async () => {
    const off = { ...deps, probes: null };
    expect((await listSources(off, NOW)).map((s) => s.ways)).toEqual([
      ['fetch'],
      [],
      ['upload', 'form'],
      [],
      [],
      ['form'],
      ['upload', 'form'],
      ['form'],
      ['form'],
      ['form'],
      [], // deer-registry: fetching posts the registry's search form, which needs probes
      ['upload', 'form'], // antlers
    ]);
    await expect(runChecks(off, { maxRequests: 40 })).rejects.toThrow(/doesn’t check sources/);
  });

  it('forwards landOutlineSource from dataSourceDeps so scheduled outline checks run', () => {
    const config = loadConfig({ LLM_PROVIDER: 'none' });
    const built = dataSourceDeps({
      config,
      profile: georgiaProfile,
      logger: createLogger('error'),
      stores,
      harvestSource: null,
      turkeySource: null,
      wmaInfoSource: null,
      landOutlineSource: { fetch: () => Promise.reject(new Error('unused')) },
      archive: null,
      probes: fake.probes,
    });
    expect(built.landOutlineSource).not.toBeNull();
    expect(landOutlines.check?.canCheck(built)).toBe(true);
  });
});

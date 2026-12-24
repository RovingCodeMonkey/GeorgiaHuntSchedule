import { createHash } from 'node:crypto';
import type { Polygon } from 'geojson';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { SourceProbes } from '../../src/domain/data-checks.js';
import type { SourceArchive } from '../../src/domain/data-sources.js';
import type { PublishedArea } from '../../src/domain/land-areas.js';
import type { LandOutlinesLoad } from '../../src/domain/land-outline-load.js';
import type { PublishedLandShapes, PublishedOutlines } from '../../src/domain/land-outlines.js';
import type { Stores } from '../../src/domain/stores.js';
import { landAreasText } from '../../src/infra/data/land-area-files.js';
import { landShapesText } from '../../src/infra/data/land-shape-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import {
  applyLoad,
  listSources,
  seedFilesOf,
  stageFetch,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { outlineBuildOf, storeLandOutlines } from '../../src/services/land-outlines.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

const square = (west: number, south: number, size: number): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ],
  ],
});

/** DNR's hunting map as a fetch reads it: the given properties, and one designated area on Alpha. */
function published(shapes: Record<string, Polygon>, fetchedAt = '2026-12-15T08:00:00.000Z'): PublishedLandShapes {
  const outlines: PublishedOutlines[] = [
    {
      source: {
        key: 'ga-dnr-wma',
        name: 'Georgia DNR Interactive Hunting Map (WRD_WMA_Public)',
        url: 'https://example.test/WRD_WMA_Public/FeatureServer',
        version: fetchedAt.slice(0, 10),
        citation: null,
        fetched_at: fetchedAt,
      },
      polygons: Object.entries(shapes).map(([name, geometry]) => ({ name, geometry })),
    },
  ];
  const areas: PublishedArea[] = [
    { property: 'ALPHA WMA', name: 'Lake', designation: 'No Hunting Zone', geometry: square(-84.09, 33.01, 0.03) },
  ];
  return { outlines, areas };
}

describe('land outlines as a data source', () => {
  let stores: Stores;
  let files: LandOutlinesLoad | null;
  let live: PublishedLandShapes;
  let edits: Record<string, number | null>;
  let deps: DataSourceDeps;
  const idOf = async (name: string): Promise<number> =>
    (await stores.publicLands.listDetailed()).find((l) => l.name === name)?.id ?? 0;
  const outlineOf = async (name: string) => (await stores.publicLands.get(await idOf(name)))?.outline ?? null;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands(
      ['Alpha WMA', 'Beta WMA', 'Delta WMA'].map((name) => ({
        name,
        locationType: 'WMA',
        zones: [],
        counties: [],
        position: null,
      })),
    );
    live = published({ 'ALPHA WMA': square(-84.1, 33, 0.1), 'BETA WMA': square(-83.1, 32, 0.1) });
    edits = { 14: 1, 16: 1, 17: 1 };
    const probes: SourceProbes = {
      layerEdited: (url: string) => Promise.resolve(edits[url.split('/').pop() ?? ''] ?? null),
      groupFigures: () => Promise.reject(new Error('no figures here')),
      page: () => Promise.reject(new Error('no pages here')),
      file: () => Promise.reject(new Error('no files here')),
    };
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: null,
      harvestSourceUrl: null,
      harvestSeeds: null,
      turkeySource: null,
      turkeySeeds: null,
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: { fetch: () => Promise.resolve(live) },
      landShapeSeeds: {
        read: () => Promise.resolve(files && { seed: files.outlines, sha256: sha(landShapesText(files.outlines)) }),
        write: () => Promise.resolve('seed/land-shapes.geojson'),
        text: (seed) => ({ name: 'land-shapes.geojson', text: landShapesText(seed) }),
      },
      landAreaSeeds: {
        read: () => Promise.resolve(files && { seed: files.areas, sha256: sha(landAreasText(files.areas)) }),
        write: () => Promise.resolve('seed/land-areas.geojson'),
        text: (seed) => ({ name: 'land-areas.geojson', text: landAreasText(seed) }),
      },
      rutSeeds: null,
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: null,
      countyNames: () => Promise.resolve([]),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes,
    };
    // The committed files: built from the same layers.
    const build = await outlineBuildOf(stores, georgiaProfile, live);
    files = { outlines: build.seed, areas: build.areas };
  });
  afterEach(async () => {
    await stores.close();
  });

  it('applies the committed files once, through the seed rule', async () => {
    expect(await syncSeedLoads(deps, ['land-outlines'])).toEqual({
      applied: ['land-outlines'],
      staged: [],
      adopted: [],
    });
    expect(await outlineOf('Alpha WMA')).toMatchObject({ source: 'ga-dnr-wma', basis: 'own', shown: true });
    expect((await stores.outlines.areas(await idOf('Alpha WMA'))).map((a) => a.designation)).toEqual([
      'No Hunting Zone',
    ]);
    expect(await syncSeedLoads(deps, ['land-outlines'])).toEqual({ applied: [], staged: [], adopted: [] });
  });

  it('adopts outlines a database loaded from these very files, and applies a newer file', async () => {
    if (!files) throw new Error('no files');
    const hashes = { outlines: sha(landShapesText(files.outlines)), areas: sha(landAreasText(files.areas)) };
    await storeLandOutlines(stores, files, hashes, deps.logger);
    expect(await syncSeedLoads(deps, ['land-outlines'])).toMatchObject({ adopted: ['land-outlines'] });

    // A database holding an older file's outlines (other hashes) gets the file applied instead.
    const other = memoryStores();
    try {
      await other.publicLands.upsertLands([
        { name: 'Alpha WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      ]);
      await storeLandOutlines(other, files, { outlines: 'old', areas: 'old' }, deps.logger);
      expect(await syncSeedLoads({ ...deps, stores: other }, ['land-outlines'])).toMatchObject({
        applied: ['land-outlines'],
      });
    } finally {
      await other.close();
    }
  });

  it('previews a fetch land by land, ignoring small area changes, and applies it', async () => {
    await syncSeedLoads(deps, ['land-outlines']);
    // DNR re-thinned Alpha (2 % larger), dropped Beta and outlined Delta.
    live = published(
      { 'ALPHA WMA': square(-84.1, 33, 0.101), 'DELTA WMA': square(-82.1, 31, 0.05) },
      '2027-01-10T08:00:00.000Z',
    );
    const load = await stageFetch('land-outlines', null, deps, STAFF);
    expect(load.preview.counts).toEqual({ added: 1, changed: 0, removed: 1, unchanged: 1 });
    expect(load.preview.changes.map((c) => [c.kind, c.label])).toEqual([
      ['added', 'Delta WMA'],
      ['removed', 'Beta WMA'],
    ]);
    expect(load.preview.facts).toContainEqual({ label: 'Without an outline', value: 1 });
    expect(load.preview.warnings).toContainEqual('Without an outline (1): Beta WMA');
    expect(load.preview.errors).toEqual([]);

    const saved = new Map<string, string>();
    const archive: SourceArchive = {
      put: () => Promise.reject(new Error('nothing raw here')),
      putAt: () => Promise.reject(new Error('nothing raw here')),
      get: () => Promise.resolve(null),
      putSeed: (name, text) => {
        saved.set(name, text);
        return Promise.resolve();
      },
      getSeed: (name) => Promise.resolve(saved.get(name) ?? null),
    };
    await applyLoad(load.id, { ...deps, archive }, STAFF);
    expect(await outlineOf('Beta WMA')).toBeNull();
    expect(await outlineOf('Delta WMA')).toMatchObject({ shown: true });
    const files = await seedFilesOf(load.id, deps);
    expect(files.map((f) => f.name)).toEqual(['land-shapes.geojson', 'land-areas.geojson']);
    // Both went into the archive.
    expect([...saved]).toEqual(files.map((f) => [f.name, f.text]));
    const summary = (await listSources(deps)).find((s) => s.key === 'land-outlines');
    expect(summary).toMatchObject({ ways: ['fetch', 'check'], seedFiles: ['Outlines', 'Marked areas'] });
  });

  it('says when staff’s shape keeps a changed outline from showing', async () => {
    await syncSeedLoads(deps, ['land-outlines']);
    const alpha = await idOf('Alpha WMA');
    await stores.publicLands.setGeometries(alpha, 'survey.geojson', [square(-84.2, 33, 0.05)], 1, STAFF);
    live = published({ 'ALPHA WMA': square(-84.1, 33, 0.2), 'BETA WMA': square(-83.1, 32, 0.1) });
    const load = await stageFetch('land-outlines', null, deps, STAFF);
    expect(load.preview.counts.changed).toBe(1);
    expect(load.preview.warnings).toContainEqual(
      'Staff’s shape or a hidden outline is kept, so this change won’t show there: Alpha WMA',
    );
  });

  it('stages a changed committed file for review once staff applied a fetch', async () => {
    await syncSeedLoads(deps, ['land-outlines']);
    live = published({ 'ALPHA WMA': square(-84.1, 33, 0.2) });
    await applyLoad((await stageFetch('land-outlines', null, deps, STAFF)).id, deps, STAFF);
    const build = await outlineBuildOf(stores, georgiaProfile, published({ 'BETA WMA': square(-83.1, 32, 0.3) }));
    files = { outlines: build.seed, areas: build.areas };
    expect(await syncSeedLoads(deps, ['land-outlines'])).toMatchObject({ staged: ['land-outlines'], applied: [] });
    expect(await outlineOf('Alpha WMA')).toMatchObject({ shown: true });
  });

  it('fetches on a check only when the hunting map moved, and stages nothing the same', async () => {
    await syncSeedLoads(deps, ['land-outlines']);
    const check = () => runChecks(deps, { keys: ['land-outlines'], force: true, maxRequests: 40 });

    // The first check has nothing to compare with: it fetches, finds the applied input, stages nothing.
    expect((await check())[0]).toMatchObject({ outcome: 'changed', staged: [] });
    expect((await check())[0]).toMatchObject({ outcome: 'unchanged' });

    edits = { ...edits, 16: 2 };
    live = published({ 'ALPHA WMA': square(-84.1, 33, 0.2), 'BETA WMA': square(-83.1, 32, 0.1) });
    const moved = (await check())[0];
    expect(moved).toMatchObject({ outcome: 'staged' });
    expect(moved?.staged).toHaveLength(1);
  });
});

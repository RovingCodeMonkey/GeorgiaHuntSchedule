import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GeometryDeleteQuerySchema, GeometryUploadSchema } from '../../../src/domain/admin.js';
import {
  LAND_OUTLINES_FORMAT,
  type LandOutlineFeature,
  type LandOutlinesSeed,
  type OutlineGeometry,
} from '../../../src/domain/land-outlines.js';
import { LAND_AREAS_FORMAT, areaKindOf, type LandAreasSeed } from '../../../src/domain/land-areas.js';
import { PUBLIC_LANDS_FORMAT, type PublicLandsSeed } from '../../../src/domain/public-lands-seed.js';
import type { PublicLandsSeedFiles } from '../../../src/domain/seed.js';
import type { AuditActor, LandGeometry, Stores } from '../../../src/domain/stores.js';
import { publicLandsText } from '../../../src/infra/data/public-land-files.js';
import { createLogger } from '../../../src/lib/logger.js';
import { storeLandOutlines } from '../../../src/services/land-outlines.js';
import { seedLandEcoregions } from '../../../src/services/mast.js';
import { areaLand, landOutlines, seedPublicLands } from '../../../src/services/public-lands.js';
import { memoryStores } from '../../helpers/stores.js';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';

const landPage = (stores: Stores, id: number) => areaLand(stores, id, georgiaProfile.feralHogs, georgiaProfile.trophy);

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };
const logger = createLogger('error');

const ring = (west: number, south: number, east: number, north: number): [number, number][] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const outline = (west: number, south: number, east: number, north: number): OutlineGeometry => ({
  type: 'MultiPolygon',
  coordinates: [[ring(west, south, east, north)]],
});
const staffShape: LandGeometry = { type: 'Polygon', coordinates: [ring(-84.2, 33.2, -84.1, 33.3)] };

const feature = (land: string, geometry: OutlineGeometry, basis: 'own' | 'parent' = 'own'): LandOutlineFeature => ({
  type: 'Feature',
  properties: {
    land,
    source: 'ga-dnr',
    source_name: land.toUpperCase(),
    basis,
    parent: basis === 'own' ? null : 'Parent WMA',
  },
  geometry,
});
const seedOf = (...features: LandOutlineFeature[]): LandOutlinesSeed => ({
  type: 'FeatureCollection',
  format: LAND_OUTLINES_FORMAT,
  sources: [
    {
      key: 'ga-dnr',
      name: 'Georgia DNR Managed Lands',
      url: 'https://example.test/DNR/FeatureServer/0',
      version: 'dnr18b',
      citation: null,
      fetched_at: '2026-12-05T00:00:00.000Z',
    },
  ],
  features,
});

const noAreas = (seed: LandOutlinesSeed): LandAreasSeed => ({
  type: 'FeatureCollection',
  format: LAND_AREAS_FORMAT,
  sources: seed.sources,
  features: [],
});

/** Stores a load's outlines (and areas) as applying a `land-outlines` load does. */
const store = (stores: Stores, outlines: LandOutlinesSeed, areas: LandAreasSeed = noAreas(outlines)) =>
  storeLandOutlines(stores, { outlines, areas }, { outlines: 'outlines-hash', areas: 'areas-hash' }, logger);

describe('land outlines', () => {
  let stores: Stores;
  const idOf = async (name: string): Promise<number> =>
    (await stores.publicLands.listDetailed()).find((l) => l.name === name)?.id ?? 0;
  const sources = async (name: string): Promise<string[]> =>
    (await stores.publicLands.geometries(await idOf(name))).map((g) => g.source);
  const version = async (name: string): Promise<number> =>
    (await stores.publicLands.get(await idOf(name)))?.version ?? 0;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Alpha WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.05, lon: -84.05 } },
      { name: 'Beta WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      { name: 'Gamma Tract', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    const stored = await store(
      stores,
      seedOf(
        feature('Alpha WMA', outline(-84.1, 33, -84, 33.1)),
        feature('Beta WMA', outline(-83.1, 32, -83, 32.1)),
        feature('Gamma Tract', outline(-83.1, 32, -83, 32.1), 'parent'),
        feature('Nowhere WMA', outline(-82, 31, -81.9, 31.1)),
      ),
    );
    expect(stored.unknownLands).toEqual(['Nowhere WMA']);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('measures distance to a newly loaded outline, not a cached one', async () => {
    const alpha = await idOf('Alpha WMA');
    const at = { lat: 33.05, lon: -83.5, radiusMiles: 100 };
    const before = (await stores.publicLands.landDistances(at)).get(alpha) ?? 0;
    expect(before).toBeGreaterThan(25);
    await store(stores, seedOf(feature('Alpha WMA', outline(-83.6, 33, -83.4, 33.1))));
    expect((await stores.publicLands.landDistances(at)).get(alpha)).toBe(0);
    expect((await stores.publicLands.landDistances({ lat: 33.05, lon: -83.5 })).get(alpha)).toBe(0);
  });

  it('loads each land’s outline as its "seed" shape, credited on the area page', async () => {
    expect(await sources('Alpha WMA')).toEqual(['csv', 'seed']);
    const alpha = await landPage(stores, await idOf('Alpha WMA'));
    expect(alpha?.outline).toEqual([outline(-84.1, 33, -84, 33.1)]);
    expect(alpha?.outlineSource).toEqual({ source: 'ga-dnr', source_label: 'Georgia DNR', basis: 'own', parent: null });
    expect((await landPage(stores, await idOf('Gamma Tract')))?.outlineSource).toMatchObject({
      basis: 'parent',
      parent: 'Parent WMA',
    });
    expect((await stores.publicLands.get(await idOf('Beta WMA')))?.outline).toMatchObject({
      source: 'ga-dnr',
      basis: 'own',
      hiddenByStaff: false,
      shown: true,
    });
  });

  it('gives a land without a locations-file point its outline’s centre, and measures 0 inside it', async () => {
    const beta = await idOf('Beta WMA');
    expect((await stores.publicLands.points([beta])).get(beta)).toMatchObject({ lat: 32.05, lon: -83.05 });
    const distances = await stores.publicLands.landDistances({ lat: 32.05, lon: -83.05, radiusMiles: 1 });
    expect(distances.get(beta)).toBe(0);
  });

  it('lets the outline win over a rough locations-file point: pin, distance and directions', async () => {
    // The point is about 100 miles from the outline: a wrong or far-off access point.
    await stores.publicLands.upsertLands([
      { name: 'Faraway WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 34, lon: -85 } },
    ]);
    await store(
      stores,
      seedOf(
        feature('Alpha WMA', outline(-84.1, 33, -84, 33.1)),
        feature('Faraway WMA', outline(-83.1, 33, -83, 33.1)),
      ),
    );
    const id = await idOf('Faraway WMA');

    expect((await stores.publicLands.points([id])).get(id)).toMatchObject({ lat: 33.05, lon: -83.05 });
    // Searching at the point finds nothing there; distances run to the outline's nearest edge.
    expect((await stores.publicLands.landDistances({ lat: 34, lon: -85, radiusMiles: 5 })).has(id)).toBe(false);
    const fromEast = await stores.publicLands.landDistances({ lat: 33.05, lon: -82.9, radiusMiles: 20 });
    expect(fromEast.get(id)).toBeGreaterThan(5);
    expect(fromEast.get(id)).toBeLessThan(7); // 0.1° of longitude to the edge, not to the centre
    const far = await landPage(stores, id);
    expect(far?.point).toEqual({ lat: 33.05, lon: -83.05 });
    expect(far?.access).toBeNull();

    // A point inside (or near) its outline is still the way in.
    expect((await landPage(stores, await idOf('Alpha WMA')))?.access).toEqual({ lat: 33.05, lon: -84.05 });
  });

  describe('map targets (the hunt cards’ Google Maps and onX links)', () => {
    it('points at a locations-file point inside or within 1 km of the outline, framed by the outline', async () => {
      // Alpha's point (33.05, -84.05) lies inside its outline; Near's lies about 0.8 km east of its own.
      await stores.publicLands.upsertLands([
        { name: 'Near WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.05, lon: -82.991 } },
      ]);
      await store(
        stores,
        seedOf(feature('Alpha WMA', outline(-84.1, 33, -84, 33.1)), feature('Near WMA', outline(-83.1, 33, -83, 33.1))),
      );
      const [alpha, near] = [await idOf('Alpha WMA'), await idOf('Near WMA')];
      const targets = await stores.publicLands.mapTargets([alpha, near]);
      expect(targets.get(alpha)).toEqual({ to: { lat: 33.05, lon: -84.05 }, bounds: [-84.1, 33, -84, 33.1] });
      expect(targets.get(near)?.to).toEqual({ lat: 33.05, lon: -82.991 });
      // The area page's Directions use the same point.
      expect((await landPage(stores, near))?.access).toEqual({ lat: 33.05, lon: -82.991 });
    });

    it('points at the map pin when the locations-file point is more than 1 km from the outline', async () => {
      await stores.publicLands.upsertLands([
        { name: 'Faraway WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.05, lon: -82.98 } },
      ]);
      await store(
        stores,
        seedOf(
          feature('Alpha WMA', outline(-84.1, 33, -84, 33.1)),
          feature('Faraway WMA', outline(-83.1, 33, -83, 33.1)),
        ),
      );
      const id = await idOf('Faraway WMA');
      const pin = (await stores.publicLands.points([id])).get(id);
      const target = (await stores.publicLands.mapTargets([id])).get(id);
      expect(target?.to).toEqual({ lat: pin?.lat, lon: pin?.lon });
      expect(target?.bounds).toEqual([-83.1, 33, -83, 33.1]);
      expect((await landPage(stores, id))?.access).toBeNull();
    });

    it('gives a land with only a point that point and no bounds; a land without geometry is absent', async () => {
      await stores.publicLands.upsertLands([
        { name: 'Dove Field', locationType: 'VPA', zones: [], counties: [], position: { lat: 32.5, lon: -83.5 } },
        { name: 'Nothing WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      ]);
      const [dove, nothing] = [await idOf('Dove Field'), await idOf('Nothing WMA')];
      const targets = await stores.publicLands.mapTargets([dove, nothing]);
      expect(targets.get(dove)).toEqual({ to: { lat: 32.5, lon: -83.5 }, bounds: null });
      expect(targets.has(nothing)).toBe(false);
    });

    it('frames every piece of a land with several polygon rows', async () => {
      const beta = await idOf('Beta WMA');
      const second: LandGeometry = { type: 'Polygon', coordinates: [ring(-83.1, 32, -83, 32.1)] };
      await stores.publicLands.setGeometries(
        beta,
        'survey.geojson',
        [staffShape, second],
        await version('Beta WMA'),
        actor,
      );
      const target = (await stores.publicLands.mapTargets([beta])).get(beta);
      // Both staff pieces: (-84.2..-84.1, 33.2..33.3) and (-83.1..-83, 32..32.1).
      expect(target?.bounds).toEqual([-84.2, 32, -83, 33.3]);
    });
  });

  it('replaces every outline, and drops those a load no longer has', async () => {
    await store(stores, seedOf(feature('Alpha WMA', outline(-84.2, 33, -84, 33.1))));
    expect((await landPage(stores, await idOf('Alpha WMA')))?.outline).toEqual([outline(-84.2, 33, -84, 33.1)]);
    expect(await sources('Beta WMA')).toEqual([]);
    expect((await stores.publicLands.get(await idOf('Beta WMA')))?.outline).toBeNull();
    expect(await stores.outlines.seedHash('land-shapes')).toBe('outlines-hash');
  });

  it('lets a staff shape win, and brings the outline back when staff remove theirs', async () => {
    const id = await idOf('Alpha WMA');
    const uploaded = await stores.publicLands.setGeometries(id, 'survey.geojson', [staffShape], 1, actor);
    expect(uploaded.outline).toMatchObject({ shown: false, hiddenByStaff: false });
    expect(await sources('Alpha WMA')).toEqual(['csv', 'survey.geojson']);
    expect((await landPage(stores, id))?.outlineSource).toBeNull();

    // A new load doesn't override the staff shape.
    await store(stores, seedOf(feature('Alpha WMA', outline(-84.3, 33, -84, 33.1))));
    expect(await sources('Alpha WMA')).toEqual(['csv', 'survey.geojson']);

    await stores.publicLands.setGeometries(id, 'survey.geojson', [], uploaded.version, actor);
    expect(await sources('Alpha WMA')).toEqual(['csv', 'seed']);
    expect((await landPage(stores, id))?.outline).toEqual([outline(-84.3, 33, -84, 33.1)]);
  });

  it('hides the outline when staff remove it, keeps it hidden on reload, and restores it', async () => {
    const id = await idOf('Alpha WMA');
    const hidden = await stores.publicLands.setGeometries(id, 'seed', [], 1, actor);
    expect(hidden.outline).toMatchObject({ hiddenByStaff: true, shown: false });
    expect(await sources('Alpha WMA')).toEqual(['csv']);

    await store(stores, seedOf(feature('Alpha WMA', outline(-84.3, 33, -84, 33.1))));
    expect(await sources('Alpha WMA')).toEqual(['csv']);

    await expect(stores.outlines.restore(id, hidden.version - 1, actor)).rejects.toMatchObject({ code: 'CONFLICT' });
    const restored = await stores.outlines.restore(id, hidden.version, actor);
    expect(restored.outline).toMatchObject({ hiddenByStaff: false, shown: true });
    expect(restored.version).toBe(hidden.version + 1);
    expect((await landPage(stores, id))?.outline).toEqual([outline(-84.3, 33, -84, 33.1)]);

    const audit = await stores.audit.list({ limit: 10 });
    expect(audit.entries.map((e) => e.action)).toEqual(expect.arrayContaining(['geometry.delete', 'geometry.restore']));
  });

  it('gives the search map every drawn outline: staff shapes yes, parent guesses and hidden outlines no', async () => {
    const drawn = async () =>
      new Map((await landOutlines(stores)).features.map((f) => [f.id, f.geometry.coordinates] as const));
    const alpha = await idOf('Alpha WMA');
    const beta = await idOf('Beta WMA');

    const first = await landOutlines(stores);
    expect(first.features.map((f) => f.properties)).toMatchObject([
      { public_land_id: alpha, location_type: 'WMA' },
      { public_land_id: beta, location_type: 'WMA' },
    ]);
    expect(first.features[0]?.properties.labels).toEqual([
      { point: [expect.any(Number), expect.any(Number)], fit_zoom: expect.any(Number) as unknown },
    ]);
    expect(first.sources).toEqual(['Georgia DNR']);
    expect((await drawn()).get(alpha)).toEqual(outline(-84.1, 33, -84, 33.1).coordinates);

    const uploaded = await stores.publicLands.setGeometries(alpha, 'survey.geojson', [staffShape], 1, actor);
    expect((await drawn()).get(alpha)).toEqual([staffShape.coordinates]);
    await stores.publicLands.setGeometries(beta, 'seed', [], await version('Beta WMA'), actor);
    const after = await landOutlines(stores);
    expect(after.features.map((f) => f.id)).toEqual([alpha]);
    expect(after.sources).toEqual([]);
    expect(uploaded.outline).toMatchObject({ shown: false });
  });

  it('refuses to restore a land without a published outline', async () => {
    await stores.publicLands.upsertLands([
      { name: 'Delta WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    const id = await idOf('Delta WMA');
    await expect(stores.outlines.restore(id, await version('Delta WMA'), actor)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('keeps "seed" and "csv" for the system', async () => {
    const id = await idOf('Alpha WMA');
    await expect(stores.publicLands.setGeometries(id, 'seed', [staffShape], 1, actor)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(stores.publicLands.setGeometries(id, 'csv', [], 1, actor)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(stores.publicLands.replaceGeometries('ALPHA WMA', 'seed', [staffShape])).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const upload = { version: 1, geojson: { type: 'Feature', geometry: staffShape, properties: {} } };
    expect(GeometryUploadSchema.safeParse({ ...upload, source: 'seed' }).success).toBe(false);
    expect(GeometryUploadSchema.safeParse({ ...upload, source: 'csv' }).success).toBe(false);
    expect(GeometryUploadSchema.safeParse({ ...upload, source: 'survey.geojson' }).success).toBe(true);
    expect(GeometryDeleteQuerySchema.safeParse({ version: '1', source: 'seed' }).success).toBe(true);
    expect(GeometryDeleteQuerySchema.safeParse({ version: '1', source: 'csv' }).success).toBe(false);
  });

  it('places a land in the ecoregion its outline covers, not its point’s', async () => {
    // Alpha's point (-84.05) is in the west ecoregion; its outline (staff's, here) lies in the east one.
    const id = await idOf('Alpha WMA');
    await stores.publicLands.setGeometries(
      id,
      'survey.geojson',
      [{ type: 'Polygon', coordinates: [ring(-83.9, 33, -83.8, 33.1)] }],
      1,
      actor,
    );
    const shapes = {
      features: [
        {
          properties: { l3: '66', l4: '66d' },
          geometry: { type: 'Polygon' as const, coordinates: [ring(-85, 32, -84, 34)] },
        },
        {
          properties: { l3: '67', l4: '67f' },
          geometry: { type: 'Polygon' as const, coordinates: [ring(-84, 32, -83, 34)] },
        },
      ],
    };
    await seedLandEcoregions(stores, shapes, null, logger);
    expect((await stores.mast.landEcoregions([id])).get(id)).toEqual({ l3: '67', l4: '67f' });
  });
});

describe('land areas', () => {
  let stores: Stores;
  const outlines = seedOf(
    feature('Alpha WMA', outline(-84.1, 33, -84, 33.1)),
    feature('Gamma Tract', outline(-84.1, 33, -84, 33.1), 'parent'),
  );
  const area = (land: string, name: string | null, designation: string, geometry: OutlineGeometry) => ({
    type: 'Feature' as const,
    properties: { land, name, designation },
    geometry,
  });
  const areasOf = (...features: ReturnType<typeof area>[]): LandAreasSeed => ({
    type: 'FeatureCollection',
    format: LAND_AREAS_FORMAT,
    sources: seedOf().sources,
    features,
  });
  const idOf = async (name: string): Promise<number> =>
    (await stores.publicLands.listDetailed()).find((l) => l.name === name)?.id ?? 0;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Alpha WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      { name: 'Gamma Tract', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    const stored = await store(
      stores,
      outlines,
      areasOf(
        area('Alpha WMA', null, 'Archery Deer', outline(-84.09, 33.01, -84.08, 33.02)),
        area('Alpha WMA', 'Lake', 'No Hunting Zone', outline(-84.09, 33.01, -84.05, 33.05)),
        area('Gamma Tract', 'Field', 'Dog Training', outline(-84.09, 33.01, -84.08, 33.02)),
        area('Nowhere WMA', null, 'Archery', outline(-82, 31, -81.9, 31.1)),
      ),
    );
    expect(stored.areas).toBe(3);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('draws a land’s areas on its own outline, largest first, with their kind', async () => {
    expect((await landPage(stores, await idOf('Alpha WMA')))?.areas).toEqual([
      {
        name: 'Lake',
        designation: 'No Hunting Zone',
        kind: 'no-hunting',
        geometry: outline(-84.09, 33.01, -84.05, 33.05),
      },
      { name: null, designation: 'Archery Deer', kind: 'archery', geometry: outline(-84.09, 33.01, -84.08, 33.02) },
    ]);
  });

  it('draws none on a guessed outline', async () => {
    expect((await landPage(stores, await idOf('Gamma Tract')))?.areas).toEqual([]);
  });

  it('replaces every area when a load changes them', async () => {
    await store(
      stores,
      outlines,
      areasOf(area('Alpha WMA', null, 'Restricted Area', outline(-84.09, 33.01, -84.08, 33.02))),
    );
    expect((await landPage(stores, await idOf('Alpha WMA')))?.areas.map((a) => a.kind)).toEqual(['restricted']);
  });

  it('groups DNR’s designations into colour kinds', () => {
    expect(areaKindOf('Out Area')).toBe('no-hunting');
    expect(areaKindOf(' waterfowl refuge ')).toBe('restricted');
    expect(areaKindOf('Archery')).toBe('archery');
    expect(areaKindOf('Goose Grazing Area')).toBe('other');
  });

  it('colours a Corps hunting area, and a Corps map’s archery note as archery', () => {
    expect(areaKindOf('Hunting area')).toBe('hunting');
    expect(areaKindOf('Archery only: deer, Dec 1–31')).toBe('archery');
    expect(areaKindOf('Hunting area: shotguns, primitive weapons and rimfire rifles')).toBe('hunting');
    expect(areaKindOf('No hunting')).toBe('no-hunting');
  });
});

describe('seeded public lands', () => {
  let stores: Stores;
  let current: PublicLandsSeed;
  const files: PublicLandsSeedFiles = {
    read: () => Promise.resolve({ seed: current, sha256: publicLandsText(current) }),
    write: () => Promise.resolve('unused'),
  };
  const csv = () => Promise.reject(new Error('the locations file is read only without public-lands.json'));
  const seedLand = (name: string, origin: 'owner' | 'dnr' = 'owner') => ({
    name,
    type: 'WMA' as const,
    origin,
    counties: ['Bartow'],
    zones: ['Green'],
    point: { lat: 34.2, lon: -84.6 },
  });
  const seedOfLands = (...lands: ReturnType<typeof seedLand>[]): PublicLandsSeed => ({
    format: PUBLIC_LANDS_FORMAT,
    lands,
  });
  const names = async () => (await stores.publicLands.listDetailed()).map((l) => [l.name, l.origin]);

  beforeEach(async () => {
    stores = memoryStores();
    current = seedOfLands(seedLand('Alpha WMA'), seedLand('Beta WMA', 'dnr'));
    await seedPublicLands(stores, files, csv, georgiaProfile, logger);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('adds the file’s lands with where they came from', async () => {
    expect(await names()).toEqual([
      ['Alpha WMA', 'owner'],
      ['Beta WMA', 'dnr'],
    ]);
    const alpha = (await stores.publicLands.list()).find((l) => l.name === 'Alpha WMA');
    expect(alpha).toMatchObject({ counties: ['Bartow'], zones: ['Green'], position: { lat: 34.2, lon: -84.6 } });
  });

  it('adds only new lands when the file changes, never one staff deleted or renamed', async () => {
    const beta = (await stores.publicLands.listDetailed()).find((l) => l.name === 'Beta WMA');
    if (!beta) throw new Error('Beta WMA was not added');
    await stores.publicLands.remove(beta.id, beta.version, actor);
    const alpha = (await stores.publicLands.listDetailed()).find((l) => l.name === 'Alpha WMA');
    if (!alpha) throw new Error('Alpha WMA was not added');
    await stores.publicLands.update(
      alpha.id,
      { name: 'Alpha WMA North', locationType: 'WMA', zones: [], counties: [], position: null },
      alpha.version,
      actor,
    );
    current = seedOfLands(seedLand('Alpha WMA'), seedLand('Beta WMA', 'dnr'), seedLand('Delta WMA', 'dnr'));
    await seedPublicLands(stores, files, csv, georgiaProfile, logger);
    expect(await names()).toEqual([
      ['Alpha WMA North', 'owner'],
      ['Delta WMA', 'dnr'],
    ]);
  });

  it('gives a land the file’s corrected counties, unless staff changed it, and nothing else', async () => {
    const landOf = async (name: string) => {
      const land = (await stores.publicLands.listDetailed()).find((l) => l.name === name);
      if (!land) throw new Error(`${name} is missing`);
      return land;
    };
    const beta = await landOf('Beta WMA');
    const position = { lat: 34.2, lon: -84.6 };
    const staffEdit = {
      name: 'Beta WMA',
      locationType: 'WMA' as const,
      zones: ['Green'],
      counties: ['Cobb'],
      position,
    };
    await stores.publicLands.update(beta.id, staffEdit, beta.version, actor);
    const before = await landOf('Alpha WMA');

    const corrected = { counties: ['Floyd', 'Polk'], zones: ['Orange'], point: { lat: 30, lon: -82 } };
    current = seedOfLands(
      { ...seedLand('Alpha WMA'), ...corrected },
      { ...seedLand('Beta WMA', 'dnr'), counties: ['Polk'] },
    );
    await seedPublicLands(stores, files, csv, georgiaProfile, logger);
    expect(await landOf('Alpha WMA')).toEqual({ ...before, counties: ['Floyd', 'Polk'] });
    expect((await landOf('Beta WMA')).counties).toEqual(['Cobb']);

    // A later correction still reaches the land.
    current = seedOfLands({ ...seedLand('Alpha WMA'), counties: ['Polk'] });
    await seedPublicLands(stores, files, csv, georgiaProfile, logger);
    expect((await landOf('Alpha WMA')).counties).toEqual(['Polk']);
  });

  it('marks lands staff create as theirs', async () => {
    await stores.publicLands.create(
      { name: 'Staff WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      actor,
    );
    expect(await names()).toContainEqual(['Staff WMA', 'staff']);
  });
});

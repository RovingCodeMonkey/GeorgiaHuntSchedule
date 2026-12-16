import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LandGeometry, Stores } from '../../../src/domain/stores.js';
import { memoryStores } from '../../helpers/stores.js';

/** A square polygon centred on (lat, lon) with the given half-size in degrees. */
function square(lat: number, lon: number, half: number): LandGeometry {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lon - half, lat - half],
        [lon + half, lat - half],
        [lon + half, lat + half],
        [lon - half, lat + half],
        [lon - half, lat - half],
      ],
    ],
  };
}

describe('SqlitePublicLandStore', () => {
  let stores: Stores;
  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      {
        name: 'Allatoona WMA',
        locationType: 'WMA',
        zones: ['Green', 'Orange'],
        counties: ['Bartow', 'Cherokee'],
        position: { lat: 34.214966, lon: -84.671466 },
      },
      {
        name: 'Alapaha River WMA',
        locationType: 'WMA',
        zones: ['Green'],
        counties: ['Irwin'],
        position: { lat: 31.536838, lon: -83.335823 },
      },
      { name: 'No Position VPA', locationType: 'VPA', zones: [], counties: [], position: null },
    ]);
  });
  afterEach(async () => {
    await stores.close();
  });

  it('round-trips lands as LocationInfo (type, zones, counties, position)', async () => {
    const list = await stores.publicLands.list();
    expect(list.find((l) => l.key === 'ALLATOONA WMA')).toEqual({
      name: 'Allatoona WMA',
      key: 'ALLATOONA WMA',
      locationType: 'WMA',
      zones: ['Green', 'Orange'],
      counties: ['Bartow', 'Cherokee'],
      position: { lat: 34.214966, lon: -84.671466 },
    });
    expect(list.find((l) => l.key === 'NO POSITION VPA')?.position).toBeNull();
  });

  it('updates existing lands by name key instead of duplicating them', async () => {
    const result = await stores.publicLands.upsertLands([
      {
        name: 'Allatoona WMA',
        locationType: 'WMA',
        zones: ['Green'],
        counties: ['Bartow'],
        position: { lat: 34.3, lon: -84.7 },
      },
    ]);
    expect(result).toEqual({ inserted: 0, updated: 1 });
    expect(await stores.publicLands.count()).toBe(3);
    const allatoona = (await stores.publicLands.list()).find((l) => l.key === 'ALLATOONA WMA');
    expect(allatoona).toMatchObject({ zones: ['Green'], counties: ['Bartow'], position: { lat: 34.3, lon: -84.7 } });
  });

  it('records the animals hunted at a land from imported hunts', async () => {
    const base = {
      location_type: 'WMA' as const,
      location_name: 'Allatoona WMA',
      counties: [],
      weapon_type: 'Archery',
      start_date: '2026-09-12',
      end_date: '2026-10-16',
      specifications: [],
      bag_limit_notes: '',
      source_page: 34,
      source_text: '',
      publicLandKey: 'ALLATOONA WMA',
    };
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: 'a.pdf',
      fileSha256: 'x',
      llmCalls: 0,
      warnings: [],
      records: [
        { ...base, animal: 'Deer' },
        { ...base, animal: 'Bear' },
      ],
    });
    const [near] = await stores.publicLands.findNear({ lat: 34.2, lon: -84.67, radiusMiles: 5 });
    expect(near?.animals).toEqual(['Bear', 'Deer']);
    expect(await stores.publicLands.findNear({ lat: 34.2, lon: -84.67, radiusMiles: 5, animal: 'turkey' })).toEqual([]);
    expect(await stores.publicLands.findNear({ lat: 34.2, lon: -84.67, radiusMiles: 5, animal: 'deer' })).toHaveLength(
      1,
    );
  });

  describe('findNear (R*Tree candidates + exact distance)', () => {
    it('sorts by distance and excludes lands beyond the radius', async () => {
      const near = await stores.publicLands.findNear({ lat: 33.75, lon: -84.39, radiusMiles: 250 });
      expect(near.map((l) => l.name)).toEqual(['Allatoona WMA', 'Alapaha River WMA']);
      expect(near[0]?.distanceMiles).toBeLessThan(near[1]?.distanceMiles ?? 0);
      expect(await stores.publicLands.findNear({ lat: 33.75, lon: -84.39, radiusMiles: 10 })).toEqual([]);
    });

    it('measures to the closest of several shapes, and 0 inside a shape', async () => {
      // Two parts of one split area: one far north, one near the query point.
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [
        square(35.5, -84.0, 0.05),
        square(33.0, -84.0, 0.05),
      ]);
      const [outside] = await stores.publicLands.findNear({ lat: 32.9, lon: -84.0, radiusMiles: 20 });
      expect(outside).toMatchObject({ name: 'No Position VPA', closestGeometry: 'Polygon' });
      expect(outside?.distanceMiles).toBeGreaterThan(3);
      expect(outside?.distanceMiles).toBeLessThan(4); // 0.05° of latitude ≈ 3.45 miles to the edge

      const [inside] = await stores.publicLands.findNear({ lat: 33.0, lon: -84.0, radiusMiles: 1 });
      expect(inside?.distanceMiles).toBe(0);
    });

    it('keeps the spatial index in sync when shapes are replaced', async () => {
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(33.0, -84.0, 0.05)]);
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(30.0, -82.0, 0.05)]);
      expect(await stores.publicLands.findNear({ lat: 33.0, lon: -84.0, radiusMiles: 5 })).toEqual([]);
      expect(await stores.publicLands.findNear({ lat: 30.0, lon: -82.0, radiusMiles: 5 })).toHaveLength(1);
    });

    it('measures the same with and without a radius, from shapes cached until they change', async () => {
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(33.0, -84.0, 0.05)]);
      const at = { lat: 33.2, lon: -84.0 };
      const near = await stores.publicLands.landDistances({ ...at, radiusMiles: 50 });
      const any = await stores.publicLands.landDistances(at);
      expect(near.size).toBeGreaterThan(0);
      for (const [id, miles] of near) expect(any.get(id)).toBe(miles);
      expect(any.size).toBeGreaterThanOrEqual(near.size);
      const before = [...near.values()].sort((a, b) => a - b)[0] ?? 0;
      expect(before).toBeGreaterThan(10);
      expect(before).toBeLessThan(11.5);

      // A new shape under the point: the cached shapes are dropped and the land is 0 miles away.
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(33.2, -84.0, 0.05)]);
      const [id] = [...near.keys()];
      expect((await stores.publicLands.landDistances({ ...at, radiusMiles: 50 })).get(id ?? 0)).toBe(0);
      expect((await stores.publicLands.landDistances(at)).get(id ?? 0)).toBe(0);
    });

    it('reports unknown lands when replacing shapes', async () => {
      expect(await stores.publicLands.replaceGeometries('NOPE', 'x', [square(30, -82, 0.1)])).toBe(false);
    });

    it('caches mapOutlines until shapes or published outlines change', async () => {
      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(33.0, -84.0, 0.05)]);
      const first = await stores.publicLands.mapOutlines();
      const second = await stores.publicLands.mapOutlines();
      expect(second).toBe(first);

      await stores.publicLands.replaceGeometries('NO POSITION VPA', 'shapes.geojson', [square(31.0, -83.0, 0.05)]);
      const third = await stores.publicLands.mapOutlines();
      expect(third).not.toBe(first);
      expect(third).toHaveLength(1);
    });
  });
});

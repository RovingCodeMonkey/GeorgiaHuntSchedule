import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditActor, LandGeometry, PublicLandInput, Stores } from '../../../src/domain/stores.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };

const square: LandGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [-84.1, 32.9],
      [-83.9, 32.9],
      [-83.9, 33.1],
      [-84.1, 33.1],
      [-84.1, 32.9],
    ],
  ],
};

describe('staff edits to public lands', () => {
  let stores: Stores;
  let nearId: number;
  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
    nearId = (await stores.publicLands.listDetailed()).find((l) => l.name === 'Near WMA')?.id ?? 0;
  });
  afterEach(async () => {
    await stores.close();
  });

  it('lists lands with links, a shape summary and hunt counts', async () => {
    const near = await stores.publicLands.get(nearId);
    expect(near).toMatchObject({
      name: 'Near WMA',
      nameKey: 'NEAR WMA',
      position: { lat: 33, lon: -84 },
      geometries: [{ source: 'csv', kind: 'Point', count: 1 }],
      hunts: 4,
      version: 1,
    });
  });

  it('creates a land and refuses a second one with the same name key', async () => {
    const input: PublicLandInput = {
      name: 'Sandy Creek WMA',
      locationType: 'WMA',
      zones: ['Green'],
      counties: ['Bibb', 'Jones'],
      position: { lat: 32.5, lon: -83.5 },
    };
    const created = await stores.publicLands.create(input, actor);
    expect(created).toMatchObject({ zones: ['Green'], counties: ['Bibb', 'Jones'], hunts: 0 });
    await expect(stores.publicLands.create({ ...input, name: 'sandy creek wma' }, actor)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('updates with the current version; hunts stay linked after a rename', async () => {
    const updated = await stores.publicLands.update(
      nearId,
      { name: 'Near Creek WMA', locationType: 'WMA', zones: ['Orange'], counties: [], position: null },
      1,
      actor,
    );
    expect(updated).toMatchObject({ name: 'Near Creek WMA', nameKey: 'NEAR CREEK WMA', version: 2, hunts: 4 });
    expect(updated.position).toBeNull();
    await expect(stores.publicLands.update(nearId, { ...updated, name: 'Again' }, 1, actor)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(stores.publicLands.update(nearId, { ...updated, name: 'Far WMA' }, 2, actor)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('stores uploaded shapes beside the locations-file point, and audits a summary', async () => {
    const land = await stores.publicLands.setGeometries(nearId, 'boundaries.geojson', [square], 1, actor);
    expect(land.geometries).toEqual([
      { source: 'boundaries.geojson', kind: 'Polygon', count: 1 },
      { source: 'csv', kind: 'Point', count: 1 },
    ]);
    expect((await stores.publicLands.geometries(nearId)).map((g) => g.geometry.type).sort()).toEqual([
      'Point',
      'Polygon',
    ]);
    // Inside the square: distance 0 through the spatial index.
    const near = await stores.publicLands.findNear({ lat: 33.05, lon: -83.95, radiusMiles: 1 });
    expect(near[0]).toMatchObject({ name: 'Near WMA', distanceMiles: 0 });

    const [entry] = (await stores.audit.list({ entity: 'publicLand' })).entries;
    expect(entry).toMatchObject({ action: 'geometry.upload' });
    expect(JSON.stringify(entry?.after)).not.toContain('coordinates');

    await expect(stores.publicLands.setGeometries(nearId, 'csv', [], 2, actor)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const cleared = await stores.publicLands.setGeometries(nearId, 'boundaries.geojson', [], 2, actor);
    expect(cleared.geometries).toEqual([{ source: 'csv', kind: 'Point', count: 1 }]);
  });

  it('deletes a land and unlinks its hunts without deleting them', async () => {
    const before = (await stores.hunts.searchHunts({ publicLandIds: [nearId] })).hunts;
    expect(await stores.publicLands.remove(nearId, 1, actor)).toEqual({ huntsUnlinked: 4 });
    expect(await stores.publicLands.get(nearId)).toBeNull();
    const after = await stores.hunts.getHunt(before[0]?.id ?? 0);
    expect(after).toMatchObject({ publicLandId: null, version: 2 });
  });
});

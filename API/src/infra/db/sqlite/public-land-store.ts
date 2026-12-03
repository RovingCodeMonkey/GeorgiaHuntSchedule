import { and, asc, count, eq, inArray, isNotNull, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { LocationInfo } from '../../../domain/location.js';
import { LocationTypeSchema, type LocationType } from '../../../domain/hunt.js';
import type {
  AuditActor,
  GeometrySummary,
  LandGeometry,
  LandPoint,
  NearbyLand,
  NearQuery,
  PublicLandDetail,
  PublicLandInput,
  PublicLandStore,
  StoredGeometry,
} from '../../../domain/stores.js';
import { distanceMiles, geometryBounds, searchBox } from '../../../lib/geo.js';
import { areaKey } from '../../../parser/text.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, lookupIds, settle, type SqliteTx } from './lookups.js';
import {
  animals,
  counties,
  hunts,
  publicLandAnimals,
  publicLandCounties,
  publicLandGeometries,
  publicLands,
  publicLandZones,
  zones,
} from './schema.js';

/** Geometry source written by the locations file import. */
export const CSV_SOURCE = 'csv';
const DEFAULT_NEAR_LIMIT = 50;

export class SqlitePublicLandStore implements PublicLandStore {
  constructor(private readonly db: SqliteDb) {}

  upsertLands(lands: readonly PublicLandInput[]): Promise<{ inserted: number; updated: number }> {
    return settle(() => this.db.transaction((tx) => upsertLandsTx(tx, lands)));
  }

  count(): Promise<number> {
    return settle(() => this.db.select({ n: count() }).from(publicLands).get()?.n ?? 0);
  }

  list(): Promise<LocationInfo[]> {
    return settle(() => this.listSync());
  }

  replaceGeometries(nameKey: string, source: string, geometries: readonly LandGeometry[]): Promise<boolean> {
    return settle(() =>
      this.db.transaction((tx) => {
        const land = tx.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.nameKey, nameKey)).get();
        if (!land) return false;
        writeGeometries(tx, land.id, source, geometries);
        return true;
      }),
    );
  }

  findNear(query: NearQuery): Promise<NearbyLand[]> {
    return settle(() => this.findNearSync(query));
  }

  points(ids: readonly number[]): Promise<Map<number, LandPoint>> {
    return settle(() => this.pointsSync(ids));
  }

  landDistances(query: Omit<NearQuery, 'limit'>): Promise<Map<number, number>> {
    return settle(() => new Map([...this.landHits(query)].map(([id, hit]) => [id, roundMiles(hit.distance)])));
  }

  listDetailed(): Promise<PublicLandDetail[]> {
    return settle(() => landDetails(this.db, null));
  }

  get(id: number): Promise<PublicLandDetail | null> {
    return settle(() => landDetails(this.db, id)[0] ?? null);
  }

  geometries(id: number): Promise<StoredGeometry[]> {
    return settle(() => {
      if (landDetails(this.db, id).length === 0) throw new NotFoundError(`No public land ${String(id)}`);
      return this.db
        .select({
          id: publicLandGeometries.id,
          source: publicLandGeometries.source,
          geojson: publicLandGeometries.geojson,
        })
        .from(publicLandGeometries)
        .where(eq(publicLandGeometries.publicLandId, id))
        .orderBy(asc(publicLandGeometries.id))
        .all()
        .map((g) => ({ id: g.id, source: g.source, geometry: parseGeometry(g.geojson) }));
    });
  }

  create(input: PublicLandInput, actor: AuditActor): Promise<PublicLandDetail> {
    return settle(() =>
      this.db.transaction((tx) => {
        const nameKey = areaKey(input.name);
        assertKeyFree(tx, nameKey, null);
        const id = tx
          .insert(publicLands)
          .values({ name: input.name.trim(), nameKey, locationType: input.locationType })
          .returning({ id: publicLands.id })
          .get().id;
        writeLandLinks(tx, id, input);
        const after = mustDetail(tx, id);
        recordAuditTx(tx, { actor, action: 'publicLand.create', entity: 'publicLand', entityId: String(id), after });
        return after;
      }),
    );
  }

  update(id: number, input: PublicLandInput, expectedVersion: number, actor: AuditActor): Promise<PublicLandDetail> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentLand(tx, id, expectedVersion);
        const nameKey = areaKey(input.name);
        assertKeyFree(tx, nameKey, id);
        tx.update(publicLands)
          .set({ name: input.name.trim(), nameKey, locationType: input.locationType, version: before.version + 1 })
          .where(eq(publicLands.id, id))
          .run();
        writeLandLinks(tx, id, input);
        const after = mustDetail(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'publicLand.update',
          entity: 'publicLand',
          entityId: String(id),
          before,
          after,
        });
        return after;
      }),
    );
  }

  remove(id: number, expectedVersion: number, actor: AuditActor): Promise<{ huntsUnlinked: number }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentLand(tx, id, expectedVersion);
        // Hunts keep their booklet names; the foreign key sets their land to null.
        tx.update(hunts)
          .set({ version: sql`${hunts.version} + 1` })
          .where(eq(hunts.publicLandId, id))
          .run();
        tx.delete(publicLands).where(eq(publicLands.id, id)).run();
        recordAuditTx(tx, { actor, action: 'publicLand.delete', entity: 'publicLand', entityId: String(id), before });
        return { huntsUnlinked: before.hunts };
      }),
    );
  }

  setGeometries(
    id: number,
    source: string,
    geometries: readonly LandGeometry[],
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<PublicLandDetail> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (source === CSV_SOURCE) {
          throw new ValidationError(`"${CSV_SOURCE}" is the locations-file point; change the land's position instead`);
        }
        const before = currentLand(tx, id, expectedVersion);
        writeGeometries(tx, id, source, geometries);
        tx.update(publicLands)
          .set({ version: before.version + 1 })
          .where(eq(publicLands.id, id))
          .run();
        const after = mustDetail(tx, id);
        // Shapes can be megabytes: the audit keeps a summary, not the coordinates.
        recordAuditTx(tx, {
          actor,
          action: geometries.length === 0 ? 'geometry.delete' : 'geometry.upload',
          entity: 'publicLand',
          entityId: String(id),
          before: before.geometries,
          after: { source, shapes: geometries.length, geometries: after.geometries },
        });
        return after;
      }),
    );
  }

  private listSync(): LocationInfo[] {
    const lands = this.db.select().from(publicLands).orderBy(asc(publicLands.name)).all();
    const zonesByLand = groupNames(
      this.db
        .select({ landId: publicLandZones.publicLandId, name: zones.name })
        .from(publicLandZones)
        .innerJoin(zones, eq(zones.id, publicLandZones.zoneId))
        .all(),
    );
    const countiesByLand = groupNames(
      this.db
        .select({ landId: publicLandCounties.publicLandId, name: counties.name })
        .from(publicLandCounties)
        .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
        .all(),
    );
    const points = new Map<number, { lat: number; lon: number }>();
    for (const g of this.db
      .select({ landId: publicLandGeometries.publicLandId, geojson: publicLandGeometries.geojson })
      .from(publicLandGeometries)
      .where(and(eq(publicLandGeometries.source, CSV_SOURCE), eq(publicLandGeometries.kind, 'Point')))
      .all()) {
      const geometry = parseGeometry(g.geojson);
      if (geometry.type === 'Point') {
        const [lon = 0, lat = 0] = geometry.coordinates;
        points.set(g.landId, { lat, lon });
      }
    }
    return lands.map((land) => ({
      name: land.name,
      key: land.nameKey,
      zones: zonesByLand.get(land.id) ?? [],
      counties: countiesByLand.get(land.id) ?? [],
      position: points.get(land.id) ?? null,
    }));
  }

  /** The locations-file point when present, else the centre of the land's first shape's bounds. */
  private pointsSync(ids: readonly number[]): Map<number, LandPoint> {
    const out = new Map<number, LandPoint>();
    for (const part of chunks([...new Set(ids)], IN_CHUNK)) {
      const rows = this.db
        .select({
          id: publicLands.id,
          name: publicLands.name,
          locationType: publicLands.locationType,
          source: publicLandGeometries.source,
          minLat: publicLandGeometries.minLat,
          maxLat: publicLandGeometries.maxLat,
          minLon: publicLandGeometries.minLon,
          maxLon: publicLandGeometries.maxLon,
        })
        .from(publicLands)
        .innerJoin(publicLandGeometries, eq(publicLandGeometries.publicLandId, publicLands.id))
        .where(inArray(publicLands.id, part))
        .orderBy(asc(publicLandGeometries.id))
        .all();
      for (const r of rows) {
        const existing = out.get(r.id);
        // Keep the first geometry, but let the locations-file point win.
        if (existing && r.source !== CSV_SOURCE) continue;
        out.set(r.id, {
          id: r.id,
          name: r.name,
          locationType: toLocationType(r.locationType),
          lat: (r.minLat + r.maxLat) / 2,
          lon: (r.minLon + r.maxLon) / 2,
        });
      }
    }
    return out;
  }

  /** Closest lands first, with names, types and available animals. */
  private findNearSync(query: NearQuery): NearbyLand[] {
    const best = this.landHits(query);
    const ranked = [...best].sort((a, b) => a[1].distance - b[1].distance).slice(0, query.limit ?? DEFAULT_NEAR_LIMIT);
    if (ranked.length === 0) return [];

    const ids = ranked.map(([id]) => id);
    const lands = new Map(
      this.db
        .select({ id: publicLands.id, name: publicLands.name, locationType: publicLands.locationType })
        .from(publicLands)
        .where(inArray(publicLands.id, ids))
        .all()
        .map((l) => [l.id, l]),
    );
    const animalsByLand = groupNames(
      this.db
        .select({ landId: publicLandAnimals.publicLandId, name: animals.name })
        .from(publicLandAnimals)
        .innerJoin(animals, eq(animals.id, publicLandAnimals.animalId))
        .where(inArray(publicLandAnimals.publicLandId, ids))
        .all(),
    );

    return ranked.flatMap(([id, hit]) => {
      const land = lands.get(id);
      if (!land) return [];
      return [
        {
          id,
          name: land.name,
          locationType: toLocationType(land.locationType),
          distanceMiles: roundMiles(hit.distance),
          closestGeometry: hit.kind,
          animals: [...(animalsByLand.get(id) ?? [])].sort(),
        },
      ];
    });
  }

  /**
   * Every land within the radius → its closest geometry:
   * 1. R*Tree: geometries whose bounding box meets the search box (cheap, indexed).
   * 2. Exact great-circle distance to each candidate; keep each land's closest geometry.
   * 3. Drop lands beyond the radius.
   */
  private landHits(query: Omit<NearQuery, 'limit'>): Map<number, { distance: number; kind: LandGeometry['type'] }> {
    const radius = query.radiusMiles ?? Number.POSITIVE_INFINITY;
    // With a radius the R*Tree picks candidates; without one every shape is measured.
    const box = Number.isFinite(radius) ? searchBox(query.lat, query.lon, radius) : null;
    const candidates = box
      ? this.db.all<{ landId: number; kind: string; geojson: string }>(sql`
          SELECT g.public_land_id AS landId, g.kind AS kind, g.geojson AS geojson
          FROM public_land_geometry_rtree r
          JOIN public_land_geometries g ON g.id = r.id
          WHERE r.max_lon >= ${box.minLon} AND r.min_lon <= ${box.maxLon}
            AND r.max_lat >= ${box.minLat} AND r.min_lat <= ${box.maxLat}`)
      : this.db
          .select({
            landId: publicLandGeometries.publicLandId,
            kind: publicLandGeometries.kind,
            geojson: publicLandGeometries.geojson,
          })
          .from(publicLandGeometries)
          .all();

    const allowed = query.animal === undefined ? null : this.landsWithAnimal(query.animal);
    const best = new Map<number, { distance: number; kind: LandGeometry['type'] }>();
    for (const c of candidates) {
      if (allowed && !allowed.has(c.landId)) continue;
      const geometry = parseGeometry(c.geojson);
      const distance = distanceMiles(query.lat, query.lon, geometry);
      const current = best.get(c.landId);
      if (distance <= radius && (!current || distance < current.distance)) {
        best.set(c.landId, { distance, kind: geometry.type });
      }
    }
    return best;
  }

  private landsWithAnimal(animal: string): Set<number> {
    const rows = this.db
      .select({ landId: publicLandAnimals.publicLandId })
      .from(publicLandAnimals)
      .innerJoin(animals, eq(animals.id, publicLandAnimals.animalId))
      .where(sql`lower(${animals.name}) = ${animal.trim().toLowerCase()}`)
      .all();
    return new Set(rows.map((r) => r.landId));
  }
}

function upsertLandsTx(tx: SqliteTx, lands: readonly PublicLandInput[]): { inserted: number; updated: number } {
  const zoneIds = lookupIds(
    tx,
    zones,
    lands.flatMap((l) => l.zones),
  );
  const countyIds = lookupIds(
    tx,
    counties,
    lands.flatMap((l) => l.counties),
  );
  let inserted = 0;
  let updated = 0;

  for (const land of lands) {
    const nameKey = areaKey(land.name);
    const existing = tx.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.nameKey, nameKey)).get();
    let id: number;
    if (existing) {
      id = existing.id;
      tx.update(publicLands)
        .set({ name: land.name, locationType: land.locationType, version: sql`${publicLands.version} + 1` })
        .where(eq(publicLands.id, id))
        .run();
      updated++;
    } else {
      id = tx
        .insert(publicLands)
        .values({ name: land.name, nameKey, locationType: land.locationType })
        .returning({ id: publicLands.id })
        .get().id;
      inserted++;
    }
    writeLandLinks(tx, id, land, { zoneIds, countyIds });
  }
  return { inserted, updated };
}

/** Replaces a land's zones, counties and locations-file point (new zone/county names are added). */
function writeLandLinks(
  tx: SqliteTx,
  id: number,
  land: PublicLandInput,
  ids?: { zoneIds: ReadonlyMap<string, number>; countyIds: ReadonlyMap<string, number> },
): void {
  const zoneIds = ids?.zoneIds ?? lookupIds(tx, zones, land.zones);
  const countyIds = ids?.countyIds ?? lookupIds(tx, counties, land.counties);

  tx.delete(publicLandZones).where(eq(publicLandZones.publicLandId, id)).run();
  const zoneLinks = [...new Set(land.zones.map((z) => z.trim()))].flatMap((z) => {
    const zoneId = zoneIds.get(z);
    return zoneId === undefined ? [] : [{ publicLandId: id, zoneId }];
  });
  if (zoneLinks.length > 0) tx.insert(publicLandZones).values(zoneLinks).run();

  tx.delete(publicLandCounties).where(eq(publicLandCounties.publicLandId, id)).run();
  const countyLinks = [...new Set(land.counties.map((c) => c.trim()))].flatMap((c) => {
    const countyId = countyIds.get(c);
    return countyId === undefined ? [] : [{ publicLandId: id, countyId }];
  });
  if (countyLinks.length > 0) tx.insert(publicLandCounties).values(countyLinks).run();

  const point: LandGeometry[] = land.position
    ? [{ type: 'Point', coordinates: [land.position.lon, land.position.lat] }]
    : [];
  writeGeometries(tx, id, CSV_SOURCE, point);
}

/** Lands with their links, geometry summary and hunt count; one land when `onlyId` is given. */
function landDetails(db: SqliteDb | SqliteTx, onlyId: number | null): PublicLandDetail[] {
  const one = (landColumn: AnyColumn): SQL | undefined => (onlyId === null ? undefined : eq(landColumn, onlyId));
  const lands = db
    .select()
    .from(publicLands)
    .where(onlyId === null ? undefined : eq(publicLands.id, onlyId))
    .orderBy(asc(publicLands.name))
    .all();
  if (lands.length === 0) return [];

  const zonesByLand = groupNames(
    db
      .select({ landId: publicLandZones.publicLandId, name: zones.name })
      .from(publicLandZones)
      .innerJoin(zones, eq(zones.id, publicLandZones.zoneId))
      .where(one(publicLandZones.publicLandId))
      .orderBy(asc(zones.name))
      .all(),
  );
  const countiesByLand = groupNames(
    db
      .select({ landId: publicLandCounties.publicLandId, name: counties.name })
      .from(publicLandCounties)
      .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
      .where(one(publicLandCounties.publicLandId))
      .orderBy(asc(counties.name))
      .all(),
  );
  const shapes = db
    .select({
      landId: publicLandGeometries.publicLandId,
      source: publicLandGeometries.source,
      kind: publicLandGeometries.kind,
      geojson: sql<
        string | null
      >`CASE WHEN ${publicLandGeometries.source} = ${CSV_SOURCE} AND ${publicLandGeometries.kind} = 'Point' THEN ${publicLandGeometries.geojson} END`,
      n: count(),
    })
    .from(publicLandGeometries)
    .where(one(publicLandGeometries.publicLandId))
    .groupBy(publicLandGeometries.publicLandId, publicLandGeometries.source, publicLandGeometries.kind)
    .all();
  const huntCounts = new Map(
    db
      .select({ landId: hunts.publicLandId, n: count() })
      .from(hunts)
      .where(onlyId === null ? isNotNull(hunts.publicLandId) : eq(hunts.publicLandId, onlyId))
      .groupBy(hunts.publicLandId)
      .all()
      .map((r) => [r.landId, r.n]),
  );

  const summaries = new Map<number, GeometrySummary[]>();
  const points = new Map<number, { lat: number; lon: number }>();
  for (const s of shapes) {
    const kind = parseKind(s.kind);
    if (kind) summaries.set(s.landId, [...(summaries.get(s.landId) ?? []), { source: s.source, kind, count: s.n }]);
    if (s.geojson !== null) {
      const geometry = parseGeometry(s.geojson);
      if (geometry.type === 'Point')
        points.set(s.landId, { lon: geometry.coordinates[0] ?? 0, lat: geometry.coordinates[1] ?? 0 });
    }
  }

  return lands.map((land) => ({
    id: land.id,
    name: land.name,
    nameKey: land.nameKey,
    locationType: toLocationType(land.locationType),
    zones: zonesByLand.get(land.id) ?? [],
    counties: countiesByLand.get(land.id) ?? [],
    position: points.get(land.id) ?? null,
    geometries: summaries.get(land.id) ?? [],
    hunts: huntCounts.get(land.id) ?? 0,
    version: land.version,
  }));
}

function mustDetail(tx: SqliteTx, id: number): PublicLandDetail {
  const land = landDetails(tx, id)[0];
  if (!land) throw new NotFoundError(`No public land ${String(id)}`);
  return land;
}

/** The land at the version the editor read; NotFoundError or ConflictError otherwise. */
function currentLand(tx: SqliteTx, id: number, expectedVersion: number): PublicLandDetail {
  const land = mustDetail(tx, id);
  if (land.version !== expectedVersion) {
    throw new ConflictError('Someone else changed this public land since you opened it; reload it and try again');
  }
  return land;
}

/** Names match booklets by key, so two lands can't share one. */
function assertKeyFree(tx: SqliteTx, nameKey: string, exceptId: number | null): void {
  const clash = tx
    .select({ id: publicLands.id, name: publicLands.name })
    .from(publicLands)
    .where(eq(publicLands.nameKey, nameKey))
    .get();
  if (clash && clash.id !== exceptId) throw new ConflictError(`"${clash.name}" already has that name`);
}

function parseKind(kind: string): LandGeometry['type'] | null {
  return GEOMETRY_TYPES.has(kind) ? (kind as LandGeometry['type']) : null;
}

/** Replaces one land's geometries from one source; the R*Tree follows via triggers. */
function writeGeometries(tx: SqliteTx, landId: number, source: string, geometries: readonly LandGeometry[]): void {
  tx.delete(publicLandGeometries)
    .where(and(eq(publicLandGeometries.publicLandId, landId), eq(publicLandGeometries.source, source)))
    .run();
  for (const part of chunks(geometries, IN_CHUNK)) {
    if (part.length === 0) continue;
    tx.insert(publicLandGeometries)
      .values(
        part.map((geometry) => {
          const b = geometryBounds(geometry);
          return {
            publicLandId: landId,
            kind: geometry.type,
            geojson: JSON.stringify(geometry),
            source,
            minLat: b.minLat,
            maxLat: b.maxLat,
            minLon: b.minLon,
            maxLon: b.maxLon,
          };
        }),
      )
      .run();
  }
}

const GEOMETRY_TYPES: ReadonlySet<string> = new Set(['Point', 'MultiPoint', 'Polygon', 'MultiPolygon']);

/** Stored GeoJSON is written by this store; guard against hand-edited rows anyway. */
function parseGeometry(json: string): LandGeometry {
  const value: unknown = JSON.parse(json);
  if (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    GEOMETRY_TYPES.has(value.type) &&
    'coordinates' in value
  ) {
    return value as LandGeometry;
  }
  throw new Error('Stored geometry is not a Point, MultiPoint, Polygon or MultiPolygon');
}

function groupNames(rows: readonly { landId: number; name: string }[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const { landId, name } of rows) out.set(landId, [...(out.get(landId) ?? []), name]);
  return out;
}

/** Hundredths of a mile: stable for sorting and display. */
function roundMiles(miles: number): number {
  return Math.round(miles * 100) / 100;
}

function toLocationType(value: string | null): LocationType | null {
  const parsed = LocationTypeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

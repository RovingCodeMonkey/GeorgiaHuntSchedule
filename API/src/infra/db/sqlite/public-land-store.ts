import { and, asc, count, eq, inArray, isNotNull, notInArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import turfArea from '@turf/area';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon } from 'geojson';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import {
  RESERVED_GEOMETRY_SOURCES,
  SEED_GEOMETRY_SOURCE,
  type OutlineBasis,
  type OutlineSource,
  type StoredLandOutline,
} from '../../../domain/land-outlines.js';
import type { LocationInfo } from '../../../domain/location.js';
import { LAND_ORIGINS, PUBLIC_LANDS_SEED_KEY, type LandOrigin } from '../../../domain/public-lands-seed.js';
import type {
  AuditActor,
  GeometrySummary,
  LandGeometry,
  LandMapOutline,
  LandMapTarget,
  LandPoint,
  NearbyLand,
  NearQuery,
  PublicLandDetail,
  PublicLandInput,
  PublicLandStore,
  SeedLandInput,
  SeedLandsResult,
  StoredGeometry,
} from '../../../domain/stores.js';
import {
  compiledDistanceMiles,
  compileGeometry,
  geometryBounds,
  interiorPoint,
  searchBox,
  trustedAccess,
  type CompiledGeometry,
} from '../../../lib/geo.js';
import { areaKey } from '../../../parser/text.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, lookupIds, settle, toLocationType, type SqliteTx } from './lookups.js';
import {
  animals,
  counties,
  hunts,
  publicLandAnimals,
  publicLandCounties,
  publicLandGeometries,
  publicLandOutlines,
  publicLands,
  publicLandZones,
  seededLandKeys,
  seedFiles,
  zones,
} from './schema.js';

/** Geometry source written by the locations file import. */
export const CSV_SOURCE = 'csv';
const DEFAULT_NEAR_LIMIT = 50;
const POLYGON_KINDS: ReadonlySet<string> = new Set(['Polygon', 'MultiPolygon']);
/** Map pins computed inside outlines, kept until this many (then started afresh). */
const PIN_CACHE_SIZE = 2000;

/** A `public_land_geometries` row held in memory (`SqlitePublicLandStore.geometryCache`). */
interface CachedGeometryRow {
  readonly id: number;
  readonly landId: number;
  readonly source: string;
  readonly geometry: LandGeometry;
  readonly compiled: CompiledGeometry;
}

/** One geometry row of a land with its name and box (`shapeRowsSync`). */
interface ShapeRow {
  readonly id: number;
  readonly name: string;
  readonly locationType: string | null;
  readonly geometryId: number;
  readonly source: string;
  readonly kind: string;
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
}

interface GeometryCache {
  readonly list: readonly CachedGeometryRow[];
  readonly byId: ReadonlyMap<number, CachedGeometryRow>;
  /** Each land's rows, in id order. */
  readonly byLand: ReadonlyMap<number, readonly CachedGeometryRow[]>;
}

export class SqlitePublicLandStore implements PublicLandStore {
  /** Pins inside outlines by geometry row ids (`interiorOf`). */
  private readonly pins = new Map<string, { lat: number; lon: number } | null>();
  /** Every geometry row, parsed and compiled for distance checks, until geometries change. */
  private geometryRows: GeometryCache | null = null;
  /** Lands with polygons (`landsWithOutline`). */
  private outlineLandIds: Set<number> | null = null;
  /** Built `mapOutlinesSync` payload until geometries or outlines change. */
  private cachedMapOutlines: readonly LandMapOutline[] | null = null;

  constructor(private readonly db: SqliteDb) {}

  /** Drops in-memory geometry and outline caches after any geometry/outline mutation. */
  invalidateGeometryCache(): void {
    this.pins.clear();
    this.geometryRows = null;
    this.outlineLandIds = null;
    this.cachedMapOutlines = null;
  }

  /**
   * Every `public_land_geometries` row, parsed and compiled (`compileGeometry`), read once and kept
   * until `invalidateGeometryCache`: about 2 MB for the seed outlines, compiled in about 20 ms.
   */
  private geometryCache(): GeometryCache {
    if (this.geometryRows !== null) return this.geometryRows;
    const list = this.db
      .select({
        id: publicLandGeometries.id,
        landId: publicLandGeometries.publicLandId,
        source: publicLandGeometries.source,
        geojson: publicLandGeometries.geojson,
      })
      .from(publicLandGeometries)
      .orderBy(asc(publicLandGeometries.id))
      .all()
      .map(({ geojson, ...row }): CachedGeometryRow => {
        const geometry = parseGeometry(geojson);
        return { ...row, geometry, compiled: compileGeometry(geometry) };
      });
    const byLand = new Map<number, CachedGeometryRow[]>();
    for (const row of list) {
      const rows = byLand.get(row.landId);
      if (rows) rows.push(row);
      else byLand.set(row.landId, [row]);
    }
    this.geometryRows = { list, byId: new Map(list.map((r) => [r.id, r])), byLand };
    return this.geometryRows;
  }

  /** A geometry row's parsed shape (from `geometryCache`). */
  private cachedGeometry(id: number): LandGeometry | null {
    return this.geometryCache().byId.get(id)?.geometry ?? null;
  }

  upsertLands(lands: readonly PublicLandInput[]): Promise<{ inserted: number; updated: number }> {
    return settle(() => {
      const result = this.db.transaction((tx) => upsertLandsTx(tx, lands));
      this.invalidateGeometryCache();
      return result;
    });
  }

  addSeedLands(lands: readonly SeedLandInput[], hash: string): Promise<SeedLandsResult> {
    return settle(() => {
      const result = this.db.transaction((tx) => addSeedLandsTx(tx, lands, hash));
      this.invalidateGeometryCache();
      return result;
    });
  }

  count(): Promise<number> {
    return settle(() => this.db.select({ n: count() }).from(publicLands).get()?.n ?? 0);
  }

  list(): Promise<LocationInfo[]> {
    return settle(() => this.listSync());
  }

  replaceGeometries(nameKey: string, source: string, geometries: readonly LandGeometry[]): Promise<boolean> {
    return settle(() => {
      const updated = this.db.transaction((tx) => {
        const land = tx.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.nameKey, nameKey)).get();
        if (!land) return false;
        assertStaffSource(source);
        writeGeometries(tx, land.id, source, geometries);
        syncSeedTx(tx, land.id);
        return true;
      });
      if (updated) this.invalidateGeometryCache();
      return updated;
    });
  }

  findNear(query: NearQuery): Promise<NearbyLand[]> {
    return settle(() => this.findNearSync(query));
  }

  points(ids: readonly number[]): Promise<Map<number, LandPoint>> {
    return settle(() => this.pointsSync(ids));
  }

  mapTargets(ids: readonly number[]): Promise<Map<number, LandMapTarget>> {
    return settle(() => this.mapTargetsSync(ids));
  }

  landsAt(lat: number, lon: number): Promise<readonly { id: number; name: string }[]> {
    return settle(() => {
      const cache = this.geometryCache();
      // The R*Tree picks the shapes whose box holds the point; the shape itself decides.
      const hits = this.db
        .all<{ id: number }>(
          sql`
          SELECT r.id AS id FROM public_land_geometry_rtree r
          WHERE r.min_lon <= ${lon} AND r.max_lon >= ${lon} AND r.min_lat <= ${lat} AND r.max_lat >= ${lat}`,
        )
        .flatMap(({ id }) => cache.byId.get(id) ?? [])
        .filter((g) => POLYGON_KINDS.has(g.geometry.type))
        .filter((g) => booleanPointInPolygon([lon, lat], g.geometry as Polygon | MultiPolygon));
      // A land inside another (a WMA in a national forest) is the better answer: the smaller shape wins.
      const sizes = new Map<number, number>();
      for (const g of hits) {
        const size = turfArea(g.geometry as Polygon | MultiPolygon);
        sizes.set(g.landId, Math.min(sizes.get(g.landId) ?? Number.POSITIVE_INFINITY, size));
      }
      if (sizes.size === 0) return [];
      const names = new Map(
        this.db
          .select({ id: publicLands.id, name: publicLands.name })
          .from(publicLands)
          .where(inArray(publicLands.id, [...sizes.keys()]))
          .all()
          .map((r) => [r.id, r.name]),
      );
      return [...sizes.entries()]
        .sort((a, b) => a[1] - b[1] || a[0] - b[0])
        .flatMap(([id]) => {
          const name = names.get(id);
          return name === undefined ? [] : [{ id, name }];
        });
    });
  }

  mapOutlines(): Promise<readonly LandMapOutline[]> {
    return settle(() => this.mapOutlinesSync());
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

  nameOf(id: number): Promise<string | null> {
    return settle(
      () =>
        this.db.select({ name: publicLands.name }).from(publicLands).where(eq(publicLands.id, id)).get()?.name ?? null,
    );
  }

  namesOf(ids: readonly number[]): Promise<ReadonlyMap<number, string>> {
    return settle(() => {
      const rows = [...chunks(ids, IN_CHUNK)].flatMap((part) =>
        this.db
          .select({ id: publicLands.id, name: publicLands.name })
          .from(publicLands)
          .where(inArray(publicLands.id, part))
          .all(),
      );
      return new Map(rows.map((r) => [r.id, r.name]));
    });
  }

  geometries(id: number): Promise<StoredGeometry[]> {
    return settle(() => {
      const land = this.db.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.id, id)).get();
      if (!land) throw new NotFoundError(`No public land ${String(id)}`);
      return (this.geometryCache().byLand.get(id) ?? []).map((g) => ({
        id: g.id,
        source: g.source,
        geometry: g.geometry,
      }));
    });
  }

  create(input: PublicLandInput, actor: AuditActor): Promise<PublicLandDetail> {
    return settle(() => {
      const after = this.db.transaction((tx) => {
        const nameKey = areaKey(input.name);
        assertKeyFree(tx, nameKey, null);
        const id = tx
          .insert(publicLands)
          .values({ name: input.name.trim(), nameKey, locationType: input.locationType, origin: 'staff' })
          .returning({ id: publicLands.id })
          .get().id;
        writeLandLinks(tx, id, input);
        const detail = mustDetail(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'publicLand.create',
          entity: 'publicLand',
          entityId: String(id),
          after: detail,
        });
        return detail;
      });
      this.invalidateGeometryCache();
      return after;
    });
  }

  update(id: number, input: PublicLandInput, expectedVersion: number, actor: AuditActor): Promise<PublicLandDetail> {
    return settle(() => {
      const after = this.db.transaction((tx) => {
        const before = currentLand(tx, id, expectedVersion);
        const nameKey = areaKey(input.name);
        assertKeyFree(tx, nameKey, id);
        tx.update(publicLands)
          .set({ name: input.name.trim(), nameKey, locationType: input.locationType, version: before.version + 1 })
          .where(eq(publicLands.id, id))
          .run();
        writeLandLinks(tx, id, input);
        const detail = mustDetail(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'publicLand.update',
          entity: 'publicLand',
          entityId: String(id),
          before,
          after: detail,
        });
        return detail;
      });
      this.invalidateGeometryCache();
      return after;
    });
  }

  remove(id: number, expectedVersion: number, actor: AuditActor): Promise<{ huntsUnlinked: number }> {
    return settle(() => {
      const result = this.db.transaction((tx) => {
        const before = currentLand(tx, id, expectedVersion);
        // Hunts keep their booklet names; the foreign key sets their land to null.
        tx.update(hunts)
          .set({ version: sql`${hunts.version} + 1` })
          .where(eq(hunts.publicLandId, id))
          .run();
        tx.delete(publicLands).where(eq(publicLands.id, id)).run();
        recordAuditTx(tx, { actor, action: 'publicLand.delete', entity: 'publicLand', entityId: String(id), before });
        return { huntsUnlinked: before.hunts };
      });
      this.invalidateGeometryCache();
      return result;
    });
  }

  setGeometries(
    id: number,
    source: string,
    geometries: readonly LandGeometry[],
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<PublicLandDetail> {
    return settle(() => {
      const after = this.db.transaction((tx) => {
        // Removing the published outline hides it (reloads keep it hidden); nothing else writes "seed".
        const hideSeed = source === SEED_GEOMETRY_SOURCE && geometries.length === 0;
        if (!hideSeed) assertStaffSource(source);
        const before = currentLand(tx, id, expectedVersion);
        if (hideSeed) {
          tx.update(publicLandOutlines)
            .set({ hiddenByStaff: true, hiddenAt: new Date().toISOString() })
            .where(eq(publicLandOutlines.publicLandId, id))
            .run();
        } else {
          writeGeometries(tx, id, source, geometries);
        }
        syncSeedTx(tx, id);
        tx.update(publicLands)
          .set({ version: before.version + 1 })
          .where(eq(publicLands.id, id))
          .run();
        const detail = mustDetail(tx, id);
        // Shapes can be megabytes: the audit keeps a summary, not the coordinates.
        recordAuditTx(tx, {
          actor,
          action: geometries.length === 0 ? 'geometry.delete' : 'geometry.upload',
          entity: 'publicLand',
          entityId: String(id),
          before: before.geometries,
          after: { source, shapes: geometries.length, geometries: detail.geometries },
        });
        return detail;
      });
      this.invalidateGeometryCache();
      return after;
    });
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
      locationType: toLocationType(land.locationType),
    }));
  }

  /**
   * One map pin per land: a point inside its outline (published or staff's polygons) when it has
   * one, else its locations-file point (a rough access point), else the centre of its first shape.
   */
  private pointsSync(ids: readonly number[]): Map<number, LandPoint> {
    const out = new Map<number, LandPoint>();
    for (const [id, shapes] of this.shapeRowsSync(ids)) {
      const pin = this.pinOf(shapes);
      if (pin) out.set(id, pin);
    }
    return out;
  }

  /**
   * Where the hunt cards' outside map links point: the locations-file point where `trustedAccess`
   * trusts it (the same rule as the area page's Directions), else the map pin; with the box around
   * all the land's polygon rows, so onX can fit the land.
   */
  private mapTargetsSync(ids: readonly number[]): Map<number, LandMapTarget> {
    const out = new Map<number, LandMapTarget>();
    const cache = this.geometryCache();
    for (const [id, shapes] of this.shapeRowsSync(ids)) {
      const pin = this.pinOf(shapes);
      if (!pin) continue;
      const polygons = shapes.filter((s) => POLYGON_KINDS.has(s.kind));
      const csvRow = shapes.find((s) => s.source === CSV_SOURCE && s.kind === 'Point');
      const csv = csvRow ? { lat: csvRow.minLat, lon: csvRow.minLon } : null;
      const compiled = polygons.flatMap((s) => {
        const row = cache.byId.get(s.geometryId);
        return row ? [row.compiled] : [];
      });
      const to = trustedAccess(csv, compiled) ?? { lat: pin.lat, lon: pin.lon };
      const bounds =
        polygons.length > 0
          ? ([
              Math.min(...polygons.map((s) => s.minLon)),
              Math.min(...polygons.map((s) => s.minLat)),
              Math.max(...polygons.map((s) => s.maxLon)),
              Math.max(...polygons.map((s) => s.maxLat)),
            ] as const)
          : null;
      out.set(id, { to, bounds });
    }
    return out;
  }

  /** Each land's geometry rows (with names and boxes), in id order; lands without any are absent. */
  private shapeRowsSync(ids: readonly number[]): Map<number, ShapeRow[]> {
    const byLand = new Map<number, ShapeRow[]>();
    for (const part of chunks([...new Set(ids)], IN_CHUNK)) {
      const rows = this.db
        .select({
          id: publicLands.id,
          name: publicLands.name,
          locationType: publicLands.locationType,
          geometryId: publicLandGeometries.id,
          source: publicLandGeometries.source,
          kind: publicLandGeometries.kind,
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
        const list = byLand.get(r.id);
        if (list) list.push(r);
        else byLand.set(r.id, [r]);
      }
    }
    return byLand;
  }

  /**
   * A land's map pin: a point inside its outline (published or staff's polygons) when it has one,
   * else its locations-file point (a rough access point), else the centre of its first shape.
   */
  private pinOf(shapes: readonly ShapeRow[]): LandPoint | null {
    const first = shapes[0];
    if (!first) return null;
    const polygonIds = shapes.filter((s) => POLYGON_KINDS.has(s.kind)).map((s) => s.geometryId);
    const fallback = shapes.find((s) => s.source === CSV_SOURCE) ?? first;
    const pin = (polygonIds.length > 0 ? this.interiorOf(polygonIds) : null) ?? {
      lat: (fallback.minLat + fallback.maxLat) / 2,
      lon: (fallback.minLon + fallback.maxLon) / 2,
    };
    return { id: first.id, name: first.name, locationType: toLocationType(first.locationType), ...pin };
  }

  /** The shown polygon rows of every land, one MultiPolygon each, without `parent` guesses. */
  private mapOutlinesSync(): readonly LandMapOutline[] {
    if (this.cachedMapOutlines !== null) return this.cachedMapOutlines;
    const rows = this.db
      .select({
        id: publicLands.id,
        geometryId: publicLandGeometries.id,
        locationType: publicLands.locationType,
        source: publicLandGeometries.source,
        published: publicLandOutlines.source,
        basis: publicLandOutlines.basis,
      })
      .from(publicLandGeometries)
      .innerJoin(publicLands, eq(publicLands.id, publicLandGeometries.publicLandId))
      .leftJoin(publicLandOutlines, eq(publicLandOutlines.publicLandId, publicLands.id))
      .where(inArray(publicLandGeometries.kind, [...POLYGON_KINDS]))
      .orderBy(asc(publicLands.id), asc(publicLandGeometries.id))
      .all();
    const out = new Map<number, { outline: LandMapOutline; polygons: MultiPolygon['coordinates'] }>();
    for (const r of rows) {
      const seed = r.source === SEED_GEOMETRY_SOURCE;
      if (seed && r.basis === 'parent') continue;
      const g = this.cachedGeometry(r.geometryId);
      if (!g) continue;
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      const entry = out.get(r.id);
      if (entry) {
        entry.polygons.push(...polygons);
        continue;
      }
      const all = [...polygons];
      out.set(r.id, {
        polygons: all,
        outline: {
          id: r.id,
          locationType: toLocationType(r.locationType),
          source: seed && r.published !== null ? (r.published as OutlineSource) : null,
          geometry: { type: 'MultiPolygon', coordinates: all },
        },
      });
    }
    this.cachedMapOutlines = [...out.values()].map((e) => e.outline);
    return this.cachedMapOutlines;
  }

  /** A point inside these polygon rows, cached by row ids (rewritten shapes get new ids). */
  private interiorOf(geometryIds: readonly number[]): { lat: number; lon: number } | null {
    const key = geometryIds.join(',');
    const cached = this.pins.get(key);
    if (cached !== undefined) return cached;
    const polygons = geometryIds.flatMap((id) => {
      const g = this.cachedGeometry(id);
      return g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    });
    const pin = interiorPoint(polygons);
    if (this.pins.size >= PIN_CACHE_SIZE) this.pins.clear();
    this.pins.set(key, pin);
    return pin;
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
   * 1. R*Tree: geometries whose bounding box meets the search box (cheap, indexed); without a radius,
   *    every geometry. Shapes come from `geometryCache`, so no GeoJSON is read per search.
   * 2. Exact great-circle distance to each candidate (`compiledDistanceMiles`, skipping parts beyond
   *    the radius); keep each land's closest geometry. A land with an outline is measured to its
   *    outline only (0 inside): its locations-file point is a rough access point, not the land.
   * 3. Drop lands beyond the radius.
   */
  private landHits(query: Omit<NearQuery, 'limit'>): Map<number, { distance: number; kind: LandGeometry['type'] }> {
    const radius = query.radiusMiles ?? Number.POSITIVE_INFINITY;
    // With a radius the R*Tree picks candidates; without one every shape is measured.
    const box = Number.isFinite(radius) ? searchBox(query.lat, query.lon, radius) : null;
    const cache = this.geometryCache();
    const candidates = box
      ? this.db
          .all<{ id: number }>(
            sql`
            SELECT r.id AS id FROM public_land_geometry_rtree r
            WHERE r.max_lon >= ${box.minLon} AND r.min_lon <= ${box.maxLon}
              AND r.max_lat >= ${box.minLat} AND r.min_lat <= ${box.maxLat}`,
          )
          .flatMap(({ id }) => cache.byId.get(id) ?? [])
      : cache.list;

    const allowed = query.animal === undefined ? null : this.landsWithAnimal(query.animal);
    const outlined = this.landsWithOutline();
    const best = new Map<number, { distance: number; kind: LandGeometry['type'] }>();
    for (const c of candidates) {
      if (allowed && !allowed.has(c.landId)) continue;
      if (c.source === CSV_SOURCE && outlined.has(c.landId)) continue;
      const distance = compiledDistanceMiles(query.lat, query.lon, c.compiled, radius);
      const current = best.get(c.landId);
      if (distance <= radius && (!current || distance < current.distance)) {
        best.set(c.landId, { distance, kind: c.geometry.type });
      }
    }
    return best;
  }

  /** Lands with polygons (a published outline or staff's shapes). */
  private landsWithOutline(): Set<number> {
    if (this.outlineLandIds !== null) return this.outlineLandIds;
    const rows = this.db
      .selectDistinct({ landId: publicLandGeometries.publicLandId })
      .from(publicLandGeometries)
      .where(inArray(publicLandGeometries.kind, [...POLYGON_KINDS]))
      .all();
    this.outlineLandIds = new Set(rows.map((r) => r.landId));
    return this.outlineLandIds;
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

function addSeedLandsTx(tx: SqliteTx, lands: readonly SeedLandInput[], hash: string): SeedLandsResult {
  const now = new Date().toISOString();
  const seeded = new Set(
    tx
      .select({ key: seededLandKeys.key })
      .from(seededLandKeys)
      .all()
      .map((r) => r.key),
  );
  const held = new Set(
    tx
      .select({ key: publicLands.nameKey })
      .from(publicLands)
      .all()
      .map((r) => r.key),
  );
  const fresh = lands.filter((l) => !seeded.has(areaKey(l.name)) && !held.has(areaKey(l.name)));
  const ids = {
    zoneIds: lookupIds(
      tx,
      zones,
      fresh.flatMap((l) => l.zones),
    ),
    countyIds: lookupIds(
      tx,
      counties,
      fresh.flatMap((l) => l.counties),
    ),
  };
  for (const land of fresh) {
    const id = tx
      .insert(publicLands)
      .values({
        name: land.name.trim(),
        nameKey: areaKey(land.name),
        locationType: land.locationType,
        origin: land.origin,
      })
      .returning({ id: publicLands.id })
      .get().id;
    writeLandLinks(tx, id, land, ids);
  }
  const recounted = correctSeedCounties(
    tx,
    lands.filter((l) => held.has(areaKey(l.name))),
  );
  const keys = [...new Set(lands.map((l) => areaKey(l.name)))].filter((k) => !seeded.has(k));
  for (const part of chunks(keys, IN_CHUNK)) {
    tx.insert(seededLandKeys)
      .values(part.map((key) => ({ key, seededAt: now })))
      .onConflictDoNothing()
      .run();
  }
  const row = { sha256: hash, loadedAt: now };
  tx.insert(seedFiles)
    .values({ key: PUBLIC_LANDS_SEED_KEY, ...row })
    .onConflictDoUpdate({ target: seedFiles.key, set: row })
    .run();
  return { added: fresh.map((l) => l.name.trim()), ...recounted };
}

/**
 * Gives the lands a database holds the file's counties, where they differ. A land staff created or changed
 * (`version` above 1) keeps its own and is reported. The version stays, so a later correction still reaches the land.
 */
function correctSeedCounties(tx: SqliteTx, lands: readonly SeedLandInput[]): Omit<SeedLandsResult, 'added'> {
  const stored = new Map(
    tx
      .select()
      .from(publicLands)
      .all()
      .map((l) => [l.nameKey, l]),
  );
  const countiesOf = new Map<number, string[]>();
  for (const row of tx
    .select({ landId: publicLandCounties.publicLandId, name: counties.name })
    .from(publicLandCounties)
    .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
    .all()) {
    const names = countiesOf.get(row.landId);
    if (names) names.push(row.name);
    else countiesOf.set(row.landId, [row.name]);
  }
  const corrected: string[] = [];
  const keptByStaff: string[] = [];
  for (const land of lands) {
    const row = stored.get(areaKey(land.name));
    if (!row) continue;
    const names = [...new Set(land.counties.map((c) => c.trim()))];
    const before = new Set(countiesOf.get(row.id) ?? []);
    if (names.length === before.size && names.every((n) => before.has(n))) continue;
    if (row.version > 1 || row.origin === 'staff') {
      keptByStaff.push(row.name);
      continue;
    }
    writeCountyLinks(tx, row.id, names, lookupIds(tx, counties, names));
    corrected.push(row.name);
  }
  return { corrected, keptByStaff };
}

function toLandOrigin(value: string): LandOrigin {
  return (LAND_ORIGINS as readonly string[]).includes(value) ? (value as LandOrigin) : 'owner';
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

  writeCountyLinks(tx, id, land.counties, countyIds);

  const point: LandGeometry[] = land.position
    ? [{ type: 'Point', coordinates: [land.position.lon, land.position.lat] }]
    : [];
  writeGeometries(tx, id, CSV_SOURCE, point);
}

/** Replaces a land's counties. */
function writeCountyLinks(
  tx: SqliteTx,
  id: number,
  names: readonly string[],
  countyIds: ReadonlyMap<string, number>,
): void {
  tx.delete(publicLandCounties).where(eq(publicLandCounties.publicLandId, id)).run();
  const links = [...new Set(names.map((c) => c.trim()))].flatMap((c) => {
    const countyId = countyIds.get(c);
    return countyId === undefined ? [] : [{ publicLandId: id, countyId }];
  });
  if (links.length > 0) tx.insert(publicLandCounties).values(links).run();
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
  const outlines = landOutlines(db, onlyId === null ? null : [onlyId]);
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
    origin: toLandOrigin(land.origin),
    outline: outlines.get(land.id) ?? null,
  }));
}

export function mustDetail(tx: SqliteTx, id: number): PublicLandDetail {
  const land = landDetails(tx, id)[0];
  if (!land) throw new NotFoundError(`No public land ${String(id)}`);
  return land;
}

/** The land at the version the editor read; NotFoundError or ConflictError otherwise. */
export function currentLand(tx: SqliteTx, id: number, expectedVersion: number): PublicLandDetail {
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

/** Staff and file imports can't write the locations-file point or the published outline. */
function assertStaffSource(source: string): void {
  if (source === CSV_SOURCE) {
    throw new ValidationError(`"${CSV_SOURCE}" is the locations-file point; change the land's position instead`);
  }
  if (source === SEED_GEOMETRY_SOURCE) {
    throw new ValidationError(`"${SEED_GEOMETRY_SOURCE}" is the published outline; upload shapes under another name`);
  }
}

/**
 * Shows or takes away a land's published outline (its `seed` shapes): shown when the land has one,
 * staff haven't hidden it and no staff shape replaces it (staff shape wins).
 */
export function syncSeedTx(tx: SqliteTx, landId: number): void {
  const outline = tx
    .select({ geojson: publicLandOutlines.geojson, hidden: publicLandOutlines.hiddenByStaff })
    .from(publicLandOutlines)
    .where(eq(publicLandOutlines.publicLandId, landId))
    .get();
  const staffShape = tx
    .select({ id: publicLandGeometries.id })
    .from(publicLandGeometries)
    .where(
      and(
        eq(publicLandGeometries.publicLandId, landId),
        notInArray(publicLandGeometries.source, [...RESERVED_GEOMETRY_SOURCES]),
      ),
    )
    .limit(1)
    .get();
  const show = outline && !outline.hidden && !staffShape;
  writeGeometries(tx, landId, SEED_GEOMETRY_SOURCE, show ? [parseGeometry(outline.geojson)] : []);
}

/** Each land's published outline, also when hidden or replaced; every land's when `landIds` is null. */
export function landOutlines(
  db: SqliteDb | SqliteTx,
  landIds: readonly number[] | null,
): Map<number, StoredLandOutline> {
  const parts = landIds === null ? [null] : chunks([...new Set(landIds)], IN_CHUNK);
  const out = new Map<number, StoredLandOutline>();
  for (const part of parts) {
    if (part?.length === 0) continue;
    const rows = db
      .select({
        landId: publicLandOutlines.publicLandId,
        source: publicLandOutlines.source,
        sourceName: publicLandOutlines.sourceName,
        basis: publicLandOutlines.basis,
        parent: publicLandOutlines.parent,
        hiddenByStaff: publicLandOutlines.hiddenByStaff,
        // Spelled out: Drizzle leaves columns unqualified here, which would correlate nothing.
        shown: sql<number>`EXISTS (SELECT 1 FROM public_land_geometries g WHERE g.public_land_id = public_land_outlines.public_land_id AND g.source = ${SEED_GEOMETRY_SOURCE})`,
      })
      .from(publicLandOutlines)
      .where(part === null ? undefined : inArray(publicLandOutlines.publicLandId, part))
      .all();
    for (const r of rows) {
      out.set(r.landId, {
        landId: r.landId,
        source: r.source as OutlineSource,
        sourceName: r.sourceName,
        basis: r.basis as OutlineBasis,
        parent: r.parent,
        hiddenByStaff: r.hiddenByStaff,
        shown: r.shown === 1,
      });
    }
  }
  return out;
}

/** Replaces one land's geometries from one source; the R*Tree follows via triggers. */
export function writeGeometries(
  tx: SqliteTx,
  landId: number,
  source: string,
  geometries: readonly LandGeometry[],
): void {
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
export function parseGeometry(json: string): LandGeometry {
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

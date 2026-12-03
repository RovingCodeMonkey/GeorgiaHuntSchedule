import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { etag } from 'hono/etag';
import { IdParamSchema } from '../../domain/admin.js';
import { NearQuerySchema } from '../../domain/api.js';
import { NotFoundError } from '../../domain/errors.js';
import type { LocationType } from '../../domain/hunt.js';
import type { LandGeometry } from '../../domain/stores.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One public land as the area page shows it. */
export interface PublicLandDto {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType | null;
  readonly counties: readonly string[];
  readonly zones: readonly string[];
  /** The land's map point (its locations-file point, else the centre of its first shape); null without one. */
  readonly point: { readonly lat: number; readonly lon: number } | null;
  /** Boundary shapes, when `import-geometries` loaded any (polygons only; empty otherwise). */
  readonly outline: readonly Extract<LandGeometry, { type: 'Polygon' | 'MultiPolygon' }>[];
}

/**
 * GET /api/public-lands/near?lat=&lon=&radius_miles=&animal=&limit=
 *   Public lands within the radius, closest first (distance to the nearest of each land's shapes).
 * GET /api/public-lands/:id
 *   One land for its area page: name, type, counties, zones, map point and outline. ETag-revalidated:
 *   lands change only with staff edits and imports.
 */
export const publicLandRoutes = new Hono<AppEnv>()
  .get('/near', zValidator('query', NearQuerySchema, rejectInvalid), async (c) => {
    const q = c.req.valid('query');
    const lands = await c.var.deps.stores.publicLands.findNear({
      lat: q.lat,
      lon: q.lon,
      radiusMiles: q.radius_miles,
      animal: q.animal,
      limit: q.limit,
    });
    return c.json({ count: lands.length, lands });
  })
  .get('/:id', etag(), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const store = c.var.deps.stores.publicLands;
    const land = await store.get(id);
    if (!land) throw new NotFoundError(`No public land ${String(id)}`);
    const [points, shapes] = await Promise.all([store.points([id]), store.geometries(id)]);
    const point = points.get(id);
    const body: PublicLandDto = {
      id: land.id,
      name: land.name,
      locationType: land.locationType,
      counties: land.counties,
      zones: land.zones,
      point: point ? { lat: point.lat, lon: point.lon } : null,
      outline: shapes
        .map((s) => s.geometry)
        .filter((g): g is PublicLandDto['outline'][number] => g.type === 'Polygon' || g.type === 'MultiPolygon'),
    };
    c.header('Cache-Control', 'no-cache');
    return c.json(body);
  });

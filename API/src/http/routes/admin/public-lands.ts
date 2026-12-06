import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AmenitiesBodySchema,
  GeometryDeleteQuerySchema,
  GeometryUploadSchema,
  PublicLandCreateSchema,
  PublicLandUpdateSchema,
  toPublicLandInput,
  VersionBodySchema,
  VersionQuerySchema,
} from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import { NotFoundError } from '../../../domain/errors.js';
import { actorOf, allow } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

/**
 * GET    /api/admin/public-lands                  every land with links, shape summary, hunt count
 * GET    /api/admin/public-lands/:id
 * GET    /api/admin/public-lands/:id/geometries   its stored shapes (GeoJSON)
 * POST   /api/admin/public-lands
 * PUT    /api/admin/public-lands/:id              body names the version read
 * DELETE /api/admin/public-lands/:id?version=     its hunts stay, unlinked
 * PUT    /api/admin/public-lands/:id/geometries   { version, source, geojson } replaces that source's shapes
 * DELETE /api/admin/public-lands/:id/geometries?source=&version=
 *        source "seed" hides the published outline (start-up keeps it hidden)
 * POST   /api/admin/public-lands/:id/outline/restore   { version } shows a hidden published outline again
 * GET    /api/admin/public-lands/:id/amenities    DNR's camping, ADA, boat ramp and links, and staff's
 * PUT    /api/admin/public-lands/:id/amenities    { version, camping, ada, boat_ramp, dnr_url, lodging_url }
 *        staff's own values: they replace DNR's for the land, and a re-fetch never changes them
 * DELETE /api/admin/public-lands/:id/amenities?version=   use DNR's values again
 * Lands carry `outline`: their published outline's source, basis and state, or null.
 */
export const adminPublicLandRoutes = new Hono<AppEnv>()
  .get('/', allow({ publicLand: ['read'] }), async (c) =>
    c.json({ lands: await c.var.deps.stores.publicLands.listDetailed() }),
  )
  .get('/:id', allow({ publicLand: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const land = await c.var.deps.stores.publicLands.get(id);
    if (!land) throw new NotFoundError(`No public land ${String(id)}`);
    return c.json(land);
  })
  .get(
    '/:id/geometries',
    allow({ publicLand: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shapes = await c.var.deps.stores.publicLands.geometries(c.req.valid('param').id);
      return c.json({
        type: 'FeatureCollection' as const,
        features: shapes.map((s) => ({
          type: 'Feature' as const,
          id: s.id,
          geometry: s.geometry,
          properties: { source: s.source },
        })),
      });
    },
  )
  .post('/', allow({ publicLand: ['create'] }), zValidator('json', PublicLandCreateSchema, rejectInvalid), async (c) =>
    c.json(await c.var.deps.stores.publicLands.create(toPublicLandInput(c.req.valid('json')), actorOf(c)), 201),
  )
  .put(
    '/:id',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', PublicLandUpdateSchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const land = await c.var.deps.stores.publicLands.update(
        c.req.valid('param').id,
        toPublicLandInput(body),
        body.version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .delete(
    '/:id',
    allow({ publicLand: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await c.var.deps.stores.publicLands.remove(id, c.req.valid('query').version, actorOf(c));
      return c.json({ deleted: id, huntsUnlinked: result.huntsUnlinked });
    },
  )
  .put(
    '/:id/geometries',
    allow({ geometry: ['upload'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', GeometryUploadSchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const land = await c.var.deps.stores.publicLands.setGeometries(
        c.req.valid('param').id,
        body.source,
        body.geojson,
        body.version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .delete(
    '/:id/geometries',
    allow({ geometry: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', GeometryDeleteQuerySchema, rejectInvalid),
    async (c) => {
      const { source, version } = c.req.valid('query');
      const land = await c.var.deps.stores.publicLands.setGeometries(
        c.req.valid('param').id,
        source,
        [],
        version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .post(
    '/:id/outline/restore',
    allow({ geometry: ['upload'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const land = await c.var.deps.stores.outlines.restore(
        c.req.valid('param').id,
        c.req.valid('json').version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .get(
    '/:id/amenities',
    allow({ publicLand: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => c.json(await c.var.deps.stores.dnrInfo.amenities(c.req.valid('param').id)),
  )
  .put(
    '/:id/amenities',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', AmenitiesBodySchema, rejectInvalid),
    async (c) => {
      const { version, ...values } = c.req.valid('json');
      return c.json(
        await c.var.deps.stores.dnrInfo.setStaffAmenities(c.req.valid('param').id, values, version, actorOf(c)),
      );
    },
  )
  .delete(
    '/:id/amenities',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) =>
      c.json(
        await c.var.deps.stores.dnrInfo.setStaffAmenities(
          c.req.valid('param').id,
          null,
          c.req.valid('query').version,
          actorOf(c),
        ),
      ),
  );

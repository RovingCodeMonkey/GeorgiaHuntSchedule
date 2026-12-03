import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { NearQuerySchema } from '../../domain/api.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/**
 * GET /api/public-lands/near?lat=&lon=&radius_miles=&animal=&limit=
 * Public lands within the radius, closest first (distance to the nearest of each land's shapes).
 */
export const publicLandRoutes = new Hono<AppEnv>().get(
  '/near',
  zValidator('query', NearQuerySchema, rejectInvalid),
  async (c) => {
    const q = c.req.valid('query');
    const lands = await c.var.deps.stores.publicLands.findNear({
      lat: q.lat,
      lon: q.lon,
      radiusMiles: q.radius_miles,
      animal: q.animal,
      limit: q.limit,
    });
    return c.json({ count: lands.length, lands });
  },
);

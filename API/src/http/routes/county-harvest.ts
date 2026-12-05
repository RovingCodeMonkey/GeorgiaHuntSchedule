import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { etag } from 'hono/etag';
import { z } from 'zod';
import {
  BEAR_SOURCE_KEY,
  COUNTY_HARVEST_ANIMALS,
  toCountyHarvestResponse,
  TURKEY_SOURCE_KEY,
} from '../../domain/county-harvest.js';
import { rejectInvalid } from '../validation.js';
import type { AppEnv } from '../types.js';

const QuerySchema = z.object({ animal: z.enum(COUNTY_HARVEST_ANIMALS) });

/**
 * GET /api/county-harvest?animal=Bear|Turkey — every county DNR reports for the animal (its
 * five-season average, rate and level), for the Statewide county map's harvest layers. Counted
 * across whole counties, never a chance of success. A few KB; ETag-revalidated (changes on import).
 */
export const countyHarvestRoutes = new Hono<AppEnv>().get(
  '/',
  zValidator('query', QuerySchema, rejectInvalid),
  etag(),
  async (c) => {
    const { animal } = c.req.valid('query');
    const store = c.var.deps.stores.areaHarvest;
    const [figures, source] = await Promise.all([
      store.countyFigures(animal),
      store.source(animal === 'Bear' ? BEAR_SOURCE_KEY : TURKEY_SOURCE_KEY),
    ]);
    c.header('Cache-Control', 'no-cache');
    return c.json(toCountyHarvestResponse(animal, source ? figures : [], source));
  },
);

import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import { z } from 'zod';
import { NotFoundError } from '../../domain/errors.js';
import { readCountyShapes, type CountyShapes } from '../../infra/data/zone-map-files.js';
import { zoneMapKinds, zoneMapResponse } from '../../services/zone-map.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

const ZoneQuerySchema = z.object({ season: z.coerce.number().int().min(1900).max(2200) });

/** County outlines only change with a deploy: read them once per seed folder. */
const outlines = new Map<string, Promise<CountyShapes | null>>();
function countyOutlines(seedDir: string): Promise<CountyShapes | null> {
  let shapes = outlines.get(seedDir);
  if (!shapes) {
    shapes = readCountyShapes(seedDir);
    // A failed read is retried on the next request rather than cached.
    shapes.catch(() => outlines.delete(seedDir));
    outlines.set(seedDir, shapes);
  }
  return shapes;
}

/**
 * GET /api/statewide/zones?season=2026
 * Every county outline (seed file) and that hunt year's map layers from the database: deer and
 * bear zones (`zone_maps`), then the statewide hunt names that list counties (`hunt_counties`).
 * Gzipped (the outlines are ~180 KB) and revalidated by ETag, since imports and staff edits change it.
 */
export const statewideRoutes = new Hono<AppEnv>().get(
  '/zones',
  compress(),
  etag(),
  zValidator('query', ZoneQuerySchema, rejectInvalid),
  async (c) => {
    const { season } = c.req.valid('query');
    const { config, profile, stores } = c.var.deps;
    const counties = await countyOutlines(config.seedDir);
    if (!counties) throw new NotFoundError('No county outlines are installed');
    const [stored, countyLists] = await Promise.all([
      stores.zoneMaps.forSeason(season),
      stores.hunts.countyLists(season),
    ]);
    const byLayer = new Map(stored.map((m) => [m.layer, m.seed]));
    c.header('Cache-Control', 'no-cache');
    return c.json(
      zoneMapResponse(
        season,
        counties,
        zoneMapKinds(profile).map((kind) => ({ kind, seed: byLayer.get(kind.id) })),
        countyLists,
        profile.statewide.countyListColor,
      ),
    );
  },
);

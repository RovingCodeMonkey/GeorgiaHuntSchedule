import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { NotFoundError } from '../../domain/errors.js';
import { cachedCountyShapes } from '../../infra/data/zone-map-files.js';
import type { ZoneMapResponse } from '../../domain/zone-map.js';
import { zoneMapKinds, zoneMapResponse } from '../../services/zone-map.js';
import { cachedJson, type CacheEntry } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

const ZoneQuerySchema = z.object({ season: z.coerce.number().int().min(1900).max(2200) });

const countyOutlines = cachedCountyShapes;

/**
 * GET /api/statewide/zones?season=2026
 * Every county outline (seed file) and that hunt year's map layers from the database: deer and
 * bear zones (`zone_maps`), then the statewide hunt names that list counties (`hunt_counties`).
 * Gzipped (the outlines are ~180 KB) and revalidated by ETag, since imports and staff edits change it.
 */
export const statewideRoutes = new Hono<AppEnv>().get(
  '/zones',
  zValidator('query', ZoneQuerySchema, rejectInvalid),
  async (c) => {
    const { season } = c.req.valid('query');
    const { config, profile, stores } = c.var.deps;
    const entry: CacheEntry = {
      part: 'long',
      key: `zones:${String(season)}`,
      known: async () => (await stores.hunts.seasons()).includes(season),
    };
    const build = async (): Promise<ZoneMapResponse> => {
      const counties = await countyOutlines(config.seedDir);
      if (!counties) throw new NotFoundError('No county outlines are installed');
      const [stored, countyLists] = await Promise.all([
        stores.zoneMaps.forSeason(season),
        stores.hunts.countyLists(season),
      ]);
      const byLayer = new Map(stored.map((m) => [m.layer, m.seed]));
      return zoneMapResponse(
        season,
        counties,
        zoneMapKinds(profile).map((kind) => ({ kind, seed: byLayer.get(kind.id) })),
        countyLists,
        profile.statewide.countyListColor,
      );
    };
    return cachedJson(c, entry, build, { revalidate: true });
  },
);

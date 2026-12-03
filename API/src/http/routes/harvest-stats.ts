import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { HarvestStatsQuerySchema, type HarvestStat } from '../../domain/harvest.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** A harvest statistic as the API returns it (source bookkeeping left out). */
export type HarvestStatDto = Omit<HarvestStat, 'sourceObjectId' | 'sourceWma' | 'fetchedAt'>;

export interface HarvestStatsResponse {
  /** The season shown: the one asked for, else the latest with statistics (null when there are none). */
  readonly season: number | null;
  readonly seasons: readonly number[];
  readonly stats: readonly HarvestStatDto[];
}

/**
 * GET /api/harvest-stats?season=&public_land=&animal=&hunt_id=
 * Check-in results (hunters; bucks, does and total deer, or bears) for one season, with the hunts
 * each describes. Lists use repeated keys.
 */
export const harvestStatRoutes = new Hono<AppEnv>().get(
  '/',
  zValidator('query', HarvestStatsQuerySchema, rejectInvalid),
  async (c) => {
    const q = c.req.valid('query');
    const store = c.var.deps.stores.harvestStats;
    const seasons = await store.seasons();
    const season = q.season ?? seasons.at(-1) ?? null;
    const stats =
      season === null
        ? []
        : await store.list({
            seasonStartYears: [season],
            ...(q.public_land ? { publicLandIds: q.public_land } : {}),
            ...(q.animal ? { animals: q.animal } : {}),
            ...(q.hunt_id ? { huntIds: q.hunt_id } : {}),
          });
    const body: HarvestStatsResponse = {
      season,
      seasons,
      stats: stats.map(({ sourceObjectId: _id, sourceWma: _wma, fetchedAt: _at, ...dto }) => dto),
    };
    return c.json(body);
  },
);

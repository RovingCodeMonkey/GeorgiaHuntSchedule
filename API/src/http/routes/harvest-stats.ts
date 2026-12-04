import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import { HarvestStatsQuerySchema, type HarvestStat } from '../../domain/harvest.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** A harvest statistic as the API returns it (source bookkeeping left out). */
export type HarvestStatDto = Omit<HarvestStat, 'sourceObjectId' | 'sourceWma' | 'fetchedAt'>;

export interface HarvestStatsResponse {
  /**
   * The season shown: the first one asked for, else the latest with statistics (null when there
   * are none).
   */
  readonly season: number | null;
  /** Every season that has statistics, ascending. */
  readonly seasons: readonly number[];
  /** Statistics of every season asked for (or of `season`); each row carries its `seasonStartYear`. */
  readonly stats: readonly HarvestStatDto[];
}

/**
 * GET /api/harvest-stats?season=&public_land=&animal=&hunt_id=
 * Check-in results (hunters; bucks, does and total deer, or bears) with the hunts each describes.
 * Lists use repeated keys; repeat `season` for several seasons at once (a season and the one it
 * is compared with). Revalidated by ETag: statistics change only when a season is imported.
 */
export const harvestStatRoutes = new Hono<AppEnv>().get(
  '/',
  compress(), // a season is several hundred rows; compressed like the zone map
  etag(),
  zValidator('query', HarvestStatsQuerySchema, rejectInvalid),
  async (c) => {
    const q = c.req.valid('query');
    const store = c.var.deps.stores.harvestStats;
    const seasons = await store.seasons();
    const latest = seasons.at(-1);
    const wanted = q.season ?? (latest === undefined ? [] : [latest]);
    const stats =
      wanted.length === 0
        ? []
        : await store.list({
            seasonStartYears: wanted,
            ...(q.public_land ? { publicLandIds: q.public_land } : {}),
            ...(q.animal ? { animals: q.animal } : {}),
            ...(q.hunt_id ? { huntIds: q.hunt_id } : {}),
          });
    const body: HarvestStatsResponse = {
      season: wanted[0] ?? null,
      seasons,
      stats: stats.map(({ sourceObjectId: _id, sourceWma: _wma, fetchedAt: _at, ...dto }) => dto),
    };
    c.header('Cache-Control', 'no-cache');
    return c.json(body);
  },
);

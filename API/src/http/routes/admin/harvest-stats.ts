import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { NotFoundError } from '../../../domain/errors.js';
import { HarvestImportBodySchema, type HarvestImportSummary } from '../../../domain/harvest.js';
import { importHarvestStats } from '../../../services/harvest-stats.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

/** Each import calls the state's service: a few an hour per user, on top of the client's own pacing. */
export const HARVEST_IMPORT_LIMIT = { name: 'harvest-import', max: 10, windowMs: 60 * 60_000 } as const;

/**
 * POST /api/admin/harvest-stats/import   { year }   fetches the season's harvest summaries, stores
 * them (replacing the season's earlier statistics), links them to hunts and returns what matched.
 */
export const adminHarvestStatRoutes = new Hono<AppEnv>().post(
  '/import',
  allow({ harvestStats: ['run'] }), // before the body is parsed
  rateLimit(HARVEST_IMPORT_LIMIT),
  zValidator('json', HarvestImportBodySchema, rejectInvalid),
  async (c) => {
    const { deps, log } = c.var;
    const source = deps.harvestSource ?? null;
    if (!source) throw new NotFoundError('Harvest imports are turned off on this server (HARVEST_STATS_URL=off)');
    const { year } = c.req.valid('json');
    const summary: HarvestImportSummary = await importHarvestStats(
      year,
      { source, stores: deps.stores, profile: deps.profile, logger: log },
      actorOf(c),
    );
    return c.json(summary);
  },
);

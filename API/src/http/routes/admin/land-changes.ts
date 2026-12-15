import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { VersionBodySchema } from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import { LandChangeAddSchema } from '../../../domain/land-changes.js';
import { toAdminLandChangeDto, type AdminLandChangeDto } from '../../../services/land-changes.js';
import { actorOf, allow } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

/**
 * New and expanded land (docs/history/2026-12-new-expanded-areas.md): the flags the import found and
 * the ones staff added. The import's flags are on the public site at once; staff remove the wrong ones
 * and add what the booklet can't show.
 *
 * GET  /api/admin/land-changes                every flag, newest hunt year first, plus the latest hunt
 *      year held and how many of its import flags nobody has looked at
 * POST /api/admin/land-changes                { public_land_id, season, kind, acres_before?, acres_after?,
 *      note?, source_url? } adds a staff flag (409 when the land has that flag for that year)
 * POST /api/admin/land-changes/:id/dismiss    { version } removes a flag (the next import keeps it removed)
 * POST /api/admin/land-changes/:id/restore    { version } shows it again
 * POST /api/admin/land-changes/:id/review     { version } marks an import flag looked at and kept
 * Staff's part reaches `seed/land-changes.json` through `npm run db:seed -- --export`.
 */
export interface AdminLandChangesResponse {
  readonly changes: readonly AdminLandChangeDto[];
  /** The latest hunt year held (null without any): the year whose import flags staff review. */
  readonly latestSeason: number | null;
  /** Import flags of `latestSeason` nobody has kept or removed yet. */
  readonly unreviewed: number;
}

export const adminLandChangeRoutes = new Hono<AppEnv>()
  .get('/', allow({ publicLand: ['read'] }), async (c) => {
    const { stores } = c.var.deps;
    const [changes, options] = await Promise.all([stores.landChanges.list(), stores.hunts.filterOptions()]);
    const latestSeason = options.seasons.length > 0 ? Math.max(...options.seasons) : null;
    const body: AdminLandChangesResponse = {
      changes: changes.map(toAdminLandChangeDto),
      latestSeason,
      unreviewed: latestSeason === null ? 0 : await stores.landChanges.unreviewed(latestSeason),
    };
    return c.json(body);
  })
  .post('/', allow({ publicLand: ['update'] }), zValidator('json', LandChangeAddSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    const change = await c.var.deps.stores.landChanges.add(
      {
        publicLandId: input.public_land_id,
        season: input.season,
        kind: input.kind,
        acresBefore: input.acres_before,
        acresAfter: input.acres_after,
        note: input.note,
        sourceUrl: input.source_url,
      },
      actorOf(c),
    );
    return c.json(toAdminLandChangeDto(change), 201);
  })
  .post(
    '/:id/dismiss',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { stores } = c.var.deps;
      const change = await stores.landChanges.dismiss(c.req.valid('param').id, c.req.valid('json').version, actorOf(c));
      return c.json(toAdminLandChangeDto(change));
    },
  )
  .post(
    '/:id/restore',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { stores } = c.var.deps;
      const change = await stores.landChanges.restore(c.req.valid('param').id, c.req.valid('json').version, actorOf(c));
      return c.json(toAdminLandChangeDto(change));
    },
  )
  .post(
    '/:id/review',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { stores } = c.var.deps;
      const change = await stores.landChanges.review(c.req.valid('param').id, c.req.valid('json').version, actorOf(c));
      return c.json(toAdminLandChangeDto(change));
    },
  );

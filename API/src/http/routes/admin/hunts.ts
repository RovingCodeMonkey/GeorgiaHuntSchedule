import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AdminHuntSearchSchema,
  HuntCreateSchema,
  HuntUpdateSchema,
  toHuntChange,
  VersionBodySchema,
  VersionQuerySchema,
} from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import { NotFoundError } from '../../../domain/errors.js';
import type { HuntOrigin, Stores, StoredHunt } from '../../../domain/stores.js';
import { relinkHarvestStats } from '../../../services/harvest-stats.js';
import { searchHunts } from '../../../services/hunt-search.js';
import { actorOf, allow } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { toDto, type HuntDto } from '../hunts.js';

/** A hunt as staff see it: the public fields plus where it came from and its edit state. */
export interface AdminHuntDto extends HuntDto {
  readonly origin: HuntOrigin;
  readonly version: number;
  readonly edited_at: string | null;
  readonly edited_by: string | null;
  /** The booklet's version is kept, so "revert" is possible. */
  readonly revertible: boolean;
}

export interface AdminHuntSearchResponse {
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly hunts: readonly AdminHuntDto[];
}

export function toAdminDto(h: StoredHunt): AdminHuntDto {
  return {
    ...toDto(h),
    origin: h.origin,
    version: h.version,
    edited_at: h.editedAt,
    edited_by: h.editedBy,
    revertible: h.revertible,
  };
}

/**
 * POST   /api/admin/hunts/search      the public search filters plus origin and text (q)
 * GET    /api/admin/hunts/:id
 * POST   /api/admin/hunts             add a hunt by hand (origin "manual")
 * PUT    /api/admin/hunts/:id         replace its fields (body names the version read)
 * DELETE /api/admin/hunts/:id?version=
 * POST   /api/admin/hunts/:id/revert  back to the booklet's version
 */
export const adminHuntRoutes = new Hono<AppEnv>()
  .post('/search', allow({ hunt: ['read'] }), zValidator('json', AdminHuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    const result = await searchHunts(c.var.deps.stores, input);
    const body: AdminHuntSearchResponse = {
      total: result.total,
      limit: input.limit,
      offset: input.offset,
      hunts: result.hunts.map(toAdminDto),
    };
    return c.json(body);
  })
  .get('/:id', allow({ hunt: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const hunt = await c.var.deps.stores.hunts.getHunt(id);
    if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
    return c.json(toAdminDto(hunt));
  })
  .post('/', allow({ hunt: ['create'] }), zValidator('json', HuntCreateSchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const { stores } = c.var.deps;
    const hunt = await stores.hunts.createHunt(body.season_start_year, toHuntChange(body), actorOf(c));
    return c.json(toAdminDto(await afterHuntWrite(stores, hunt)), 201);
  })
  .put(
    '/:id',
    allow({ hunt: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', HuntUpdateSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const body = c.req.valid('json');
      const { stores } = c.var.deps;
      const hunt = await stores.hunts.updateHunt(id, toHuntChange(body), body.version, actorOf(c));
      return c.json(toAdminDto(await afterHuntWrite(stores, hunt)));
    },
  )
  .delete(
    '/:id',
    allow({ hunt: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      await c.var.deps.stores.hunts.deleteHunt(id, c.req.valid('query').version, actorOf(c));
      return c.json({ deleted: id });
    },
  )
  .post(
    '/:id/revert',
    allow({ hunt: ['revert'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores } = c.var.deps;
      const hunt = await stores.hunts.revertHunt(id, c.req.valid('json').version, actorOf(c));
      return c.json(toAdminDto(await afterHuntWrite(stores, hunt)));
    },
  );

/**
 * A written hunt's place, weapon or dates may have changed: link its season's statistics again and
 * recompute history, then read it back with the new figures. (A deleted hunt's rows cascade.)
 */
async function afterHuntWrite(stores: Stores, hunt: StoredHunt): Promise<StoredHunt> {
  await relinkHarvestStats(stores, hunt.seasonStartYear);
  return (await stores.hunts.getHunt(hunt.id)) ?? hunt;
}

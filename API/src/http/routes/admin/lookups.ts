import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  LookupEntryParamSchema,
  LookupKindParamSchema,
  LookupMergeSchema,
  LookupNameSchema,
} from '../../../domain/admin.js';
import { actorOf, allow } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

/**
 * Lookup lists: kind = animal | weapon | county | zone.
 *
 * GET    /api/admin/lookups/:kind              entries with how many hunts and lands use each
 * POST   /api/admin/lookups/:kind              { name }
 * PUT    /api/admin/lookups/:kind/:id          { name }  rename everywhere it is used
 * POST   /api/admin/lookups/:kind/:id/merge    { into }  move every use onto another entry, then delete
 * DELETE /api/admin/lookups/:kind/:id          only while unused
 */
export const adminLookupRoutes = new Hono<AppEnv>()
  .get('/:kind', allow({ lookup: ['read'] }), zValidator('param', LookupKindParamSchema, rejectInvalid), async (c) => {
    const { kind } = c.req.valid('param');
    return c.json({ kind, entries: await c.var.deps.stores.lookups.list(kind) });
  })
  .post(
    '/:kind',
    allow({ lookup: ['create'] }),
    zValidator('param', LookupKindParamSchema, rejectInvalid),
    zValidator('json', LookupNameSchema, rejectInvalid),
    async (c) => {
      const { kind } = c.req.valid('param');
      return c.json(await c.var.deps.stores.lookups.create(kind, c.req.valid('json').name, actorOf(c)), 201);
    },
  )
  .put(
    '/:kind/:id',
    allow({ lookup: ['update'] }),
    zValidator('param', LookupEntryParamSchema, rejectInvalid),
    zValidator('json', LookupNameSchema, rejectInvalid),
    async (c) => {
      const { kind, id } = c.req.valid('param');
      return c.json(await c.var.deps.stores.lookups.rename(kind, id, c.req.valid('json').name, actorOf(c)));
    },
  )
  .post(
    '/:kind/:id/merge',
    allow({ lookup: ['merge'] }),
    zValidator('param', LookupEntryParamSchema, rejectInvalid),
    zValidator('json', LookupMergeSchema, rejectInvalid),
    async (c) => {
      const { kind, id } = c.req.valid('param');
      const { stores } = c.var.deps;
      // A merge rewrites every hunt and land using the entry and can't be undone from the UI.
      await stores.backup(`before-merge-${kind}`);
      return c.json(await stores.lookups.merge(kind, id, c.req.valid('json').into, actorOf(c)));
    },
  )
  .delete(
    '/:kind/:id',
    allow({ lookup: ['delete'] }),
    zValidator('param', LookupEntryParamSchema, rejectInvalid),
    async (c) => {
      const { kind, id } = c.req.valid('param');
      await c.var.deps.stores.lookups.remove(kind, id, actorOf(c));
      return c.json({ deleted: id });
    },
  );

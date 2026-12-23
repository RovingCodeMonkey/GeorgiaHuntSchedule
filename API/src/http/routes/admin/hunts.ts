import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import {
  AdminHuntSearchSchema,
  HuntCreateSchema,
  HuntUpdateSchema,
  toHuntChange,
  VersionBodySchema,
  VersionQuerySchema,
} from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import type { HuntBookletDto } from '../../../domain/booklet.js';
import { BOOKLET_PAGE_SCALE, type BookletPagesDto } from '../../../domain/booklet-pages.js';
import { NotFoundError } from '../../../domain/errors.js';
import type { HuntChange, HuntOrigin, PendingImport, Stores, StoredHunt } from '../../../domain/stores.js';
import { huntBooklet } from '../../../services/booklet.js';
import { excerptPages } from '../../../services/booklet-pages.js';
import { rebuildCorpsHunts } from '../../../services/corps.js';
import { rebuildHogHunts } from '../../../services/feral-hogs.js';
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
  /** A later import's version of this staff row waits for staff to use it or keep their values. */
  readonly has_pending_import: boolean;
}

/** The hunt fields as staff write them (the create and update body's fields). */
export interface HuntValuesDto {
  readonly location_type: HuntChange['location_type'];
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  /** Every specification, canonical tags and derived details ("Quota: 30"). */
  readonly specifications: readonly string[];
  readonly bag_limit_notes: string;
  readonly source_page: number;
  readonly source_text: string;
  readonly public_land_id: number | null;
}

export interface PendingImportDto {
  readonly import_id: number;
  readonly imported_at: string;
  readonly source_file: string;
  readonly values: HuntValuesDto;
}

/** One hunt for its edit page: the list fields plus the booklet version waiting on it. */
export interface AdminHuntDetailDto extends AdminHuntDto {
  readonly pending_import: PendingImportDto | null;
  /** The booklet's own listing or table for this hunt (what a staff row was edited from); null without one. */
  readonly booklet: HuntBookletDto | null;
  /** The printed pages of that excerpt stored as pictures; null when the hunt year has none on this server. */
  readonly booklet_pages: BookletPagesDto | null;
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
    has_pending_import: h.hasPendingImport,
  };
}

function toValuesDto(v: HuntChange): HuntValuesDto {
  return {
    location_type: v.location_type,
    location_name: v.location_name,
    counties: v.counties,
    animal: v.animal,
    weapon_type: v.weapon_type,
    start_date: v.start_date,
    end_date: v.end_date,
    specifications: v.specifications,
    bag_limit_notes: v.bag_limit_notes,
    source_page: v.source_page,
    source_text: v.source_text,
    public_land_id: v.publicLandId,
  };
}

function toPendingDto(p: PendingImport): PendingImportDto {
  return { import_id: p.importId, imported_at: p.importedAt, source_file: p.sourceFile, values: toValuesDto(p.values) };
}

/** The hunt with the booklet version waiting on it, for its edit page. */
async function toDetailDto(stores: Stores, h: StoredHunt): Promise<AdminHuntDetailDto> {
  const [pending, booklet] = await Promise.all([
    h.hasPendingImport ? stores.hunts.pendingImport(h.id) : null,
    huntBooklet(stores, h.id),
  ]);
  return {
    ...toAdminDto(h),
    pending_import: pending === null ? null : toPendingDto(pending),
    booklet,
    booklet_pages: await excerptPages(stores, h.seasonStartYear, booklet?.excerpt.body ?? null, BOOKLET_PAGE_SCALE),
  };
}

/**
 * POST   /api/admin/hunts/search      the public search filters plus origin and text (q)
 * GET    /api/admin/hunts/:id
 * POST   /api/admin/hunts             add a hunt by hand (origin "manual")
 * PUT    /api/admin/hunts/:id         replace its fields (body names the version read)
 * DELETE /api/admin/hunts/:id?version=
 * POST   /api/admin/hunts/:id/revert  back to the booklet's version
 * POST   /api/admin/hunts/:id/pending/accept   use the newer booklet data waiting on a staff row
 * POST   /api/admin/hunts/:id/pending/dismiss  keep the staff values (that version isn't offered again)
 * Single-hunt responses are AdminHuntDetailDto (with `pending_import`).
 */
export const adminHuntRoutes = new Hono<AppEnv>()
  .post('/search', allow({ hunt: ['read'] }), zValidator('json', AdminHuntSearchSchema, rejectInvalid), async (c) => {
    const input = c.req.valid('json');
    const { stores, profile } = c.var.deps;
    const result = await searchHunts(stores, input, input, null, profile.trophy);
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
    const { stores } = c.var.deps;
    const hunt = await stores.hunts.getHunt(id);
    if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
    return c.json(await toDetailDto(stores, hunt));
  })
  .post('/', allow({ hunt: ['create'] }), zValidator('json', HuntCreateSchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const { stores } = c.var.deps;
    const hunt = await stores.hunts.createHunt(body.season_start_year, toHuntChange(body), actorOf(c));
    return c.json(await toDetailDto(stores, await afterHuntWrite(c, hunt)), 201);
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
      const before = await stores.hunts.getHunt(id);
      const hunt = await stores.hunts.updateHunt(id, toHuntChange(body), body.version, actorOf(c));
      return c.json(await toDetailDto(stores, await afterHuntWrite(c, hunt, before)));
    },
  )
  .delete(
    '/:id',
    allow({ hunt: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores, profile } = c.var.deps;
      const before = await stores.hunts.getHunt(id);
      await stores.hunts.deleteHunt(id, c.req.valid('query').version, actorOf(c));
      if (before?.publicLandId != null) {
        await rebuildHogHunts(stores, profile.feralHogs, before.seasonStartYear, [before.publicLandId]);
      }
      if (before) await rebuildCorpsHunts(stores, profile.corps, before.seasonStartYear);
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
      const before = await stores.hunts.getHunt(id);
      const hunt = await stores.hunts.revertHunt(id, c.req.valid('json').version, actorOf(c));
      return c.json(await toDetailDto(stores, await afterHuntWrite(c, hunt, before)));
    },
  )
  .post(
    '/:id/pending/accept',
    allow({ hunt: ['revert'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores } = c.var.deps;
      const before = await stores.hunts.getHunt(id);
      const hunt = await stores.hunts.acceptPendingImport(id, c.req.valid('json').version, actorOf(c));
      return c.json(await toDetailDto(stores, await afterHuntWrite(c, hunt, before)));
    },
  )
  .post(
    '/:id/pending/dismiss',
    allow({ hunt: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores } = c.var.deps;
      // The row's values don't change, so its harvest links stay as they are.
      const hunt = await stores.hunts.dismissPendingImport(id, c.req.valid('json').version, actorOf(c));
      return c.json(await toDetailDto(stores, hunt));
    },
  );

/**
 * A written hunt's place, weapon or dates may have changed: link its season's statistics again and
 * recompute history, rebuild the feral hog rows at its land (and the land it had before) and the
 * season's Corps rows, then read
 * it back with the new figures. (A deleted hunt's rows cascade.)
 */
async function afterHuntWrite(
  c: Context<AppEnv>,
  hunt: StoredHunt,
  before: StoredHunt | null = null,
): Promise<StoredHunt> {
  const { stores, profile } = c.var.deps;
  await relinkHarvestStats(stores, hunt.seasonStartYear);
  const lands = [...new Set([hunt.publicLandId, before?.publicLandId ?? null])].filter(
    (id): id is number => id !== null,
  );
  if (lands.length > 0) await rebuildHogHunts(stores, profile.feralHogs, hunt.seasonStartYear, lands);
  // Corps hunts follow the statewide seasons and step aside for the booklet's own listings.
  await rebuildCorpsHunts(stores, profile.corps, hunt.seasonStartYear);
  return (await stores.hunts.getHunt(hunt.id)) ?? hunt;
}

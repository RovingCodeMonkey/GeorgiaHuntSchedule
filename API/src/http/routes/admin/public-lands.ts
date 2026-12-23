import type { LandAntlerDetail, LandAntlers } from '../../../domain/antlers.js';
import { landAntlerScores, refreshAntlerEstimates, scoreOf } from '../../../services/antlers.js';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AmenitiesBodySchema,
  AntlersBodySchema,
  FeralHogsBodySchema,
  GeometryDeleteQuerySchema,
  GeometryUploadSchema,
  PublicLandCreateSchema,
  PublicLandUpdateSchema,
  toPublicLandInput,
  VersionBodySchema,
  VersionQuerySchema,
} from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import { NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { HogMarkStatus, HogStatusSource } from '../../../domain/feral-hogs.js';
import {
  landHogDetail,
  landHogStatuses,
  rebuildAllHogHunts,
  type LandHogDetail,
} from '../../../services/feral-hogs.js';
import { afterCorpsLandChange, rebuildAllCorpsHunts } from '../../../services/corps.js';
import { actorOf, allow } from '../../middleware/auth.js';
import type { AppDeps, AppEnv } from '../../types.js';
import { refreshStagedClashes } from '../../../services/data-sources/loads.js';
import { rejectInvalid } from '../../validation.js';
import { sourceDeps } from './source-deps.js';

/**
 * GET    /api/admin/public-lands                  every land with links, shape summary, hunt count
 * GET    /api/admin/public-lands/:id
 * GET    /api/admin/public-lands/:id/geometries   its stored shapes (GeoJSON)
 * POST   /api/admin/public-lands
 * PUT    /api/admin/public-lands/:id              body names the version read
 * DELETE /api/admin/public-lands/:id?version=     its hunts stay, unlinked
 * PUT    /api/admin/public-lands/:id/geometries   { version, source, geojson } replaces that source's shapes
 * DELETE /api/admin/public-lands/:id/geometries?source=&version=
 *        source "seed" hides the published outline (start-up keeps it hidden)
 * POST   /api/admin/public-lands/:id/outline/restore   { version } shows a hidden published outline again
 * GET    /api/admin/public-lands/:id/amenities    DNR's camping, ADA, boat ramp and links, and staff's
 * PUT    /api/admin/public-lands/:id/amenities    { version, camping, ada, boat_ramp, dnr_url, lodging_url }
 *        staff's own values: they replace DNR's for the land, and a re-fetch never changes them
 * DELETE /api/admin/public-lands/:id/amenities?version=   use DNR's values again
 * GET    /api/admin/public-lands/:id/antlers      its trophy antler rows (list, calculated, staff's), the
 *        score in effect and the other lands' scores
 * PUT    /api/admin/public-lands/:id/antlers      { version, kind, score_eighths, non_typical, method, reason }
 * DELETE /api/admin/public-lands/:id/antlers?version=   use the list's score again
 * GET    /api/admin/public-lands/:id/feral-hogs   its sections with staff's hog marks, the status each
 *        resolves to, the hog rows there and the booklet's evidence
 * PUT    /api/admin/public-lands/:id/feral-hogs   { version, marks: [{ location_name, status, note }] }
 *        ('' = the whole land; status null clears a mark); rebuilds the land's hog rows, every season
 * The list carries `hogs`: staff's whole-land mark (`yes` | `no`), else `evidence`, else `unknown`.
 * Lands carry `outline`: their published outline's source, basis and state, or null.
 */
export const adminPublicLandRoutes = new Hono<AppEnv>()
  .get('/', allow({ publicLand: ['read'] }), async (c) => {
    const { stores, profile } = c.var.deps;
    const [lands, hogs] = await Promise.all([
      stores.publicLands.listDetailed(),
      landHogStatuses(stores, profile.feralHogs),
    ]);
    return c.json({ lands: lands.map((l) => ({ ...l, hogs: hogs.get(l.id) ?? ('unknown' as const) })) });
  })
  .get('/:id', allow({ publicLand: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const land = await c.var.deps.stores.publicLands.get(id);
    if (!land) throw new NotFoundError(`No public land ${String(id)}`);
    return c.json(land);
  })
  .get(
    '/:id/geometries',
    allow({ publicLand: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shapes = await c.var.deps.stores.publicLands.geometries(c.req.valid('param').id);
      return c.json({
        type: 'FeatureCollection' as const,
        features: shapes.map((s) => ({
          type: 'Feature' as const,
          id: s.id,
          geometry: s.geometry,
          properties: { source: s.source },
        })),
      });
    },
  )
  .post('/', allow({ publicLand: ['create'] }), zValidator('json', PublicLandCreateSchema, rejectInvalid), async (c) =>
    c.json(await c.var.deps.stores.publicLands.create(toPublicLandInput(c.req.valid('json')), actorOf(c)), 201),
  )
  .put(
    '/:id',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', PublicLandUpdateSchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const { stores, profile } = c.var.deps;
      const land = await stores.publicLands.update(
        c.req.valid('param').id,
        toPublicLandInput(body),
        body.version,
        actorOf(c),
      );
      // A Corps project's hunts carry the land's name and follow its counties' seasons.
      await afterCorpsLandChange(stores, profile.corps, land.id);
      return c.json(land);
    },
  )
  .delete(
    '/:id',
    allow({ publicLand: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores, profile } = c.var.deps;
      const result = await stores.publicLands.remove(id, c.req.valid('query').version, actorOf(c));
      // Its hog rows lost their land: the rebuild drops them.
      await rebuildAllHogHunts(stores, profile.feralHogs);
      await rebuildAllCorpsHunts(stores, profile.corps);
      return c.json({ deleted: id, huntsUnlinked: result.huntsUnlinked });
    },
  )
  .put(
    '/:id/geometries',
    allow({ geometry: ['upload'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', GeometryUploadSchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const land = await c.var.deps.stores.publicLands.setGeometries(
        c.req.valid('param').id,
        body.source,
        body.geojson,
        body.version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .delete(
    '/:id/geometries',
    allow({ geometry: ['delete'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', GeometryDeleteQuerySchema, rejectInvalid),
    async (c) => {
      const { source, version } = c.req.valid('query');
      const land = await c.var.deps.stores.publicLands.setGeometries(
        c.req.valid('param').id,
        source,
        [],
        version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .post(
    '/:id/outline/restore',
    allow({ geometry: ['upload'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', VersionBodySchema, rejectInvalid),
    async (c) => {
      const land = await c.var.deps.stores.outlines.restore(
        c.req.valid('param').id,
        c.req.valid('json').version,
        actorOf(c),
      );
      return c.json(land);
    },
  )
  .get(
    '/:id/amenities',
    allow({ publicLand: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => c.json(await c.var.deps.stores.dnrInfo.amenities(c.req.valid('param').id)),
  )
  .put(
    '/:id/amenities',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', AmenitiesBodySchema, rejectInvalid),
    async (c) => {
      const { version, ...values } = c.req.valid('json');
      return c.json(
        await c.var.deps.stores.dnrInfo.setStaffAmenities(c.req.valid('param').id, values, version, actorOf(c)),
      );
    },
  )
  .get(
    '/:id/feral-hogs',
    allow({ publicLand: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { stores, profile } = c.var.deps;
      const land = await stores.publicLands.get(id);
      if (!land) throw new NotFoundError(`No public land ${String(id)}`);
      return c.json(toFeralHogsDto(land.version, await landHogDetail(stores, profile.feralHogs, id)));
    },
  )
  .put(
    '/:id/feral-hogs',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', FeralHogsBodySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { version, marks } = c.req.valid('json');
      const { stores, profile } = c.var.deps;
      await stores.feralHogs.setMarks(
        id,
        marks.map((m) => ({ locationName: m.location_name, status: m.status, note: m.note ?? null })),
        version,
        actorOf(c),
      );
      await rebuildAllHogHunts(stores, profile.feralHogs, [id]);
      const land = await stores.publicLands.get(id);
      if (!land) throw new NotFoundError(`No public land ${String(id)}`);
      return c.json(toFeralHogsDto(land.version, await landHogDetail(stores, profile.feralHogs, id)));
    },
  )
  .get('/:id/antlers', allow({ publicLand: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) =>
    c.json(await landAntlersDto(c.var.deps, c.req.valid('param').id)),
  )
  .put(
    '/:id/antlers',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', AntlersBodySchema, rejectInvalid),
    async (c) => {
      const { version, ...values } = c.req.valid('json');
      const { stores, profile } = c.var.deps;
      const id = c.req.valid('param').id;
      const { validMin, validMax } = profile.trophy;
      if (values.score_eighths < validMin || values.score_eighths > validMax) {
        throw new ValidationError(`A score must be between ${String(validMin / 8)}″ and ${String(validMax / 8)}″`);
      }
      await stores.antlers.setStaff(id, values, version, actorOf(c));
      // A tract takes its parent's score, so others may move too.
      await refreshAntlerEstimates(stores, profile);
      await refreshStagedClashes('antlers', sourceDeps(c));
      return c.json(await landAntlersDto(c.var.deps, id));
    },
  )
  .delete(
    '/:id/antlers',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { stores, profile } = c.var.deps;
      const id = c.req.valid('param').id;
      await stores.antlers.setStaff(id, null, c.req.valid('query').version, actorOf(c));
      await refreshAntlerEstimates(stores, profile);
      await refreshStagedClashes('antlers', sourceDeps(c));
      return c.json(await landAntlersDto(c.var.deps, id));
    },
  )
  .delete(
    '/:id/amenities',
    allow({ publicLand: ['update'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) =>
      c.json(
        await c.var.deps.stores.dnrInfo.setStaffAmenities(
          c.req.valid('param').id,
          null,
          c.req.valid('query').version,
          actorOf(c),
        ),
      ),
  );

/** One section of a land on the staff hog page ('' = the whole land). */
export interface FeralHogSectionDto {
  readonly location_name: string;
  /** Staff's mark, or null (the evidence decides). */
  readonly mark: {
    readonly status: HogMarkStatus;
    readonly note: string | null;
    readonly updated_at: string;
    readonly updated_by: string | null;
  } | null;
  /** What it resolves to, and from where. */
  readonly status: HogMarkStatus | 'unknown';
  readonly source: HogStatusSource;
  /** Hog rows there now (every season), user marks on them, and the rows it would have with hogs (latest season). */
  readonly hog_hunts: number;
  readonly user_marks: number;
  readonly hog_hunts_if_yes: number;
}

export interface FeralHogsDto {
  /** The land's version: a PUT names it. */
  readonly version: number;
  readonly sections: readonly FeralHogSectionDto[];
  /** The booklet's lines saying the land has hogs, newest first. */
  readonly evidence: readonly {
    readonly season_start_year: number;
    readonly location_name: string;
    readonly kind: 'hunt' | 'text';
    readonly text: string;
    readonly page: number;
  }[];
}

function toFeralHogsDto(version: number, detail: LandHogDetail): FeralHogsDto {
  return {
    version,
    sections: detail.sections.map((s) => ({
      location_name: s.locationName,
      mark: s.mark && {
        status: s.mark.status,
        note: s.mark.note,
        updated_at: s.mark.updatedAt,
        updated_by: s.mark.updatedBy,
      },
      status: s.status,
      source: s.source,
      hog_hunts: s.hogHunts,
      user_marks: s.userMarks,
      hog_hunts_if_yes: s.hogHuntsIfYes,
    })),
    evidence: detail.evidence.map((e) => ({
      season_start_year: e.seasonStartYear,
      location_name: e.locationName,
      kind: e.kind,
      text: e.text,
      page: e.page,
    })),
  };
}

/** A land's trophy antler rows on the admin land page, with the score it shows and ranks by. */
export interface LandAntlersDto extends LandAntlerDetail {
  readonly effective: LandAntlers | null;
  /** When the list in use was applied (ISO), or null before the first. */
  readonly listedAt: string | null;
  /** Every other land's score in eighths, highest first: where a new score would rank. */
  readonly otherScores: readonly number[];
  /** Scores outside these (eighths) are refused as typos. */
  readonly limits: { readonly min: number; readonly max: number };
}

async function landAntlersDto({ stores, profile }: AppDeps, landId: number): Promise<LandAntlersDto> {
  const detail = await stores.antlers.detail(landId);
  const [scores, list] = await Promise.all([landAntlerScores(stores), stores.dataLoads.current('antlers', null)]);
  return {
    ...detail,
    effective: scoreOf(detail),
    listedAt: list?.appliedAt ?? null,
    otherScores: [...scores]
      .filter(([id]) => id !== landId)
      .map(([, score]) => score.score_eighths)
      .sort((a, b) => b - a),
    limits: { min: profile.trophy.validMin, max: profile.trophy.validMax },
  };
}

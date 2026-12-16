import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { VersionQuerySchema } from '../../../domain/admin.js';
import { IdParamSchema } from '../../../domain/api.js';
import {
  CurrentQuerySchema,
  FetchLoadBodySchema,
  FormLoadBodySchema,
  UploadLoadFormSchema,
  LoadListQuerySchema,
  PlaceAliasInputSchema,
  PlaceAliasUpdateSchema,
  SourceKeyParamSchema,
  type DataLoad,
  type DataLoadSummary,
  type DataSourceSummary,
  type PlaceAlias,
  type SourceCurrent,
  type SourceFormInput,
} from '../../../domain/data-sources.js';
import type { CheckReport } from '../../../domain/data-checks.js';
import { NotFoundError } from '../../../domain/errors.js';
import { harvestSeedFiles } from '../../../infra/data/harvest-seed-files.js';
import { corpsAreasSeedFiles } from '../../../infra/data/corps-area-files.js';
import { corpsLandsSeedFiles } from '../../../infra/data/corps-files.js';
import { countyNoticeSeedFiles } from '../../../infra/data/notice-files.js';
import { turkeySeedFiles } from '../../../infra/data/turkey-files.js';
import { bearHarvestSeedFiles } from '../../../infra/data/bear-harvest-files.js';
import { mastSeedFiles } from '../../../infra/data/mast-files.js';
import { rutSeedFiles } from '../../../infra/data/rut-files.js';
import { landAreasSeedFiles } from '../../../infra/data/land-area-files.js';
import { landShapesSeedFiles } from '../../../infra/data/land-shape-files.js';
import { wmaInfoSeedFiles } from '../../../infra/data/wma-info-files.js';
import { readCountyNames, readCountyShapes } from '../../../infra/data/zone-map-files.js';
import {
  applyLoad,
  checksSource,
  currentInput,
  discardLoad,
  listSources,
  refreshPreview,
  restoreLoad,
  seedFileOf,
  stageFetch,
  stageForm,
  stageUpload,
  toDataLoad,
} from '../../../services/data-sources/loads.js';
import { runChecks } from '../../../services/data-sources/check.js';
import { adapterOf } from '../../../services/data-sources/registry.js';
import type { DataSourceDeps } from '../../../services/data-sources/types.js';
import { toAliasWrite } from '../../../services/place-aliases.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

/** Each fetch calls the state's servers: a few an hour per user, on top of the client's own pacing. */
export const DATA_FETCH_LIMIT = { name: 'data-fetch', max: 10, windowMs: 60 * 60_000 } as const;

/** Uploads are files staff chose: a few an hour per user is plenty. */
export const DATA_UPLOAD_LIMIT = { name: 'data-upload', max: 20, windowMs: 60 * 60_000 } as const;

/** "Check now" asks the source too: metered like the daily run, and a few an hour per user. */
export const DATA_CHECK_LIMIT = { name: 'data-check', max: 10, windowMs: 60 * 60_000 } as const;

/** Which of a load's seed files, for a source with several (`DataSourceSummary.seedFiles`). */
const SeedPartQuerySchema = z.object({ part: z.coerce.number().int().min(0).max(10).default(0) });

/** A load's raw file, by its position in the load's archive keys. */
const FileParamSchema = IdParamSchema.extend({ n: IdParamSchema.shape.id.max(100) });

function sourceDeps(c: Context<AppEnv>): DataSourceDeps {
  const { deps, log } = c.var;
  return {
    stores: deps.stores,
    profile: deps.profile,
    logger: log,
    harvestSource: deps.harvestSource ?? null,
    harvestSourceUrl: deps.config.harvestStats?.url ?? null,
    harvestSeeds: harvestSeedFiles(deps.config.seedDir),
    turkeySource: deps.turkeySource ?? null,
    turkeySeeds: turkeySeedFiles(deps.config.seedDir),
    wmaInfoSource: deps.wmaInfoSource ?? null,
    wmaInfoSeeds: wmaInfoSeedFiles(deps.config.seedDir),
    landOutlineSource: deps.landOutlineSource ?? null,
    landShapeSeeds: landShapesSeedFiles(deps.config.seedDir),
    landAreaSeeds: landAreasSeedFiles(deps.config.seedDir),
    rutSeeds: rutSeedFiles(deps.config.seedDir),
    mastSeeds: mastSeedFiles(deps.config.seedDir),
    bearSeeds: bearHarvestSeedFiles(deps.config.seedDir),
    noticeSeeds: countyNoticeSeedFiles(deps.config.seedDir),
    corpsSeeds: corpsLandsSeedFiles(deps.config.seedDir),
    corpsAreaSeeds: corpsAreasSeedFiles(deps.config.seedDir),
    countyNames: () => readCountyNames(deps.config.seedDir),
    countyOutlines: () => readCountyShapes(deps.config.seedDir),
    archive: deps.sourceArchive ?? null,
    probes: deps.sourceProbes ?? null,
  };
}

/**
 * /api/admin/data: data sources (domain/data-sources.ts). Loads are staged, previewed, then applied
 * or discarded; an applied load can be restored. "Check now" runs a source's daily check
 * (domain/data-checks.ts). Place aliases are staff-kept spellings.
 */
export const adminDataRoutes = new Hono<AppEnv>()
  .get('/sources', allow({ data: ['read'] }), async (c) => {
    const sources: DataSourceSummary[] = await listSources(sourceDeps(c));
    return c.json(sources);
  })
  .get(
    '/sources/:key/loads',
    allow({ data: ['read'] }),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    zValidator('query', LoadListQuerySchema, rejectInvalid),
    async (c) => {
      const q = c.req.valid('query');
      const loads: DataLoadSummary[] = await c.var.deps.stores.dataLoads.list(c.req.valid('param').key, {
        ...(q.season === undefined ? {} : { season: q.season }),
        limit: q.limit,
      });
      return c.json(loads);
    },
  )
  .post(
    '/sources/:key/fetch',
    allow({ data: ['stage'] }),
    rateLimit(DATA_FETCH_LIMIT),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    zValidator('json', FetchLoadBodySchema, rejectInvalid),
    async (c) => {
      const load = await stageFetch(c.req.valid('param').key, c.req.valid('json').season, sourceDeps(c), actorOf(c));
      const shown: DataLoad = toDataLoad(load);
      return c.json(shown, 201);
    },
  )
  .post(
    '/sources/:key/check',
    allow({ data: ['stage'] }),
    rateLimit(DATA_CHECK_LIMIT),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    async (c) => {
      const { key } = c.req.valid('param');
      const deps = sourceDeps(c);
      if (!checksSource(adapterOf(key), deps)) throw new NotFoundError('This server doesn’t check this source');
      const [result] = await runChecks(deps, {
        keys: [key],
        force: true,
        maxRequests: c.var.deps.config.dataChecks.maxRequests,
        actor: actorOf(c),
      });
      if (!result) throw new NotFoundError('This server doesn’t check this source');
      const shown: CheckReport = result;
      return c.json(shown);
    },
  )
  .post(
    '/sources/:key/form',
    allow({ data: ['stage'] }),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    zValidator('json', FormLoadBodySchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const load = await stageForm(c.req.valid('param').key, body.season, body.input, sourceDeps(c), actorOf(c));
      const shown: DataLoad = toDataLoad(load);
      return c.json(shown, 201);
    },
  )
  .post(
    '/sources/:key/upload',
    allow({ data: ['stage'] }), // before the body is parsed
    rateLimit(DATA_UPLOAD_LIMIT),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    zValidator('form', UploadLoadFormSchema, rejectInvalid),
    async (c) => {
      const form = c.req.valid('form');
      const load = await stageUpload(
        c.req.valid('param').key,
        form.season ?? null,
        {
          name: form.file.name,
          bytes: new Uint8Array(await form.file.arrayBuffer()),
          fields: { sourceKey: form.source_key, sourceName: form.source_name, sourceUrl: form.source_url },
        },
        sourceDeps(c),
        actorOf(c),
      );
      const shown: DataLoad = toDataLoad(load);
      return c.json(shown, 201);
    },
  )
  .get(
    '/sources/:key/current',
    allow({ data: ['read'] }),
    zValidator('param', SourceKeyParamSchema, rejectInvalid),
    zValidator('query', CurrentQuerySchema, rejectInvalid),
    async (c) => {
      const { season, load } = c.req.valid('query');
      const input = await currentInput(c.req.valid('param').key, season ?? null, sourceDeps(c), load ?? null);
      // Only sources with a form answer here, and their inputs are the form inputs.
      const current: SourceCurrent = { input: input as SourceFormInput | null };
      return c.json(current);
    },
  )
  .get('/loads/:id', allow({ data: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const load = await c.var.deps.stores.dataLoads.get(c.req.valid('param').id);
    if (!load) throw new NotFoundError('No such load');
    const shown: DataLoad = toDataLoad(load);
    return c.json(shown);
  })
  .post(
    '/loads/:id/apply',
    allow({ data: ['apply'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shown: DataLoad = toDataLoad(await applyLoad(c.req.valid('param').id, sourceDeps(c), actorOf(c)));
      return c.json(shown);
    },
  )
  .post(
    '/loads/:id/discard',
    allow({ data: ['stage'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shown: DataLoad = toDataLoad(await discardLoad(c.req.valid('param').id, sourceDeps(c), actorOf(c)));
      return c.json(shown);
    },
  )
  .post(
    '/loads/:id/preview',
    allow({ data: ['stage'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shown: DataLoad = toDataLoad(await refreshPreview(c.req.valid('param').id, sourceDeps(c)));
      return c.json(shown);
    },
  )
  .post(
    '/loads/:id/restore',
    allow({ data: ['apply'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    async (c) => {
      const shown: DataLoad = toDataLoad(await restoreLoad(c.req.valid('param').id, sourceDeps(c), actorOf(c)));
      return c.json(shown, 201);
    },
  )
  .get(
    '/loads/:id/seed',
    allow({ data: ['read'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', SeedPartQuerySchema, rejectInvalid),
    async (c) => {
      const { name, text } = await seedFileOf(c.req.valid('param').id, sourceDeps(c), c.req.valid('query').part);
      return c.body(text, 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}"`,
      });
    },
  )
  .get(
    '/loads/:id/files/:n',
    allow({ data: ['read'] }),
    zValidator('param', FileParamSchema, rejectInvalid),
    async (c) => {
      const { id, n } = c.req.valid('param');
      const load = await c.var.deps.stores.dataLoads.get(id);
      const key = load?.archiveKeys[n - 1];
      const bytes = key === undefined ? null : await c.var.deps.sourceArchive?.get(key);
      if (key === undefined || !bytes) throw new NotFoundError('No such source file');
      const name = key.split('/').pop() ?? 'source';
      return c.body(bytes, 200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${name}"`,
      });
    },
  )
  .get('/aliases', allow({ data: ['read'] }), async (c) => {
    const aliases: PlaceAlias[] = await c.var.deps.stores.aliases.list();
    return c.json(aliases);
  })
  .post('/aliases', allow({ data: ['apply'] }), zValidator('json', PlaceAliasInputSchema, rejectInvalid), async (c) => {
    const alias: PlaceAlias = await c.var.deps.stores.aliases.create(toAliasWrite(c.req.valid('json')), actorOf(c));
    return c.json(alias, 201);
  })
  .put(
    '/aliases/:id',
    allow({ data: ['apply'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('json', PlaceAliasUpdateSchema, rejectInvalid),
    async (c) => {
      const body = c.req.valid('json');
      const alias: PlaceAlias = await c.var.deps.stores.aliases.update(
        c.req.valid('param').id,
        body.version,
        toAliasWrite(body),
        actorOf(c),
      );
      return c.json(alias);
    },
  )
  .delete(
    '/aliases/:id',
    allow({ data: ['apply'] }),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', VersionQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      await c.var.deps.stores.aliases.delete(id, c.req.valid('query').version, actorOf(c));
      return c.json({ deleted: id });
    },
  );

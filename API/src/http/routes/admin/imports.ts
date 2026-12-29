import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { ExtractFormSchema, IdParamSchema } from '../../../domain/api.js';
import { NotFoundError } from '../../../domain/errors.js';
import type { ImportRun } from '../../../domain/stores.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { jobsOf, roomForJob } from './jobs.js';

/** An import in the list: its warnings are counted, not sent. */
export type ImportRunSummary = Omit<ImportRun, 'warnings'> & { readonly warningCount: number };

/** Each import reads a whole PDF (and may spend AI quota): a few an hour per user. */
export const BOOKLET_IMPORT_LIMIT = {
  name: 'booklet-import',
  max: 10,
  windowMs: 60 * 60_000,
  message: 'You can send 10 booklets an hour. Try again later.',
} as const;

/**
 * GET  /api/admin/imports       every import (booklet or seed load), newest first
 * GET  /api/admin/imports/:id   one import with its warnings (including kept staff rows)
 * POST /api/admin/imports       multipart upload of a regulations PDF: answers 202 with the job (jobs.ts) that extracts
 *                               the season and stores it (re-imports replace matching booklet rows and keep staff
 *                               rows); 409 while the same hunt year is being imported
 */
export const adminImportRoutes = new Hono<AppEnv>()
  .get('/', allow({ import: ['read'] }), async (c) => {
    const runs = await c.var.deps.stores.hunts.listImports();
    const imports: ImportRunSummary[] = runs.map(({ warnings, ...run }) => ({ ...run, warningCount: warnings.length }));
    return c.json({ imports });
  })
  .get('/:id', allow({ import: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const run = await c.var.deps.stores.hunts.getImport(id);
    if (!run) throw new NotFoundError(`No import ${String(id)}`);
    return c.json(run);
  })
  .post(
    '/',
    // All before the body is parsed.
    allow({ import: ['run'] }),
    rateLimit(BOOKLET_IMPORT_LIMIT),
    roomForJob,
    zValidator('form', ExtractFormSchema, rejectInvalid),
    async (c) => {
      const { config, llm } = c.var.deps;
      const form = c.req.valid('form');
      const job = await jobsOf(c).importBooklet(
        { fileName: form.file.name, bytes: new Uint8Array(await form.file.arrayBuffer()), actor: actorOf(c) },
        {
          options: {
            triageMode: config.triageMode,
            useLlm: form.use_llm !== false && llm !== null,
            pagesPerChunk: config.pagesPerChunk,
            concurrency: config.extractionConcurrency,
            pages: form.pages,
            legendPage: form.legend_page,
            seasonStartYear: form.season_start_year,
          },
          force: form.force === true,
        },
      );
      return c.json(job, 202);
    },
  );

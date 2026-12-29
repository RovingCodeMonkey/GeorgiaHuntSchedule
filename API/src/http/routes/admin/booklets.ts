import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import type { BookletPagesYearDto } from '../../../domain/booklet-pages.js';
import { NotFoundError } from '../../../domain/errors.js';
import { bookletPagePicture, bookletPageYears } from '../../../services/booklet-pages.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import type { AppDeps, AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { BOOKLET_IMPORT_LIMIT } from './imports.js';
import { jobsOf, roomForJob } from './jobs.js';

const SeasonParamSchema = z.object({ season: z.coerce.number().int().min(2000).max(2100) });
const PageParamSchema = SeasonParamSchema.extend({ page: z.coerce.number().int().min(1).max(9999) });
const AttachFormSchema = z.object({
  file: z
    .instanceof(File, { error: 'A PDF file is required in the "file" field' })
    .refine((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'), 'File must be a PDF'),
});

/** A stored page picture changes only with a new booklet, whose pictures have a new ETag. */
export const BOOKLET_PAGE_CACHE = 'private, max-age=86400';

/** Whether this server keeps booklet page pictures: a job's thread draws them, into the same archive. */
const drawsPages = (deps: AppDeps): boolean => Boolean(deps.sourceArchive && deps.jobs);

/**
 * GET  /api/admin/booklets                        each hunt year with its stored page pictures (Booklet imports)
 * POST /api/admin/booklets/:season/pdf            Attach PDF: the year's own booklet (same SHA-256 as its hunts),
 *                                                 stored and drawn without touching hunts or excerpts. Answers 202
 *                                                 with the job (jobs.ts)
 * GET  /api/admin/booklets/:season/pages/:page    one page picture (WebP), cached privately for a day
 */
export const adminBookletRoutes = new Hono<AppEnv>()
  .get('/', allow({ import: ['read'] }), async (c) => {
    const years: BookletPagesYearDto[] = await bookletPageYears(c.var.deps.stores);
    return c.json({ years, drawing: drawsPages(c.var.deps) });
  })
  .post(
    '/:season/pdf',
    // All before the body is parsed.
    allow({ import: ['run'] }),
    rateLimit(BOOKLET_IMPORT_LIMIT), // the same hourly allowance as booklet imports
    roomForJob,
    zValidator('param', SeasonParamSchema, rejectInvalid),
    zValidator('form', AttachFormSchema, rejectInvalid),
    async (c) => {
      const { season } = c.req.valid('param');
      const { file } = c.req.valid('form');
      if (!drawsPages(c.var.deps)) throw new NotFoundError('This server keeps no booklet page pictures');
      const job = await jobsOf(c).drawPictures(season, {
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        actor: actorOf(c),
      });
      return c.json(job, 202);
    },
  )
  .get(
    '/:season/pages/:page',
    allow({ hunt: ['read'] }),
    zValidator('param', PageParamSchema, rejectInvalid),
    async (c) => {
      const { season, page } = c.req.valid('param');
      const archive = c.var.deps.sourceArchive;
      const picture = archive ? await bookletPagePicture(c.var.deps.stores, archive, season, page) : null;
      if (!picture) throw new NotFoundError(`No picture of page ${String(page)} for ${String(season)}`);
      c.header('Cache-Control', BOOKLET_PAGE_CACHE);
      c.header('ETag', picture.etag);
      if (c.req.header('If-None-Match') === picture.etag) return c.body(null, 304);
      c.header('Content-Type', 'image/webp');
      return c.body(picture.webp);
    },
  );

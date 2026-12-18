import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import type { BookletPagesYearDto } from '../../../domain/booklet-pages.js';
import { NotFoundError } from '../../../domain/errors.js';
import { attachBookletPdf, bookletPagePicture, bookletPageYears } from '../../../services/booklet-pages.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import { pageDepsOf } from '../../page-deps.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { BOOKLET_IMPORT_LIMIT } from './imports.js';

const SeasonParamSchema = z.object({ season: z.coerce.number().int().min(2000).max(2100) });
const PageParamSchema = SeasonParamSchema.extend({ page: z.coerce.number().int().min(1).max(9999) });
const AttachFormSchema = z.object({
  file: z
    .instanceof(File, { error: 'A PDF file is required in the "file" field' })
    .refine((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'), 'File must be a PDF'),
});

/** A stored page picture changes only with a new booklet, whose pictures have a new ETag. */
export const BOOKLET_PAGE_CACHE = 'private, max-age=86400';

export interface AttachBookletResult {
  readonly season: number;
  /** Pages drawn now (0 when this booklet's pictures were stored already). */
  readonly drawn: number;
  readonly failed: readonly number[];
  readonly skipped: boolean;
}

/**
 * GET  /api/admin/booklets                        each hunt year with its stored page pictures (Booklet imports)
 * POST /api/admin/booklets/:season/pdf            Attach PDF: the year's own booklet (same SHA-256 as its hunts),
 *                                                 stored and drawn without touching hunts or excerpts
 * GET  /api/admin/booklets/:season/pages/:page    one page picture (WebP), cached privately for a day
 */
export const adminBookletRoutes = new Hono<AppEnv>()
  .get('/', allow({ import: ['read'] }), async (c) => {
    const years: BookletPagesYearDto[] = await bookletPageYears(c.var.deps.stores);
    return c.json({ years, drawing: pageDepsOf(c.var.deps, c.var.log) !== null });
  })
  .post(
    '/:season/pdf',
    allow({ import: ['run'] }), // before the body is parsed
    rateLimit(BOOKLET_IMPORT_LIMIT), // the same hourly allowance as booklet imports
    zValidator('param', SeasonParamSchema, rejectInvalid),
    zValidator('form', AttachFormSchema, rejectInvalid),
    async (c) => {
      const { season } = c.req.valid('param');
      const { file } = c.req.valid('form');
      const pages = pageDepsOf(c.var.deps, c.var.log);
      if (!pages) throw new NotFoundError('This server keeps no booklet page pictures');
      const result = await attachBookletPdf(pages, season, new Uint8Array(await file.arrayBuffer()));
      await c.var.deps.stores.audit.record({
        actor: actorOf(c),
        action: 'booklet.attach',
        entity: 'booklet',
        entityId: String(season),
        after: { sourceFile: file.name, fileSha256: result.sha256, drawn: result.drawn, failed: result.failed },
      });
      const body: AttachBookletResult = {
        season,
        drawn: result.drawn,
        failed: result.failed,
        skipped: result.skipped,
      };
      return c.json(body);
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

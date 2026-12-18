import { createHash } from 'node:crypto';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { IdParamSchema } from '../../../domain/api.js';
import { ExtractFormSchema, ExtractQuerySchema, type ExportFormat } from '../../../domain/api.js';
import { NotFoundError } from '../../../domain/errors.js';
import type { ImportRun, ImportSummary } from '../../../domain/stores.js';
import { PdfSource } from '../../../infra/pdf/pdf-source.js';
import { toCsv, toXlsx } from '../../../services/export.js';
import { extractForImport, persistExtraction } from '../../../services/import-booklet.js';
import type { ExtractionResult } from '../../../services/pipeline.js';
import { verifyExtraction, type VerificationReport } from '../../../services/verify.js';
import { actorOf, allow } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rate-limit.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { pageDepsOf } from '../../page-deps.js';

const CONTENT_TYPES: Readonly<Record<Exclude<ExportFormat, 'json'>, string>> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** An import in the list: its warnings are counted, not sent. */
export type ImportRunSummary = Omit<ImportRun, 'warnings'> & { readonly warningCount: number };

/**
 * GET  /api/admin/imports       every import (booklet or seed load), newest first
 * GET  /api/admin/imports/:id   one import with its warnings (including kept staff rows)
 * POST /api/admin/imports       multipart upload of a regulations PDF: extracts the season, stores it
 *                               (re-imports replace matching booklet rows and keep staff rows), and
 *                               returns the rows as `format` = json | csv | xlsx (default xlsx)
 */
/** Each import reads a whole PDF (and may spend AI quota): a few an hour per user. */
export const BOOKLET_IMPORT_LIMIT = { name: 'booklet-import', max: 10, windowMs: 60 * 60_000 } as const;

export const adminImportRoutes = new Hono<AppEnv>()
  .get('/', allow({ import: ['read'] }), async (c) => {
    const runs = await c.var.deps.stores.hunts.listImports();
    const imports: ImportRunSummary[] = runs.map(({ warnings, ...run }) => ({ ...run, warningCount: warnings.length }));
    return c.json({ imports });
  })
  .get('/:id', allow({ import: ['read'] }), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const run = (await c.var.deps.stores.hunts.listImports()).find((r) => r.id === id);
    if (!run) throw new NotFoundError(`No import ${String(id)}`);
    return c.json(run);
  })
  .post(
    '/',
    allow({ import: ['run'] }), // before the body is parsed
    rateLimit(BOOKLET_IMPORT_LIMIT),
    zValidator('query', ExtractQuerySchema, rejectInvalid),
    zValidator('form', ExtractFormSchema, rejectInvalid),
    async (c) => {
      const { deps, log } = c.var;
      const { format } = c.req.valid('query');
      const form = c.req.valid('form');

      const bytes = new Uint8Array(await form.file.arrayBuffer());
      const doc = await PdfSource.load(bytes);
      const llm = form.use_llm === false ? null : deps.llm;
      const extraction = await extractForImport(
        doc,
        { profile: deps.profile, llm, stores: deps.stores, logger: log },
        {
          triageMode: deps.config.triageMode,
          useLlm: llm !== null,
          pagesPerChunk: deps.config.pagesPerChunk,
          concurrency: deps.config.extractionConcurrency,
          pages: form.pages,
          legendPage: form.legend_page,
          seasonStartYear: form.season_start_year,
        },
      );
      const { result } = extraction;
      const verification = verifyExtraction(result);
      if (!verification.passed && form.force !== true) {
        return c.json(
          {
            error: {
              code: 'VERIFICATION_FAILED',
              message: 'Booklet verification failed. Review the failed checks or force the import to override.',
              requestId: c.get('requestId'),
            },
            verification,
          },
          422,
        );
      }

      const fileSha256 = createHash('sha256').update(bytes).digest('hex');
      const summary = await persistExtraction(
        extraction,
        { name: form.file.name, bytes },
        deps.stores,
        deps.profile,
        pageDepsOf(deps, log),
      );
      log.info('import stored', { ...summary });
      await deps.stores.audit.record({
        actor: actorOf(c),
        action: 'import.booklet',
        entity: 'import',
        entityId: String(summary.importId),
        after: {
          seasonStartYear: result.seasonStartYear,
          sourceFile: form.file.name,
          fileSha256,
          rowsInserted: summary.rowsInserted,
          rowsUpdated: summary.rowsUpdated,
          rowsReplaced: summary.rowsReplaced,
          rowsKept: summary.rowsKept,
          warnings: result.warnings.length,
          verificationPassed: verification.passed,
          forced: !verification.passed && form.force === true,
        },
      });

      c.header('X-Import-Id', String(summary.importId));
      c.header('X-Rows-Inserted', String(summary.rowsInserted));
      c.header('X-Rows-Updated', String(summary.rowsUpdated));
      c.header('X-Rows-Replaced', String(summary.rowsReplaced));
      c.header('X-Rows-Kept', String(summary.rowsKept));
      if (format === 'json') return c.json(toJsonBody(result, summary, verification));

      const body = format === 'csv' ? await toCsv(result.records) : await toXlsx(result.records);
      const filename = `${outputBaseName(form.file.name)}-output.${format}`;
      c.header('Content-Type', CONTENT_TYPES[format]);
      c.header('Content-Disposition', `attachment; filename="${filename}"`);
      c.header('X-Record-Count', String(result.records.length));
      c.header('X-Warning-Count', String(result.warnings.length));
      return c.body(new Uint8Array(body));
    },
  );

/** Public JSON shape: records plus what a caller needs to judge them (diagnostics stay internal). */
function toJsonBody(
  result: ExtractionResult,
  summary: ImportSummary,
  verification: VerificationReport,
): {
  seasonStartYear: number;
  import: ImportSummary;
  verification: VerificationReport;
  records: ExtractionResult['records'];
  warnings: ExtractionResult['warnings'];
  stats: ExtractionResult['stats'];
} {
  return {
    seasonStartYear: result.seasonStartYear,
    import: summary,
    verification,
    records: result.records,
    warnings: result.warnings,
    stats: result.stats,
  };
}

/** "2026-2027 Regs.pdf" → "2026-2027 Regs"; strips characters unsafe in a header value. */
function outputBaseName(uploadName: string): string {
  const base = uploadName
    .replace(/\.pdf$/i, '')
    .replace(/["\\\r\n]/g, '')
    .trim();
  return base === '' ? 'hunting-seasons' : base;
}

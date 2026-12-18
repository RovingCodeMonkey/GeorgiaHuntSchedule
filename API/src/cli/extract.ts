/**
 * Imports a booklet into the database and writes the rows to a file, without the HTTP server.
 * Like every import, only a booklet that passes verification is stored; `--force` overrides that
 * (the rows are written to the file either way, for review). A refused import exits with code 1.
 *   npm run extract -- <pdf> [--format=xlsx|csv|json] [--out=file] [--no-llm] [--triage=heuristic|llm|auto] [--force]
 */
import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig, type TriageMode } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { ExportFormatSchema } from '../domain/api.js';
import { requireLlmProvider } from '../infra/llm/index.js';
import { folderSourceArchive } from '../infra/data/source-archive.js';
import { pdfPageRenderer } from '../infra/pdf/page-pictures.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';
import { createLogger } from '../lib/logger.js';
import { toCsv, toXlsx } from '../services/export.js';
import { importBooklet } from '../services/import-booklet.js';

const TRIAGE_MODES: readonly TriageMode[] = ['heuristic', 'llm', 'auto'];

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: 'string', default: 'xlsx' },
      out: { type: 'string' },
      'no-llm': { type: 'boolean', default: false },
      triage: { type: 'string' },
      force: { type: 'boolean', default: false },
    },
  });
  const path = positionals[0];
  if (!path)
    throw new Error('Usage: npm run extract -- <pdf> [--format=xlsx|csv|json] [--out=file] [--no-llm] [--force]');

  const format = ExportFormatSchema.parse(values.format);
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const llm = values['no-llm'] ? null : requireLlmProvider(config, logger);
  const stores = await openStores(config, georgiaProfile, logger);

  try {
    const bytes = new Uint8Array(await readFile(path));
    const { result, verification, summary } = await importBooklet(
      await PdfSource.load(bytes),
      { name: basename(path), bytes },
      {
        profile: georgiaProfile,
        llm,
        stores,
        logger,
        pages: { stores, archive: folderSourceArchive(config.sourceArchiveDir), renderer: pdfPageRenderer(), logger },
      },
      {
        triageMode: TRIAGE_MODES.find((m) => m === values.triage) ?? config.triageMode,
        useLlm: llm !== null,
        pagesPerChunk: config.pagesPerChunk,
        concurrency: config.extractionConcurrency,
      },
      values.force,
    );

    const out = values.out ?? `${basename(path, extname(path))}-hunts.${format}`;
    const body =
      format === 'json'
        ? Buffer.from(JSON.stringify(result, null, 2))
        : format === 'csv'
          ? await toCsv(result.records)
          : await toXlsx(result.records);
    await writeFile(out, body);

    const { stats } = result;
    console.log(`Wrote ${result.records.length} records to ${out}`);
    console.log(
      `Season ${result.seasonStartYear}-${result.seasonStartYear + 1} | areas ${stats.parsedAreas} | ` +
        `coverage ${stats.coverage.coveredAreas}/${stats.coverage.expectedAreas} | parser issues ${stats.parserIssues} | ` +
        `LLM calls ${stats.llmCalls} | ${stats.durationMs} ms`,
    );
    if (result.warnings.length > 0)
      console.log(`Warnings (${result.warnings.length}):\n  ${result.warnings.join('\n  ')}`);

    const failed = verification.checks.filter((c) => !c.passed);
    if (failed.length > 0) {
      console.log(
        `Verification failed (${String(failed.length)}):\n  ${failed.map((c) => `${c.name}: ${c.detail}`).join('\n  ')}`,
      );
    }
    if (summary === null) {
      console.error(
        'Not imported: verification failed. Review the checks above, or re-run with --force to import anyway.',
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `Stored import #${String(summary.importId)}${failed.length > 0 ? ' (forced past verification)' : ''}: ` +
        `${String(summary.rowsUpdated)} rows updated, ${String(summary.rowsInserted)} inserted, ` +
        `${String(summary.rowsReplaced)} merged away, ${String(summary.rowsKept)} covered by staff-edited rows`,
    );
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

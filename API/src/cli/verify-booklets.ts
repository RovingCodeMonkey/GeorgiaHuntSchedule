/**
 * Build/test-cycle tool: extracts every booklet in a folder, writes
 * "<name>-output.xlsx" (+ "<name>-output-report.md") beside it, and verifies
 * the result against the source PDF. Verified seasons are imported into the
 * database; failing outputs are deleted (and not imported) so only verified
 * results remain for review.
 *
 *   npm run verify-booklets -- [--dir=data] [--only=2025] [--no-llm] [--verbose]
 */
import 'dotenv/config';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import type { ImportSummary } from '../domain/stores.js';
import type { VerificationReport } from '../domain/verification.js';
import { requireLlmProvider } from '../infra/llm/index.js';
import { createSourceArchive } from '../infra/data/source-archive.js';
import { pdfPageRenderer } from '../infra/pdf/page-pictures.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';
import { createLogger } from '../lib/logger.js';
import { toXlsx } from '../services/export.js';
import { extractForImport, persistExtraction } from '../services/import-booklet.js';
import type { ExtractionResult } from '../services/pipeline.js';
import { verifyExtraction } from '../services/verify.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string', default: 'data' },
      only: { type: 'string' },
      'no-llm': { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
    },
  });

  const config = loadConfig();
  const logger = createLogger(values.verbose ? 'info' : 'warn');
  const llm = values['no-llm'] ? null : requireLlmProvider(config, logger);
  const stores = await openStores(config, georgiaProfile, logger);

  const files = (await readdir(values.dir))
    .filter((f) => extname(f).toLowerCase() === '.pdf' && !f.includes('-output'))
    .filter((f) => !values.only || f.includes(values.only))
    .sort()
    .reverse();

  let failures = 0;
  try {
    for (const file of files) {
      const input = join(values.dir, file);
      const stem = join(values.dir, `${basename(file, extname(file))}-output`);
      process.stdout.write(`\n== ${file}\n`);

      const bytes = new Uint8Array(await readFile(input));
      const extraction = await extractForImport(
        await PdfSource.load(bytes),
        { profile: georgiaProfile, llm, stores, logger },
        {
          triageMode: config.triageMode,
          useLlm: llm !== null,
          pagesPerChunk: config.pagesPerChunk,
          concurrency: config.extractionConcurrency,
        },
      );
      const { result } = extraction;
      const report = verifyExtraction(result);

      let summary: ImportSummary | null = null;
      if (report.passed) {
        summary = await persistExtraction(extraction, { name: file, bytes }, stores, georgiaProfile, {
          stores,
          archive: createSourceArchive(config),
          renderer: pdfPageRenderer(),
          logger,
        });
        const xlsx = await toXlsx(result.records, 'Hunting Seasons', reviewSheets(result, report));
        await writeReviewFile(`${stem}.xlsx`, xlsx);
      } else {
        failures++;
        await removeReviewFile(`${stem}.xlsx`);
      }
      await writeReviewFile(`${stem}-report.md`, renderReport(file, result, report, summary));

      for (const c of report.checks) process.stdout.write(`  ${c.passed ? 'PASS' : 'FAIL'}  ${c.name}: ${c.detail}\n`);
      process.stdout.write(
        `  => ${report.passed ? `VERIFIED, wrote ${stem}.xlsx` : 'FAILED, output deleted'} ` +
          `(${String(result.records.length)} rows, ${String(result.stats.llmCalls)} LLM calls, ${String(result.stats.durationMs)} ms)\n`,
      );
      if (summary) process.stdout.write(`  => ${describeImport(summary)}\n`);
    }
  } finally {
    await stores.close();
  }
  process.exitCode = failures > 0 ? 1 : 0;
}

/** A review file left open in Excel is locked on Windows: warn and carry on with the other booklets. */
async function writeReviewFile(path: string, content: string | Buffer): Promise<void> {
  await tolerateLock(path, 'write', () => writeFile(path, content));
}

async function removeReviewFile(path: string): Promise<void> {
  await tolerateLock(path, 'delete', () => rm(path, { force: true }));
}

async function tolerateLock(path: string, action: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'EBUSY' && code !== 'EPERM') throw err;
    process.stdout.write(`  !! could not ${action} ${path} (${code}: is it open in another program?)\n`);
  }
}

function describeImport(summary: ImportSummary): string {
  return (
    `stored as import #${String(summary.importId)}: ${String(summary.rowsUpdated)} rows updated, ` +
    `${String(summary.rowsInserted)} inserted, ${String(summary.rowsReplaced)} earlier rows merged away`
  );
}

function reviewSheets(result: ExtractionResult, report: VerificationReport): Parameters<typeof toXlsx>[2] {
  return [
    {
      name: 'Areas',
      columns: [
        { header: 'Area', key: 'name', width: 50 },
        { header: 'Type', key: 'type', width: 14 },
        { header: 'PDF Pages', key: 'pages', width: 12 },
        { header: 'Rows', key: 'rows', width: 8 },
        { header: 'Status', key: 'status', width: 20 },
      ],
      rows: report.areas.map((a) => ({ ...a })),
    },
    {
      name: 'Checks',
      columns: [
        { header: 'Check', key: 'name', width: 36 },
        { header: 'Result', key: 'result', width: 8 },
        { header: 'Detail', key: 'detail', width: 100 },
      ],
      rows: report.checks.map((c) => ({ name: c.name, result: c.passed ? 'PASS' : 'FAIL', detail: c.detail })),
    },
    {
      name: 'Warnings',
      columns: [{ header: 'Warning', key: 'warning', width: 140 }],
      rows: result.warnings.map((warning) => ({ warning })),
    },
  ];
}

function renderReport(
  file: string,
  result: ExtractionResult,
  report: VerificationReport,
  summary: ImportSummary | null,
): string {
  const { stats } = result;
  const lines = [
    `# Extraction report: ${file}`,
    '',
    `**Result:** ${report.passed ? 'VERIFIED' : 'FAILED (output deleted)'}  `,
    `**Season:** ${String(result.seasonStartYear)}-${String(result.seasonStartYear + 1)}  `,
    `**Database:** ${summary ? describeImport(summary) : 'not imported (verification failed)'}  `,
    `**Rows:** ${String(result.records.length)} · **Areas:** ${String(stats.parsedAreas)} · **Statewide tables:** ${String(stats.statewideTables)} · **LLM calls:** ${String(stats.llmCalls)} · **Time:** ${String(stats.durationMs)} ms`,
    '',
    '## Checks',
    '',
    '| Check | Result | Detail |',
    '|---|---|---|',
    ...report.checks.map((c) => `| ${c.name} | ${c.passed ? 'PASS' : '**FAIL**'} | ${c.detail.replace(/\|/g, '/')} |`),
    '',
    '## Areas needing review',
    '',
    ...(report.areas.some((a) => a.status !== 'ok')
      ? report.areas.filter((a) => a.status !== 'ok').map((a) => `- ${a.name} (p. ${a.pages}): ${a.status}`)
      : ['None.']),
    '',
    `## Warnings (${String(result.warnings.length)})`,
    '',
    ...(result.warnings.length > 0 ? result.warnings.map((w) => `- ${w}`) : ['None.']),
    '',
  ];
  return lines.join('\n');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exitCode = 1;
});

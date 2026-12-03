/**
 * Dev tool: prints page triage and the selected target pages for a PDF.
 *   npm run plan -- "path/to/booklet.pdf" [--triage=heuristic|llm|auto]
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadConfig, type TriageMode } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { PdfSource } from '../infra/pdf/pdf-source.js';
import { createLlmProvider } from '../infra/llm/index.js';
import { createLogger } from '../lib/logger.js';
import { selectPages } from '../services/plan.js';

const TRIAGE_MODES: readonly TriageMode[] = ['heuristic', 'llm', 'auto'];

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { triage: { type: 'string' } },
  });
  const path = positionals[0];
  if (!path) throw new Error('Usage: npm run plan -- <pdf-path> [--triage=heuristic|llm|auto]');

  const config = loadConfig();
  const triageMode = TRIAGE_MODES.find((m) => m === values.triage) ?? config.triageMode;
  const logger = createLogger(config.logLevel);
  const pdf = await PdfSource.load(new Uint8Array(await readFile(path)));
  const pages = await pdf.pages();

  const selection = await selectPages(pages, createLlmProvider(config, logger), {
    triageMode,
    profile: georgiaProfile,
  });

  if (selection.triage) {
    console.log('Page categories:');
    for (const [page, category] of selection.triage.categories) {
      console.log(`  ${String(page).padStart(3)}  ${category.padEnd(18)} ${selection.triage.titles.get(page) ?? ''}`);
    }
  }
  console.log(`\nSeason start year: ${selection.seasonStartYear}`);
  console.log(`Reference pages: ${selection.referencePages.join(', ') || '(none)'}`);
  console.log(`Targets (${selection.targets.length}): ${selection.targets.map((t) => t.page).join(', ')}`);
  if (selection.warnings.length > 0) console.log(`\nWarnings:\n  ${selection.warnings.join('\n  ')}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

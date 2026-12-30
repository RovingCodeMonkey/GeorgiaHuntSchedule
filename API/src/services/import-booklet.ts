import { createHash } from 'node:crypto';
import type { BookletProfile } from '../config/profile.js';
import type { DocumentSource } from '../domain/document.js';
import type { HuntRecord } from '../domain/hunt.js';
import type { LocationIndex } from '../domain/location.js';
import type { HuntInput, ImportSummary, Stores } from '../domain/stores.js';
import type { VerificationReport } from '../domain/verification.js';
import type { LlmProvider } from '../infra/llm/types.js';
import type { Logger } from '../lib/logger.js';
import { storeBooklet } from './booklet.js';
import { drawQuietly, recordPages, type BookletPageDeps } from './booklet-pages.js';
import { rebuildCorpsHunts } from './corps.js';
import { rebuildHogHunts } from './feral-hogs.js';
import { findLandChanges } from './land-changes.js';
import { relinkHarvestStats } from './harvest-stats.js';
import { landKeyOf } from './hunt-land-links.js';
import { buildLocationIndex } from './locations.js';
import { runExtraction, type ExtractionOptions, type ExtractionResult } from './pipeline.js';
import { verifyExtraction } from './verify.js';

export interface ImportDeps {
  readonly profile: BookletProfile;
  readonly llm: LlmProvider | null;
  readonly stores: Stores;
  readonly logger: Logger;
  /** Where to keep the PDF and its page pictures; absent: none drawn. */
  readonly pages?: BookletPageDeps | null;
}

/** The uploaded file, for the import audit record. */
export interface SourceFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface ExtractionForImport {
  readonly result: ExtractionResult;
  /** Public lands as loaded for this run; also used to link records to them. */
  readonly locations: LocationIndex;
}

/** Runs the extraction with public-land reference data (zones, counties) from the database. */
export async function extractForImport(
  doc: DocumentSource,
  deps: ImportDeps,
  opts: ExtractionOptions,
): Promise<ExtractionForImport> {
  const locations = buildLocationIndex(await deps.stores.publicLands.list(), deps.profile.landLinks);
  const result = await runExtraction(
    doc,
    { profile: deps.profile, llm: deps.llm, locations, logger: deps.logger },
    opts,
  );
  return { result, locations };
}

/** What a caller of `persistExtraction` has to store with the import, in the same transaction. */
export type RecordImport = (summary: ImportSummary, fileSha256: string) => Promise<void>;

/**
 * Stores an extraction's records for its season (re-import rule in `HuntStore.importSeason`),
 * after a backup of the database: an import replaces many rows at once. The booklet's listings and
 * tables are stored with them (the hunt year's excerpts), the season's harvest statistics linked to the
 * new hunt rows, its feral hog and Corps rows rebuilt from them, and the New and Expanded land flags found
 * again: all of it or, if the program ends halfway, nothing. With `pages`, the PDF is archived and its pages
 * drawn for staff first (`services/booklet-pages.ts`).
 */
export async function persistExtraction(
  extraction: ExtractionForImport,
  file: SourceFile,
  stores: Stores,
  rules: Pick<BookletProfile, 'feralHogs' | 'corps'>,
  pages: BookletPageDeps | null = null,
  options: Pick<ExtractionOptions, 'onProgress'> & {
    readonly record?: RecordImport;
    /** How long the database was locked for everyone else, in milliseconds. */
    readonly onStored?: (lockedMs: number) => void;
  } = {},
): Promise<ImportSummary> {
  const { result, locations } = extraction;
  const { seasonStartYear } = result;
  const fileSha256 = createHash('sha256').update(file.bytes).digest('hex');
  // Staff's printed page pictures (skipped when this booklet's are already stored; never fails the import).
  const drawn = pages && (await drawQuietly(pages, seasonStartYear, file.bytes, options.onProgress));
  options.onProgress?.({ step: 'storing', done: null, total: null });
  await stores.backup(`before-import-${String(seasonStartYear)}`);
  const records = result.records.map((r) => withPublicLand(r, locations));
  let lockedAt = 0;
  const stored = await stores.atomically(async () => {
    lockedAt = performance.now();
    const summary = await stores.hunts.importSeason({
      seasonStartYear,
      sourceFile: file.name,
      fileSha256,
      llmCalls: result.stats.llmCalls,
      warnings: result.warnings,
      records,
    });
    // The booklet's listings and tables, from the same file as the hunts. The seed file's hash stays recorded (as
    // the hunts' does), so the next start-up doesn't put the file's older excerpts back over these.
    const held = await stores.booklet.source(seasonStartYear);
    const source = { file: file.name, sha256: fileSha256 };
    await storeBooklet(stores, seasonStartYear, result.booklet, source, held?.seedSha256 ?? null);
    await relinkHarvestStats(stores, seasonStartYear);
    await rebuildHogHunts(stores, rules.feralHogs, seasonStartYear);
    await rebuildCorpsHunts(stores, rules.corps, seasonStartYear);
    // New and expanded land: the new year's lands and acres against the years before it.
    await findLandChanges(stores);
    await recordPages(stores, drawn);
    await options.record?.(summary, fileSha256);
    return summary;
  });
  options.onStored?.(Math.round(performance.now() - lockedAt));
  return stored;
}

export interface BookletImport {
  readonly result: ExtractionResult;
  readonly verification: VerificationReport;
  /** Absent when verification failed and the import wasn't forced: nothing was stored. */
  readonly summary: ImportSummary | null;
}

export interface ImportOptions extends ExtractionOptions {
  /** Called once the booklet is to be stored, before anything is: `record` is stored with it (see `persistExtraction`). */
  readonly beforeStoring?:
    ((result: ExtractionResult, verification: VerificationReport) => Promise<RecordImport>) | undefined;
}

/**
 * Extract, verify, then persist only a booklet that passes `verifyExtraction` (or when `force`
 * overrides it, as staff can over HTTP): verification gates the database.
 */
export async function importBooklet(
  doc: DocumentSource,
  file: SourceFile,
  deps: ImportDeps,
  opts: ImportOptions,
  force = false,
): Promise<BookletImport> {
  const extraction = await extractForImport(doc, deps, opts);
  const { result } = extraction;
  const verification = verifyExtraction(result);
  if (!verification.passed && !force) {
    deps.logger.warn('import refused: verification failed', { seasonStartYear: result.seasonStartYear });
    return { result, verification, summary: null };
  }
  const record = await opts.beforeStoring?.(result, verification);
  let lockedMs = 0;
  const summary = await persistExtraction(extraction, file, deps.stores, deps.profile, deps.pages ?? null, {
    onProgress: opts.onProgress,
    onStored: (ms) => {
      lockedMs = ms;
    },
    ...(record ? { record } : {}),
  });
  // `lockedMs`: one save by anyone in that time stops every answer until it ends, and after 5 s that save fails.
  deps.logger.info('import stored', { ...summary, forced: !verification.passed, lockedMs });
  return { result, verification, summary };
}

function withPublicLand(record: HuntRecord, locations: LocationIndex): HuntInput {
  return { ...record, publicLandKey: landKeyOf(locations, record.location_type, record.location_name) };
}

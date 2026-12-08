import { createHash } from 'node:crypto';
import type { BookletProfile } from '../config/profile.js';
import type { DocumentSource } from '../domain/document.js';
import type { FeralHogRule } from '../domain/feral-hogs.js';
import type { HuntRecord, LocationType } from '../domain/hunt.js';
import type { LocationIndex } from '../domain/location.js';
import type { HuntInput, ImportSummary, Stores } from '../domain/stores.js';
import type { LlmProvider } from '../infra/llm/types.js';
import type { Logger } from '../lib/logger.js';
import { rebuildHogHunts } from './feral-hogs.js';
import { relinkHarvestStats } from './harvest-stats.js';
import { buildLocationIndex } from './locations.js';
import { runExtraction, type ExtractionOptions, type ExtractionResult } from './pipeline.js';

export interface ImportDeps {
  readonly profile: BookletProfile;
  readonly llm: LlmProvider | null;
  readonly stores: Stores;
  readonly logger: Logger;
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

/** Location types that can match a row of the PublicLand table. */
const PUBLIC_LAND_TYPES: ReadonlySet<LocationType> = new Set(['WMA', 'PFA', 'VPA', 'State Park', 'Federal Land']);

/** Runs the extraction with public-land reference data (zones, counties) from the database. */
export async function extractForImport(
  doc: DocumentSource,
  deps: ImportDeps,
  opts: ExtractionOptions,
): Promise<ExtractionForImport> {
  const locations = buildLocationIndex(await deps.stores.publicLands.list());
  const result = await runExtraction(
    doc,
    { profile: deps.profile, llm: deps.llm, locations, logger: deps.logger },
    opts,
  );
  return { result, locations };
}

/**
 * Stores an extraction's records for its season (re-import rule in `HuntStore.importSeason`),
 * after a backup of the database: an import replaces many rows at once. The season's harvest
 * statistics are then linked to the new hunt rows, and its feral hog rows rebuilt from them.
 */
export async function persistExtraction(
  extraction: ExtractionForImport,
  file: SourceFile,
  stores: Stores,
  hogRule: FeralHogRule,
): Promise<ImportSummary> {
  const { result, locations } = extraction;
  await stores.backup(`before-import-${String(result.seasonStartYear)}`);
  const summary = await stores.hunts.importSeason({
    seasonStartYear: result.seasonStartYear,
    sourceFile: file.name,
    fileSha256: createHash('sha256').update(file.bytes).digest('hex'),
    llmCalls: result.stats.llmCalls,
    warnings: result.warnings,
    records: result.records.map((r) => withPublicLand(r, locations)),
  });
  await relinkHarvestStats(stores, result.seasonStartYear);
  await rebuildHogHunts(stores, hogRule, result.seasonStartYear);
  return summary;
}

/** Extract, then persist. */
export async function importBooklet(
  doc: DocumentSource,
  file: SourceFile,
  deps: ImportDeps,
  opts: ExtractionOptions,
): Promise<{ result: ExtractionResult; summary: ImportSummary }> {
  const extraction = await extractForImport(doc, deps, opts);
  const summary = await persistExtraction(extraction, file, deps.stores, deps.profile.feralHogs);
  deps.logger.info('import stored', { ...summary });
  return { result: extraction.result, summary };
}

function withPublicLand(record: HuntRecord, locations: LocationIndex): HuntInput {
  const land = PUBLIC_LAND_TYPES.has(record.location_type) ? locations.find(record.location_name) : null;
  return { ...record, publicLandKey: land?.key ?? null };
}

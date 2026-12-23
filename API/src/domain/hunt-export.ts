import type { HuntAntlers } from './antlers.js';
import type { StoredHunt } from './stores.js';

export type ExportFormat = 'csv' | 'xlsx';

/**
 * Columns after the standard ones, by key: a job is posted to a worker thread, which can't be sent the
 * functions that fill them (`services/hunt-export.ts` maps the keys to columns).
 */
export type ExportColumnKey = 'distance' | 'history' | 'antlers';

/** What a hunt download is built from: plain data only. */
export interface HuntExportJob {
  readonly format: ExportFormat;
  readonly hunts: readonly StoredHunt[];
  /** In column order. */
  readonly columns: readonly ExportColumnKey[];
  /** By hunt id, for the `antlers` columns. */
  readonly antlers: ReadonlyMap<number, HuntAntlers>;
}

/** Builds download files away from the thread that answers requests. */
export interface HuntExporter {
  /** Throws `RateLimitedError` when a job would be refused now: ask before running the search. */
  checkRoom(): void;
  /** The file's bytes. Rejects with `RateLimitedError` when too many downloads are already waiting. */
  build(job: HuntExportJob): Promise<Uint8Array<ArrayBuffer>>;
}

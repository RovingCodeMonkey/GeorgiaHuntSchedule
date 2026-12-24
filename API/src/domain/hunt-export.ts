import type { HuntAntlers } from './antlers.js';
import type { LandRut } from './rut.js';
import type { StoredHunt } from './stores.js';

export type ExportFormat = 'csv' | 'xlsx';

/**
 * Columns after the standard ones, by key: a job is posted to a worker thread, which can't be sent the
 * functions that fill them (`services/hunt-export.ts` maps the keys to columns).
 */
export type ExportColumnKey = 'distance' | 'history' | 'antlers' | 'rut' | 'notices' | 'area-page';

/** What the columns show beside the hunts themselves, read before the job is posted: the worker has no database. */
export interface HuntExportFacts {
  /** By hunt id, for the `antlers` columns. */
  readonly antlers: ReadonlyMap<number, HuntAntlers>;
  /** By hunt id; null or absent for other animals and places without rut data. */
  readonly ruts: ReadonlyMap<number, LandRut | null>;
  /** Notice titles by hunt id; hunts without one are absent. */
  readonly notices: ReadonlyMap<number, readonly string[]>;
  /** Full page addresses by public land id; empty when the site has no public address. */
  readonly areaPages: ReadonlyMap<number, string>;
}

/** What a hunt download is built from: plain data only. */
export interface HuntExportJob extends HuntExportFacts {
  readonly format: ExportFormat;
  readonly hunts: readonly StoredHunt[];
  /** In column order. */
  readonly columns: readonly ExportColumnKey[];
}

/** Who is asking, so one visitor can't take every place, and when they have gone. */
export interface ExportVisitor {
  readonly client: string;
  /** Aborted when the visitor cancels: the download then stops and frees its place. */
  readonly signal?: AbortSignal;
}

/** One download's place among those being built or waiting. */
export interface ExportPlace {
  /** The file's bytes. Rejects with `ExportStoppedError` when it takes too long or the visitor has gone. */
  build(job: HuntExportJob): Promise<Uint8Array<ArrayBuffer>>;
  /** Gives the place up; does nothing once the file is built. */
  release(): void;
}

/** Builds download files away from the thread that answers requests. */
export interface HuntExporter {
  /** Throws `RateLimitedError` when there is no room: take a place before running the search. */
  reserve(visitor: ExportVisitor): ExportPlace;
}

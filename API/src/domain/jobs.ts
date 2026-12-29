/**
 * Staff's background jobs: work that takes minutes, so no request waits for it. A request starts one and gets its id; the page
 * asks how it is going (`services/jobs.ts` runs them, one at a time).
 */
import { z } from 'zod';
import type { CheckReport } from './data-checks.js';
import type { SourceKey } from './data-sources.js';
import { AppError, ConfigError } from './errors.js';
import type { Permissions } from './permissions.js';
import type { ImportSummary } from './stores/hunts.js';
import type { VerificationReport } from './verification.js';

export const JOB_KINDS = [
  /** A booklet PDF read, verified and stored (`key`: the hunt year, `UNKNOWN_YEAR` until it is known). */
  'booklet-import',
  /** A hunt year's page pictures drawn from its own PDF (`key`: the hunt year). */
  'booklet-pictures',
  /** Every land's outline fetched, or checked, and matched to our lands (`key`: `LAND_OUTLINES_KEY`). */
  'land-outlines',
] as const;
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ['queued', 'running', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** What starting a job takes, and so seeing it, too: a kind someone may not start doesn't exist for them. */
export const JOB_PERMISSIONS: Readonly<Record<JobKind, Permissions>> = {
  'booklet-import': { import: ['run'] },
  'booklet-pictures': { import: ['run'] },
  'land-outlines': { data: ['stage'] },
};

/** The key of a booklet import whose hunt year isn't known yet. */
export const UNKNOWN_YEAR = '';
/** There is one set of outlines, whatever the hunt year. */
export const LAND_OUTLINES_KEY = 'all';

/** Data sources whose fetch and check are jobs: nine slow requests, then the matching of every outline. */
export const JOB_SOURCES: ReadonlySet<SourceKey> = new Set<SourceKey>(['land-outlines']);

/** Jobs running or waiting, all staff together: each may hold a 60 MB file. */
export const MAX_UNFINISHED_JOBS = 4;
export const TOO_MANY_JOBS = 'Too many jobs are waiting already. Try again when one of them is finished.';
/** `Retry-After` when too many jobs wait: an import takes about this long. */
export const TOO_MANY_JOBS_RETRY_SECONDS = 60;
/** How long a finished job and its files are kept; the daily clean-up deletes them. */
export const JOB_KEEP_DAYS = 14;
/** How many jobs the staff pages get. */
export const JOB_LIST_LIMIT = 20;

/** What a job is doing, in the order an import goes through them. */
export const JOB_STEPS = ['fetching', 'reading', 'finding', 'building', 'drawing', 'storing'] as const;
export type JobStep = (typeof JOB_STEPS)[number];

/** `done` of `total` pages, where the step goes page by page. */
export interface JobProgress {
  readonly step: JobStep;
  readonly done: number | null;
  readonly total: number | null;
}

/** Told what a job is doing. Never throws. */
export type OnProgress = (progress: JobProgress) => void;

/** The files a finished import's rows can be downloaded as. */
export const JOB_ROW_FORMATS = ['xlsx', 'csv'] as const;
export type JobRowFormat = (typeof JOB_ROW_FORMATS)[number];
export const JobRowsQuerySchema = z.object({ format: z.enum(JOB_ROW_FORMATS).default('xlsx') });

/** Also kept for an import that verification refused, with `import` null: the page shows the failed checks. */
export interface BookletImportResult {
  readonly seasonStartYear: number;
  /** Null: nothing was stored, so there are no rows to download either. */
  readonly import: ImportSummary | null;
  readonly verification: VerificationReport;
  readonly records: number;
  readonly warnings: number;
}

export interface BookletPicturesResult {
  readonly season: number;
  /** Pages drawn now (0 when this booklet's pictures were stored already). */
  readonly drawn: number;
  readonly failed: readonly number[];
  readonly skipped: boolean;
}

export interface LandOutlinesResult {
  /** The load to review; null when "Check now" staged none. */
  readonly loadId: number | null;
  /** What "Check now" found; null after a fetch. */
  readonly check: CheckReport | null;
}

export interface JobResults {
  readonly 'booklet-import': BookletImportResult;
  readonly 'booklet-pictures': BookletPicturesResult;
  readonly 'land-outlines': LandOutlinesResult;
}

export interface JobOf<K extends JobKind> {
  readonly id: number;
  readonly kind: K;
  readonly key: string;
  readonly status: JobStatus;
  /** The uploaded file's own name. */
  readonly fileName: string | null;
  readonly progress: JobProgress | null;
  readonly result: JobResults[K] | null;
  /** Why it failed, in words for staff. */
  readonly error: string | null;
  /** ISO timestamps. */
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

/** A job as stored, and as staff see it. */
export type Job = { readonly [K in JobKind]: JobOf<K> }[JobKind];

export interface JobList {
  readonly jobs: readonly Job[];
}

export interface NewJob {
  readonly kind: JobKind;
  readonly key: string;
  readonly fileName: string | null;
  readonly createdBy: string | null;
}

export const isUnfinished = (job: Pick<Job, 'status'>): boolean => job.status === 'queued' || job.status === 'running';

/** What a job is about, inside a sentence. */
export function jobSubject({ kind, key }: Pick<Job, 'kind' | 'key'>): string {
  if (kind === 'land-outlines') return 'the land outlines';
  if (key === UNKNOWN_YEAR) return 'a booklet whose hunt year isn’t known yet';
  return `the ${key}–${String(Number(key) + 1)} booklet`;
}

export const SERVER_RESTARTED = 'The server restarted before this was finished. Start it again.';
const UNEXPECTED = 'Something went wrong on the server. Its log says what.';

/** What staff read about a failure: our own errors' words, as every page shows them, and nothing of any other error. */
export function jobErrorText(err: unknown): string {
  return err instanceof AppError && !(err instanceof ConfigError) ? err.message : UNEXPECTED;
}

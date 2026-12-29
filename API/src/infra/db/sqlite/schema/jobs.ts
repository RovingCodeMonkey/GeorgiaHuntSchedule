/**
 * SQLite table for staff's background jobs (`domain/jobs.ts`).
 */
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Staff bookkeeping, not public data: a running job writes its progress here every second. Kept for `JOB_KEEP_DAYS`. */
export const jobs = sqliteTable(
  'jobs',
  {
    /** Never used again (autoincrement): the job's files are named after it. */
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** `JOB_KINDS` */
    kind: text('kind').notNull(),
    /** What it works on, such as the hunt year; empty while a booklet's year isn't known yet. */
    key: text('key').notNull(),
    /** queued | running | done | failed */
    status: text('status').notNull(),
    /** The uploaded file's own name, only to show it. */
    fileName: text('file_name'),
    progressJson: text('progress_json'),
    resultJson: text('result_json'),
    /** Why it failed, in words for staff. */
    error: text('error'),
    createdBy: text('created_by'),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    startedAt: text('started_at'),
    finishedAt: text('finished_at'),
  },
  (t) => [
    // One at a time per kind and year, whoever asks.
    uniqueIndex('jobs_unfinished_idx')
      .on(t.kind, t.key)
      .where(sql`${t.status} IN ('queued', 'running')`),
    index('jobs_finished_idx').on(t.finishedAt),
  ],
);

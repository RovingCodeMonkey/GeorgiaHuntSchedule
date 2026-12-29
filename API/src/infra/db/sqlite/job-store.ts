import { and, count, desc, eq, inArray, lt } from 'drizzle-orm';
import { ConflictError, RateLimitedError } from '../../../domain/errors.js';
import {
  JOB_KINDS,
  JOB_STATUSES,
  MAX_UNFINISHED_JOBS,
  TOO_MANY_JOBS,
  TOO_MANY_JOBS_RETRY_SECONDS,
  UNKNOWN_YEAR,
  jobSubject,
  type Job,
  type JobKind,
  type JobProgress,
  type JobResults,
  type NewJob,
} from '../../../domain/jobs.js';
import type { JobStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { jobs } from './schema.js';

const unfinished = inArray(jobs.status, ['queued', 'running']);

export class SqliteJobStore implements JobStore {
  constructor(
    private readonly db: SqliteDb,
    private readonly now: () => Date = () => new Date(),
  ) {}

  create(job: NewJob): Promise<Job> {
    return settle(() =>
      this.db.transaction((tx) => {
        const others = tx.select().from(jobs).where(unfinished).all().map(toJob);
        const same = others.find(
          (o) =>
            o.kind === job.kind &&
            (o.key === job.key ||
              (job.kind === 'booklet-import' && (o.key === UNKNOWN_YEAR || job.key === UNKNOWN_YEAR))),
        );
        if (same) {
          const doing = same.kind === 'booklet-pictures' ? 'Drawing the pages of' : 'Working on';
          throw new ConflictError(
            `${doing} ${jobSubject(same)} is under way already (job ${String(same.id)}). Wait until it is finished.`,
          );
        }
        if (others.length >= MAX_UNFINISHED_JOBS) {
          throw new RateLimitedError(TOO_MANY_JOBS, TOO_MANY_JOBS_RETRY_SECONDS);
        }
        const row = tx
          .insert(jobs)
          .values({ ...job, status: 'queued', createdAt: this.now().toISOString() })
          .returning()
          .get();
        return toJob(row);
      }),
    );
  }

  get(id: number): Promise<Job | null> {
    return settle(() => {
      const row = this.db.select().from(jobs).where(eq(jobs.id, id)).get();
      return row ? toJob(row) : null;
    });
  }

  list(kinds: readonly JobKind[], limit: number): Promise<Job[]> {
    return settle(() =>
      this.db
        .select()
        .from(jobs)
        .where(inArray(jobs.kind, [...kinds]))
        .orderBy(desc(jobs.id))
        .limit(limit)
        .all()
        .map(toJob),
    );
  }

  unfinished(): Promise<number> {
    return settle(() => this.db.select({ n: count() }).from(jobs).where(unfinished).get()?.n ?? 0);
  }

  start(id: number): Promise<boolean> {
    return settle(
      () =>
        this.db
          .update(jobs)
          .set({ status: 'running', startedAt: this.now().toISOString() })
          .where(and(eq(jobs.id, id), eq(jobs.status, 'queued')))
          .run().changes === 1,
    );
  }

  setKey(id: number, key: string): Promise<void> {
    return settle(() => {
      this.db
        .update(jobs)
        .set({ key })
        .where(and(eq(jobs.id, id), unfinished))
        .run();
    });
  }

  progress(id: number, progress: JobProgress): Promise<void> {
    return settle(() => {
      this.db
        .update(jobs)
        .set({ progressJson: JSON.stringify(progress) })
        .where(and(eq(jobs.id, id), unfinished))
        .run();
    });
  }

  finish<K extends JobKind>(id: number, kind: K, result: JobResults[K]): Promise<void> {
    return settle(() => {
      const { changes } = this.db
        .update(jobs)
        .set({ status: 'done', resultJson: JSON.stringify(result), finishedAt: this.now().toISOString() })
        .where(and(eq(jobs.id, id), eq(jobs.kind, kind), eq(jobs.status, 'running')))
        .run();
      if (changes !== 1) throw new ConflictError(`Job ${String(id)} was stopped meanwhile`);
    });
  }

  fail(id: number, error: string, result?: JobResults[JobKind]): Promise<boolean> {
    return settle(
      () =>
        this.db
          .update(jobs)
          .set({
            status: 'failed',
            error,
            finishedAt: this.now().toISOString(),
            ...(result === undefined ? {} : { resultJson: JSON.stringify(result) }),
          })
          .where(and(eq(jobs.id, id), unfinished))
          .run().changes === 1,
    );
  }

  failUnfinished(error: string): Promise<number> {
    return settle(
      () =>
        this.db
          .update(jobs)
          .set({ status: 'failed', error, finishedAt: this.now().toISOString() })
          .where(unfinished)
          .run().changes,
    );
  }

  prune(before: string): Promise<number> {
    return settle(() => this.db.delete(jobs).where(lt(jobs.finishedAt, before)).run().changes);
  }
}

/** Only this store writes the table, so its JSON is what the types say. */
function toJob(row: typeof jobs.$inferSelect): Job {
  const kind = JOB_KINDS.find((k) => k === row.kind);
  const status = JOB_STATUSES.find((s) => s === row.status);
  if (!kind || !status) throw new Error(`Job ${String(row.id)} has an unknown kind or status`);
  return {
    id: row.id,
    kind,
    key: row.key,
    status,
    fileName: row.fileName,
    progress: row.progressJson === null ? null : (JSON.parse(row.progressJson) as JobProgress),
    result: row.resultJson === null ? null : (JSON.parse(row.resultJson) as unknown),
    error: row.error,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  } as Job;
}

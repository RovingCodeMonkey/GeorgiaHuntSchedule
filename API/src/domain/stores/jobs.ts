/** Storage port for staff's background jobs (`domain/jobs.ts`). */
import type { Job, JobKind, JobProgress, JobResults, NewJob } from '../jobs.js';

export interface JobStore {
  /**
   * Adds a queued job. ConflictError, naming the other job, while one of the same kind and key is unfinished; a booklet import
   * whose hunt year isn't known yet stands for every year. RateLimitedError past `MAX_UNFINISHED_JOBS`.
   */
  create(job: NewJob): Promise<Job>;
  get(id: number): Promise<Job | null>;
  /** Of these kinds, newest first. */
  list(kinds: readonly JobKind[], limit: number): Promise<Job[]>;
  /** Jobs running or waiting, of every kind. */
  unfinished(): Promise<number>;
  /** Queued to running. False when it isn't queued any more. */
  start(id: number): Promise<boolean>;
  /** The hunt year found in the booklet. */
  setKey(id: number, key: string): Promise<void>;
  /** Does nothing once the job has ended. */
  progress(id: number, progress: JobProgress): Promise<void>;
  /** Ends a running job; throws when it isn't running any more, so nothing stored in the same transaction stays either. */
  finish<K extends JobKind>(id: number, kind: K, result: JobResults[K]): Promise<void>;
  /** False when it had ended already. */
  fail(id: number, error: string, result?: JobResults[JobKind]): Promise<boolean>;
  /** Fails every unfinished job: nothing runs them any more. Returns how many. */
  failUnfinished(error: string): Promise<number>;
  /** Deletes jobs that ended before `before` (ISO). Returns how many. */
  prune(before: string): Promise<number>;
}

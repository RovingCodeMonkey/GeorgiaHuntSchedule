/**
 * Background jobs on the staff pages: work the server goes on with after the request that started it, so leaving the
 * page stops nothing. The pages ask how it is going while any job isn't finished.
 */
import type { Job, JobKind, JobRowFormat } from '@ga-hunts/api/rpc';
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { api, unwrap } from '../api/client';
import { refreshAfterWrite } from './api';
import { checkResultText } from './data';

export type { Job, JobKind, JobList, JobRowFormat } from '@ga-hunts/api/rpc';

const JOBS_KEY = ['admin', 'jobs'] as const;
const LOOK_EVERY_MS = 2_000;
/** After an answer that failed (no signal, or the sign-in has expired). */
const TRY_AGAIN_MS = 15_000;
/** How long a finished job stays on the pages. */
const SHOWN_MS = 24 * 60 * 60_000;

export const isUnfinished = (job: Pick<Job, 'status'>): boolean => job.status === 'queued' || job.status === 'running';

/** Whether an answer is a job, for a source where only some fetches and checks are one. */
export const isJob = (answer: object): answer is Job => 'kind' in answer && 'progress' in answer;

/** The jobs of these kinds that run, wait, or ended in the last day, newest first. */
export function useJobs(kinds: readonly JobKind[], enabled = true): UseQueryResult<readonly Job[]> {
  return useQuery({
    queryKey: JOBS_KEY,
    queryFn: async (): Promise<readonly Job[]> => {
      const { jobs } = await unwrap(api.admin.jobs.$get());
      const since = Date.now() - SHOWN_MS;
      return jobs.filter((job) => job.finishedAt === null || Date.parse(job.finishedAt) > since);
    },
    enabled,
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.data?.some(isUnfinished) ? (state.status === 'error' ? TRY_AGAIN_MS : LOOK_EVERY_MS) : false,
    select: (jobs) => jobs.filter((job) => kinds.includes(job.kind)),
  });
}

/** Shows a job just started at once, and starts asking how it goes. */
export async function followJob(queryClient: QueryClient, job: Job): Promise<void> {
  queryClient.setQueryData<readonly Job[]>(JOBS_KEY, (jobs = []) => [job, ...jobs.filter((j) => j.id !== job.id)]);
  await queryClient.invalidateQueries({ queryKey: JOBS_KEY });
}

/** When a job seen unfinished has ended: reads again what it may have changed, then calls `onEnd`. */
export function useJobEnds(jobs: readonly Job[] | undefined, onEnd: (job: Job) => void): void {
  const queryClient = useQueryClient();
  const waiting = useRef<ReadonlySet<number>>(new Set());
  const ended = useEffectEvent((job: Job) => {
    onEnd(job);
  });
  useEffect(() => {
    if (!jobs) return;
    const now = jobs.filter((job) => waiting.current.has(job.id) && !isUnfinished(job));
    waiting.current = new Set(jobs.filter(isUnfinished).map((job) => job.id));
    if (now.length === 0) return;
    void refreshAfterWrite(queryClient);
    for (const job of now) ended(job);
  }, [jobs, queryClient]);
}

/** Where a finished import's rows download from. */
export function jobRowsUrl(jobId: number, format: JobRowFormat): string {
  return `/api/admin/jobs/${String(jobId)}/rows?format=${format}`;
}

/** What a job is, as its card's title. */
export function jobTitle(job: Job): string {
  if (job.kind === 'land-outlines') return 'Land outlines';
  const file = job.fileName ?? 'a booklet';
  return job.kind === 'booklet-import' ? `Import of ${file}` : `Page pictures from ${file}`;
}

const pageOf = (verb: string, done: number | null, total: number | null): string =>
  done === null || total === null ? `${verb} the pages` : `${verb} page ${String(done)} of ${String(total)}`;

/** What an unfinished job is doing: "Reading page 40 of 112". */
export function progressText({ status, progress }: Pick<Job, 'status' | 'progress'>): string {
  if (status === 'queued') return 'Waiting for the server to start it';
  switch (progress?.step) {
    case undefined:
      return 'Starting';
    case 'fetching':
      return 'Asking the source';
    case 'reading':
      return pageOf('Reading', progress.done, progress.total);
    case 'finding':
      return 'Finding the hunts';
    case 'building':
      return 'Matching the outlines to our lands';
    case 'drawing':
      return pageOf('Drawing', progress.done, progress.total);
    case 'storing':
      return 'Saving';
  }
}

/** How a finished job went, in one line, for its card and a toast. */
export function jobEndText(job: Job): string {
  if (job.status === 'failed' || job.result === null) return job.error ?? 'It failed.';
  switch (job.kind) {
    case 'booklet-import':
      return `Booklet ${String(job.result.seasonStartYear)}–${String(job.result.seasonStartYear + 1)} imported`;
    case 'booklet-pictures': {
      const { skipped, drawn, failed } = job.result;
      if (skipped) return 'These pages were stored already';
      return `${String(drawn)} pages stored${failed.length > 0 ? `; ${String(failed.length)} failed` : ''}`;
    }
    case 'land-outlines':
      return job.result.check ? checkResultText(job.result.check) : 'Land outlines fetched, ready to review';
  }
}

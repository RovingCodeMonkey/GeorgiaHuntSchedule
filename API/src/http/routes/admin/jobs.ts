import { zValidator } from '@hono/zod-validator';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { IdParamSchema } from '../../../domain/api.js';
import { NotFoundError } from '../../../domain/errors.js';
import {
  JOB_KINDS,
  JOB_LIST_LIMIT,
  JOB_PERMISSIONS,
  JobRowsQuerySchema,
  type Job,
  type JobKind,
  type JobList,
  type JobRowFormat,
} from '../../../domain/jobs.js';
import { hasPermission } from '../../../domain/permissions.js';
import type { StaffJobs } from '../../../services/jobs.js';
import { allowAny } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

const CONTENT_TYPES: Readonly<Record<JobRowFormat, string>> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** The server's job runner; without one (tests that need none) what starts a job isn't there. */
export function jobsOf(c: Context<AppEnv>): StaffJobs {
  const { jobs } = c.var.deps;
  if (!jobs) throw new NotFoundError('This server runs no background jobs');
  return jobs;
}

/** Before an upload's body is read: 429 while too many jobs wait already. */
export const roomForJob: MiddlewareHandler<AppEnv> = async (c, next) => {
  await c.var.deps.jobs?.assertRoom();
  await next();
};

/** Staff who may start some kind of job; each job is then checked for its own kind. */
const allowJobs = allowAny(Object.values(JOB_PERMISSIONS));

const visibleKinds = (c: Context<AppEnv>): JobKind[] =>
  JOB_KINDS.filter((kind) => hasPermission(c.var.session.user.role, JOB_PERMISSIONS[kind]));

/** The same answer for a job that isn't there and one of a kind the person may not see. */
async function visibleJob(c: Context<AppEnv>, id: number): Promise<Job> {
  const job = await c.var.deps.stores.jobs.get(id);
  if (!job || !visibleKinds(c).includes(job.kind)) throw new NotFoundError(`No job ${String(id)}`);
  return job;
}

/**
 * Background jobs (domain/jobs.ts), started by the routes whose work they do: booklet imports, Attach PDF and the land
 * outlines' fetch and check.
 *
 * GET /api/admin/jobs             the latest jobs, newest first
 * GET /api/admin/jobs/:id         how one is going, and its result once it has ended
 * GET /api/admin/jobs/:id/rows    a finished import's rows, `format` = xlsx | csv (default xlsx)
 */
export const adminJobRoutes = new Hono<AppEnv>()
  .get('/', allowJobs, async (c) => {
    const list: JobList = { jobs: await c.var.deps.stores.jobs.list(visibleKinds(c), JOB_LIST_LIMIT) };
    return c.json(list);
  })
  .get('/:id', allowJobs, zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    return c.json(await visibleJob(c, c.req.valid('param').id));
  })
  .get(
    '/:id/rows',
    allowJobs,
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', JobRowsQuerySchema, rejectInvalid),
    async (c) => {
      const job = await visibleJob(c, c.req.valid('param').id);
      const { format } = c.req.valid('query');
      const rows = await jobsOf(c).rows(job, format);
      const filename = `${outputBaseName(job.fileName ?? '')}-output.${format}`;
      return c.body(rows, 200, {
        'Content-Type': CONTENT_TYPES[format],
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
    },
  );

/** "2026-2027 Regs.pdf" → "2026-2027 Regs"; strips characters unsafe in a header value. */
function outputBaseName(uploadName: string): string {
  const base = uploadName
    .replace(/\.pdf$/i, '')
    .replace(/["\\]|[^\x20-\x7e]/g, '')
    .trim();
  return base === '' ? 'hunting-seasons' : base;
}

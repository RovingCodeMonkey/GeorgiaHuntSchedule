import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import { SERVER_RESTARTED, isUnfinished, type Job } from '../../../src/domain/jobs.js';
import type { PublishedLandShapes } from '../../../src/domain/land-outlines.js';
import type { Stores } from '../../../src/domain/stores.js';
import { folderJobFiles, jobFilesDir, type JobFiles } from '../../../src/infra/data/job-files.js';
import { createStores } from '../../../src/infra/db/index.js';
import { JobThread, startJobWorker, type JobThreadOptions } from '../../../src/infra/workers/job-thread.js';
import type { JobWorkerConfig } from '../../../src/infra/workers/job-worker.js';
import { createLogger } from '../../../src/lib/logger.js';
import { StaffJobs } from '../../../src/services/jobs.js';
import { outlineBuildOf } from '../../../src/services/land-outlines.js';
import { miniBooklet, sha256Of } from '../../helpers/booklet-pdf.js';
import { resultOf } from '../../helpers/jobs.js';
import { listAll } from '../../helpers/stores.js';

const actor = { userId: 'u1', label: 'staff@example.org', requestId: null };
const importOptions = {
  options: { triageMode: 'heuristic' as const, useLlm: false, pagesPerChunk: 1, concurrency: 1, seasonStartYear: 2026 },
  force: true,
};
/** Failures are what these tests are about: they would only fill the output. */
const quiet = { ...createLogger('error'), warn: () => undefined, error: () => undefined };

describe('JobThread', { timeout: 60_000 }, () => {
  let dir: string;
  let stores: Stores;
  let config: JobWorkerConfig;
  let files: JobFiles;
  let running: StaffJobs[];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ga-job-thread-'));
    const { databaseUrl, backup, llm, sourceArchiveDir, sourceBucket } = loadConfig({
      LLM_PROVIDER: 'none',
      DATABASE_URL: `sqlite:${join(dir, 'hunts.db')}`,
      BACKUP_DIR: join(dir, 'backups'),
      SOURCE_ARCHIVE_DIR: join(dir, 'archive'),
    });
    config = { databaseUrl, backup, llm, logLevel: 'error', sourceArchiveDir, sourceBucket };
    stores = createStores(databaseUrl, backup);
    files = folderJobFiles(jobFilesDir(config));
    running = [];
  });
  afterEach(async () => {
    for (const jobs of running) await jobs.close();
    await stores.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  const staffJobs = (options: Partial<JobThreadOptions> = {}): StaffJobs => {
    const jobs = new StaffJobs({
      stores,
      runner: new JobThread({ config, logger: quiet, ...options }),
      files,
      logger: quiet,
    });
    running.push(jobs);
    return jobs;
  };
  const start = async (jobs: StaffJobs, bytes?: Uint8Array): Promise<Job> =>
    jobs.importBooklet({ fileName: 'regs.pdf', bytes: bytes ?? (await miniBooklet()), actor }, importOptions);
  const ended = async (jobs: StaffJobs, { id }: Job): Promise<Job> => {
    await jobs.idle();
    const job = await stores.jobs.get(id);
    if (!job) throw new Error('the job is gone');
    return job;
  };

  it('imports a booklet in its own thread: hunts, pictures, backup, history and rows', async () => {
    const pdf = await miniBooklet();
    const before = await stores.dataVersion();
    const jobs = staffJobs();
    const job = await ended(jobs, await start(jobs, pdf));
    const result = resultOf(job, 'booklet-import');
    expect(await listAll(stores)).toHaveLength(result.import?.rowsInserted ?? 0);
    expect((await stores.booklet.pages(2026))?.sha256).toBe(sha256Of(pdf));
    expect((await stores.audit.list({ entity: 'import' })).entries[0]).toMatchObject({ actorUserId: 'u1' });
    expect(await readdir(join(dir, 'backups'))).toHaveLength(1);
    expect((await files.rows(job.id, 'csv'))?.byteLength).toBeGreaterThan(100);
    // The server's own connection sees the new data, so its cache is cleared.
    expect(await stores.dataVersion()).not.toBe(before);
  });

  it('keeps answering other requests while a booklet of a real one’s length is imported', async () => {
    const one = await PDFDocument.load(await miniBooklet());
    const many = await PDFDocument.create();
    for (const page of await many.copyPages(one, Array<number>(60).fill(0))) many.addPage(page);
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
    const jobs = staffJobs();
    const { id } = await start(jobs, await many.save());
    const waits: number[] = [];
    const steps = new Set<string>();
    for (;;) {
      const due = performance.now() + 50;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await app.request('/health')).status).toBe(200);
      waits.push(performance.now() - due);
      const job = await stores.jobs.get(id);
      if (job?.progress) steps.add(job.progress.step);
      if (!job || !isUnfinished(job)) break;
    }
    expect((await stores.jobs.get(id))?.status).toBe('done');
    expect([...steps]).toEqual(expect.arrayContaining(['reading', 'drawing']));
    expect(waits.length).toBeGreaterThan(5);
    // Of the answers, 19 in 20: this computer may be busy with other tests, the server's own thread may not.
    expect(waits.sort((a, b) => a - b)[Math.floor(waits.length * 0.95)]).toBeLessThan(100);
  });

  it('builds the land outlines as the server’s own thread would', async () => {
    await stores.publicLands.upsertLands([
      { name: 'Alpha WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    const live: PublishedLandShapes = {
      outlines: [
        {
          source: {
            key: 'ga-dnr-wma',
            name: 'Hunting map',
            url: 'https://example.test/map',
            version: '2026-12-15',
            citation: null,
            fetched_at: '2026-12-15T08:00:00.000Z',
          },
          polygons: [
            {
              name: 'ALPHA WMA',
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [-84.1, 33],
                    [-84, 33],
                    [-84, 33.1],
                    [-84.1, 33.1],
                    [-84.1, 33],
                  ],
                ],
              },
            },
          ],
        },
      ],
      areas: [],
    };
    const jobs = staffJobs();
    const build = await outlineBuildOf(stores, georgiaProfile, live, null, (input) => jobs.buildOutlines(input));
    expect(build).toEqual(await outlineBuildOf(stores, georgiaProfile, live));
    expect(JSON.stringify(build.seed)).toContain('Alpha WMA');
  });

  it('fails only the job when its thread crashes, and runs the next one', async () => {
    let starts = 0;
    const jobs = staffJobs({
      startWorker: (data) => {
        starts += 1;
        if (starts === 1) throw new Error('no threads left');
        if (starts === 2) return new Worker('process.exit(3)', { eval: true });
        return startJobWorker(data);
      },
    });
    for (let i = 0; i < 2; i += 1) {
      const job = await ended(jobs, await start(jobs));
      expect(job).toMatchObject({ status: 'failed', error: 'Something went wrong on the server. Its log says what.' });
    }
    expect((await ended(jobs, await start(jobs))).status).toBe('done');
  });

  it('ends a job that takes too long or too much memory, with nothing of it stored', async () => {
    const endless = (): Worker => new Worker('for (;;) {}', { eval: true });
    const slow = staffJobs({ timeoutMs: 300, startWorker: endless });
    expect((await ended(slow, await start(slow))).error).toMatch(/took too long/);
    let used = 0;
    const big = staffJobs({ memoryBytes: 100, startWorker: endless, memoryUsed: () => (used += 200) });
    expect((await ended(big, await start(big))).error).toMatch(/more memory than the server can spare/);
    // Little of its own, but its container was nearly full.
    const container = vi.spyOn(process, 'constrainedMemory').mockReturnValue(1000);
    let all = 700;
    const full = staffJobs({ startWorker: endless, memoryUsed: () => (all += 20) });
    expect((await ended(full, await start(full))).error).toMatch(/more memory than the server can spare/);
    expect(all).toBeGreaterThanOrEqual(800);
    expect(all).toBeLessThan(900);
    container.mockRestore();
    const heap = staffJobs({
      startWorker: () =>
        new Worker('const all = []; for (let i = 0; ; i += 1) all.push({ text: `row ${i}` });', {
          eval: true,
          resourceLimits: { maxOldGenerationSizeMb: 20 },
        }),
    });
    expect((await ended(heap, await start(heap))).error).toMatch(/more memory than the server can spare/);
    expect(await stores.hunts.listImports()).toEqual([]);
    expect(await readdir(jobFilesDir(config))).toEqual([]);
  });

  it('has no limit for the whole server where there is no container', async () => {
    const container = vi.spyOn(process, 'constrainedMemory').mockReturnValue(0);
    const jobs = staffJobs({ memoryUsed: () => 1e15 });
    expect((await ended(jobs, await start(jobs))).status).toBe('done');
    container.mockRestore();
  });

  it('leaves neither a lock nor half an import when a thread is ended while it stores', async () => {
    const sqlite = createRequire(import.meta.url).resolve('better-sqlite3');
    const jobs = staffJobs({
      startWorker: ({ config: { databaseUrl } }) =>
        new Worker(
          `const { workerData } = require('node:worker_threads');
           const db = new (require(workerData.sqlite))(workerData.path);
           db.exec('BEGIN IMMEDIATE');
           db.exec("UPDATE jobs SET error = 'half'");
           db.exec('CREATE TABLE half (id INTEGER)');
           for (;;) {}`,
          { eval: true, workerData: { sqlite, path: databaseUrl.slice('sqlite:'.length) } },
        ),
      timeoutMs: 3_000,
    });
    const job = await ended(jobs, await start(jobs));
    expect(job).toMatchObject({ status: 'failed' });
    expect(job.error).toMatch(/took too long/);
    const next = staffJobs();
    expect((await ended(next, await start(next))).status).toBe('done');
  });

  it('ends the running job when the server stops, and says so', async () => {
    const jobs = staffJobs({ startWorker: () => new Worker('for (;;) {}', { eval: true }) });
    const job = await start(jobs);
    await vi.waitFor(async () => {
      expect((await stores.jobs.get(job.id))?.status).toBe('running');
    });
    await jobs.close();
    expect(await stores.jobs.get(job.id)).toMatchObject({ status: 'failed', error: SERVER_RESTARTED });
  });
});

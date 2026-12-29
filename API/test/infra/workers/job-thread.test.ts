import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import { ConflictError, JobStoppedError, PdfError } from '../../../src/domain/errors.js';
import { SERVER_RESTARTED, isUnfinished, type Job } from '../../../src/domain/jobs.js';
import { MAX_SOURCE_UPLOAD_BYTES } from '../../../src/domain/data-sources.js';
import type { PublishedLandShapes } from '../../../src/domain/land-outlines.js';
import type { Stores } from '../../../src/domain/stores.js';
import { folderJobFiles, jobFilesDir, type JobFiles } from '../../../src/infra/data/job-files.js';
import { createStores } from '../../../src/infra/db/index.js';
import { PdfSource } from '../../../src/infra/pdf/pdf-source.js';
import {
  JobThread,
  PDF_TEXT_TIMEOUT_MS,
  startJobWorker,
  type JobThreadOptions,
} from '../../../src/infra/workers/job-thread.js';
import type { JobWorkerConfig } from '../../../src/infra/workers/job-worker.js';
import { createLogger } from '../../../src/lib/logger.js';
import { PDF_TEXT_LIMITS } from '../../../src/services/job-tasks.js';
import { StaffJobs } from '../../../src/services/jobs.js';
import { outlineBuildOf } from '../../../src/services/land-outlines.js';
import { summaryPdf } from '../../helpers/bear-pdf.js';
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
const endless = (): Worker => new Worker('for (;;) {}', { eval: true });

/** One page that writes a word this many times: a small file, as the repeats are compressed. */
async function wordyPdf(words: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const font = page.node.newFontDictionary('F', (await doc.embedFont(StandardFonts.Helvetica)).ref);
  const ops = `BT ${font.toString()} 8 Tf ${'1 0 0 1 9 9 Tm (word) Tj 1 0 0 1 9 700 Tm (word) Tj '.repeat(words / 2)}ET`;
  page.node.addContentStream(doc.context.register(doc.context.flateStream(ops)));
  return doc.save();
}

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

  /** Asks `GET /health` for as long as something goes on: the server's own thread must be free for it. */
  const keepsAnswering = async (goesOn: () => Promise<boolean>): Promise<void> => {
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
    const waits: number[] = [];
    do {
      const due = performance.now() + 50;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await app.request('/health')).status).toBe(200);
      waits.push(performance.now() - due);
    } while (await goesOn());
    expect(waits.length).toBeGreaterThan(5);
    // Of the answers, 19 in 20: this computer may be busy with other tests, the server's own thread may not.
    expect(waits.sort((a, b) => a - b)[Math.floor(waits.length * 0.95)]).toBeLessThan(100);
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
    const jobs = staffJobs();
    const { id } = await start(jobs, await many.save());
    const steps = new Set<string>();
    await keepsAnswering(async () => {
      const job = await stores.jobs.get(id);
      if (job?.progress) steps.add(job.progress.step);
      return job !== null && isUnfinished(job);
    });
    expect((await stores.jobs.get(id))?.status).toBe('done');
    expect([...steps]).toEqual(expect.arrayContaining(['reading', 'drawing']));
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
    const jobs = staffJobs({ startWorker: endless });
    const job = await start(jobs);
    await vi.waitFor(async () => {
      expect((await stores.jobs.get(job.id))?.status).toBe('running');
    });
    await jobs.close();
    expect(await stores.jobs.get(job.id)).toMatchObject({ status: 'failed', error: SERVER_RESTARTED });
  });

  describe('a PDF someone waits for', () => {
    it('is read as here, without a database', async () => {
      const pdf = await summaryPdf();
      const read = await staffJobs({ config: { ...config, databaseUrl: 'sqlite:Z:/none/hunts.db' } }).readPdf(pdf);
      expect(read).toEqual(await (await PdfSource.load(pdf)).pages());
    });

    it('is refused before a thread starts when it is no PDF, and as a bad file when it can’t be read', async () => {
      const words = new TextEncoder();
      const none = staffJobs({ startWorker: () => expect.fail('a thread was started') });
      await expect(none.readPdf(words.encode('hello'))).rejects.toThrow(PdfError);
      await expect(staffJobs().readPdf(words.encode('%PDF-1.7 and nothing else'))).rejects.toThrow(PdfError);
    });

    it('is refused with more text than the server’s own thread should take over', async () => {
      const jobs = staffJobs();
      expect((await jobs.readPdf(await wordyPdf(100)))[0]?.items).toHaveLength(100);
      const reading = jobs.readPdf(await wordyPdf(PDF_TEXT_LIMITS.items + 2));
      await expect(reading).rejects.toThrow(PdfError);
      await expect(reading).rejects.toThrow('far more pages or text than expected');
    });

    it('never stops the other answers, however slow it was made', async () => {
      const pdf = await wordyPdf(4_000_000);
      expect(pdf.byteLength).toBeLessThan(MAX_SOURCE_UPLOAD_BYTES);
      let ended = false;
      const reading = staffJobs({ timeoutMs: 5_000 })
        .readPdf(pdf)
        .catch((error: unknown) => error)
        .finally(() => (ended = true));
      await keepsAnswering(() => Promise.resolve(!ended));
      expect(await reading).toBeInstanceOf(JobStoppedError);
    });

    it('has 30 seconds, not a booklet’s 30 minutes', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        let ended = false;
        const reading = staffJobs({ startWorker: endless })
          .readPdf(await summaryPdf())
          .finally(() => (ended = true));
        const refused = expect(reading).rejects.toThrow(/took too long/);
        await vi.advanceTimersByTimeAsync(PDF_TEXT_TIMEOUT_MS - 1);
        expect(ended).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await refused;
      } finally {
        vi.useRealTimers();
      }
    });

    it('is refused while a booklet is imported, and a booklet waits for it', async () => {
      const pdf = await summaryPdf();
      const jobs = staffJobs();
      const job = await start(jobs);
      await vi.waitFor(() => expect(jobs.readPdf(pdf)).rejects.toThrow(ConflictError), { interval: 5, timeout: 5_000 });
      expect((await ended(jobs, job)).status).toBe('done');
      const reading = jobs.readPdf(pdf);
      const next = await start(jobs);
      expect(await reading).toHaveLength(2);
      expect((await ended(jobs, next)).status).toBe('done');
    });
  });
});

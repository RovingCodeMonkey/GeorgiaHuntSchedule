import { readdir } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB_KEEP_DAYS, SERVER_RESTARTED, jobErrorText } from '../../src/domain/jobs.js';
import { ConfigError, NotFoundError } from '../../src/domain/errors.js';
import type { Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { progressWriter, type JobTaskRunner } from '../../src/services/job-tasks.js';
import { StaffJobs } from '../../src/services/jobs.js';
import { bookletPdf, importedFrom, miniBooklet } from '../helpers/booklet-pdf.js';
import { testJobs, type TestJobs } from '../helpers/jobs.js';
import { listAll, memoryStores } from '../helpers/stores.js';

const actor = { userId: 'u1', label: 'staff@example.org', requestId: null };
const importOptions = (seasonStartYear?: number) => ({
  options: { triageMode: 'heuristic' as const, useLlm: false, pagesPerChunk: 1, concurrency: 1, seasonStartYear },
  force: true,
});

describe('StaffJobs', () => {
  let stores: Stores;
  let test: TestJobs;
  beforeEach(async () => {
    stores = memoryStores();
    test = await testJobs(stores);
  });
  afterEach(async () => {
    test.tasks.release();
    await test.jobs.idle();
    await stores.close();
    await test.remove();
  });
  const upload = async () => ({ fileName: 'regs.pdf', bytes: await miniBooklet(), actor });

  it('runs jobs one at a time, in the order they were started', async () => {
    test.tasks.hold();
    const first = await test.jobs.importBooklet(await upload(), importOptions(2026));
    const second = await test.jobs.importBooklet(await upload(), importOptions(2025));
    await vi.waitFor(async () => {
      expect((await stores.jobs.get(first.id))?.status).toBe('running');
    });
    expect((await stores.jobs.get(second.id))?.status).toBe('queued');
    test.tasks.release();
    await test.jobs.idle();
    expect(test.tasks.ran.map((t) => 'jobId' in t && t.jobId)).toEqual([first.id, second.id]);
  });

  it('fails what an earlier run of the server left, and deletes its files', async () => {
    test.tasks.hold();
    const running = await test.jobs.importBooklet(await upload(), importOptions(2026));
    const waiting = await test.jobs.importBooklet(await upload(), importOptions(2025));
    await vi.waitFor(async () => {
      expect((await stores.jobs.get(running.id))?.status).toBe('running');
    });

    const restarted = new StaffJobs({
      stores,
      runner: test.tasks,
      files: test.files,
      logger: createLogger('error'),
    });
    await restarted.recover();
    for (const { id } of [running, waiting]) {
      expect(await stores.jobs.get(id)).toMatchObject({ status: 'failed', error: SERVER_RESTARTED });
    }
    expect(await readdir(test.dir)).toEqual([]);
    // No year is blocked by them.
    test.tasks.release();
    const again = await restarted.importBooklet(await upload(), importOptions(2026));
    await restarted.idle();
    expect((await stores.jobs.get(again.id))?.status).toBe('done');
  });

  it('stores nothing of an import whose job was ended meanwhile', async () => {
    test.tasks.hold();
    const { id } = await test.jobs.importBooklet(await upload(), importOptions(2026));
    await vi.waitFor(async () => {
      expect((await stores.jobs.get(id))?.status).toBe('running');
    });
    await stores.jobs.failUnfinished(SERVER_RESTARTED);
    test.tasks.release();
    await test.jobs.idle();
    expect(await stores.jobs.get(id)).toMatchObject({ status: 'failed', error: SERVER_RESTARTED });
    expect(await listAll(stores)).toEqual([]);
    expect(await stores.hunts.listImports()).toEqual([]);
    expect((await stores.audit.list({ entity: 'import' })).total).toBe(0);
  });

  it('starts none of those waiting once the server stops', async () => {
    const closing: JobTaskRunner = {
      run: () => new Promise(() => undefined),
      runNow: () => new Promise(() => undefined),
      close: () => Promise.resolve(),
    };
    const jobs = new StaffJobs({ stores, runner: closing, files: test.files, logger: createLogger('error') });
    const running = await jobs.importBooklet(await upload(), importOptions(2026));
    const waiting = await jobs.importBooklet(await upload(), importOptions(2025));
    await jobs.close();
    for (const { id } of [running, waiting]) {
      expect(await stores.jobs.get(id)).toMatchObject({ status: 'failed', error: SERVER_RESTARTED });
    }
  });

  it('keeps a finished import’s rows as long as the job, and sweeps files that belong to none', async () => {
    const { id } = await test.jobs.importBooklet(await upload(), importOptions(2026));
    await test.jobs.idle();
    await test.files.saveUpload(id, new Uint8Array(1)); // a crash between the job's end and the deletion
    await test.files.saveUpload(99, new Uint8Array(1));
    expect(await test.jobs.cleanUp(new Date())).toEqual({ jobs: 0, files: 1 });
    expect((await readdir(test.dir)).sort()).toEqual([`job-${String(id)}-rows.csv`, `job-${String(id)}-rows.xlsx`]);

    const later = new Date(Date.now() + (JOB_KEEP_DAYS + 1) * 24 * 60 * 60_000);
    expect(await test.jobs.cleanUp(later)).toEqual({ jobs: 1, files: 1 });
    expect(await readdir(test.dir)).toEqual([]);
  });

  it('refuses pictures from another PDF than the year’s own, or on a server that keeps none', async () => {
    const pdf = await bookletPdf();
    await importedFrom(stores, 2026, pdf);
    const other = { fileName: 'other.pdf', bytes: await bookletPdf('ANOTHER'), actor };
    await expect(test.jobs.drawPictures(2026, other)).rejects.toThrow(/2026/);
    expect(await stores.jobs.unfinished()).toBe(0);
    // Without an archive the task fails, in words that say nothing of the server.
    const { id } = await test.jobs.drawPictures(2026, { ...other, bytes: pdf });
    expect((await test.ended(id)).error).toBe(jobErrorText(new Error('unexpected')));
  });
});

describe('jobErrorText', () => {
  it('passes on the words of our own errors, and nothing of any other', () => {
    expect(jobErrorText(new NotFoundError('No such land'))).toBe('No such land');
    for (const err of [new Error('ENOENT: /app/data/x.pdf'), new ConfigError('GEMINI_API_KEY=abc is wrong'), 'text']) {
      expect(jobErrorText(err)).toBe('Something went wrong on the server. Its log says what.');
    }
  });
});

describe('progressWriter', () => {
  it('writes every new step at once and its pages about once a second, whatever the database says', async () => {
    const progress = vi.fn(() => Promise.reject(new Error('busy')));
    let now = 0;
    const write = progressWriter({ jobs: { progress } } as unknown as Stores, 7, () => now);
    for (let page = 1; page <= 30; page += 1) {
      write({ step: 'reading', done: page, total: 30 });
      now += 100;
    }
    write({ step: 'finding', done: null, total: null });
    await Promise.resolve();
    expect(progress.mock.calls).toEqual([
      [7, { step: 'reading', done: 1, total: 30 }],
      [7, { step: 'reading', done: 11, total: 30 }],
      [7, { step: 'reading', done: 21, total: 30 }],
      [7, { step: 'finding', done: null, total: null }],
    ]);
  });
});

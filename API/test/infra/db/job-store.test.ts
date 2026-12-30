import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, RateLimitedError } from '../../../src/domain/errors.js';
import { JOB_KINDS, UNKNOWN_YEAR, type JobKind, type NewJob } from '../../../src/domain/jobs.js';
import type { JobStore, Stores } from '../../../src/domain/stores.js';
import { createStores } from '../../../src/infra/db/index.js';
import { memoryStores } from '../../helpers/stores.js';

const job = (key: string, kind: JobKind = 'booklet-import'): NewJob => ({
  kind,
  key,
  fileName: 'regs.pdf',
  createdBy: 'u1',
});
const pictures = { season: 2026, drawn: 2, failed: [], skipped: false };

describe('SqliteJobStore', () => {
  let stores: Stores;
  let jobs: JobStore;
  beforeEach(() => {
    stores = memoryStores();
    jobs = stores.jobs;
  });
  afterEach(() => stores.close());

  it('takes a job from waiting to done, keeping its progress and result', async () => {
    const { id } = await jobs.create(job('2026', 'booklet-pictures'));
    expect(await jobs.unfinished()).toBe(1);
    expect(await jobs.start(id)).toBe(true);
    expect(await jobs.start(id)).toBe(false);
    await jobs.progress(id, { step: 'drawing', done: 1, total: 2 });
    await jobs.finish(id, 'booklet-pictures', pictures);
    expect(await jobs.get(id)).toMatchObject({
      status: 'done',
      progress: { step: 'drawing', done: 1, total: 2 },
      result: pictures,
      error: null,
    });
    expect(await jobs.unfinished()).toBe(0);
    // Ended is ended.
    await jobs.progress(id, { step: 'storing', done: null, total: null });
    expect((await jobs.get(id))?.progress?.step).toBe('drawing');
    expect(await jobs.fail(id, 'too late')).toBe(false);
    await expect(jobs.finish(id, 'booklet-pictures', pictures)).rejects.toBeInstanceOf(ConflictError);
  });

  it('takes one unfinished job of a kind and key, and names it to the next', async () => {
    const first = await jobs.create(job('2026'));
    await expect(jobs.create(job('2026'))).rejects.toThrow(
      `Working on the 2026–2027 booklet is under way already (job ${String(first.id)}). Wait until it is finished.`,
    );
    await jobs.create(job('2025'));
    await jobs.create(job('2026', 'booklet-pictures'));
    await jobs.fail(first.id, 'no good');
    await expect(jobs.create(job('2026'))).resolves.toMatchObject({ status: 'queued' });
  });

  it('treats an import whose year isn’t known yet as every year’s', async () => {
    const first = await jobs.create(job(UNKNOWN_YEAR));
    await expect(jobs.create(job('2026'))).rejects.toThrow(/whose hunt year isn’t known yet/);
    await jobs.setKey(first.id, '2026');
    await expect(jobs.create(job(UNKNOWN_YEAR))).rejects.toBeInstanceOf(ConflictError);
    await expect(jobs.create(job('2025'))).resolves.toMatchObject({ key: '2025' });
  });

  it('takes no more than may wait', async () => {
    for (const year of ['2021', '2022', '2023', '2024']) await jobs.create(job(year));
    await expect(jobs.create(job('2025'))).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('lists the asked kinds, newest first', async () => {
    for (const [i, kind] of JOB_KINDS.entries()) await jobs.create(job(String(2020 + i), kind));
    expect((await jobs.list(['booklet-import', 'land-outlines'], 10)).map((j) => j.id)).toEqual([3, 1]);
    expect((await jobs.list(JOB_KINDS, 2)).map((j) => j.id)).toEqual([3, 2]);
    expect(await jobs.list([], 10)).toEqual([]);
  });

  it('fails what a stopped server left, waiting or running, and deletes old jobs but no unfinished one', async () => {
    const running = await jobs.create(job('2026'));
    await jobs.start(running.id);
    const waiting = await jobs.create(job('2025'));
    expect(await jobs.failUnfinished('restarted')).toBe(2);
    expect(await jobs.get(running.id)).toMatchObject({ status: 'failed', error: 'restarted' });
    expect(await jobs.get(waiting.id)).toMatchObject({ status: 'failed', error: 'restarted' });
    await jobs.create(job('2026'));
    expect(await jobs.prune('2000-01-01T00:00:00.000Z')).toBe(0);
    expect(await jobs.prune('2999-01-01T00:00:00.000Z')).toBe(2);
    expect((await jobs.list(JOB_KINDS, 10)).map((j) => j.id)).toEqual([3]);
  });
});

describe('Stores.atomically', () => {
  let dir: string;
  let stores: Stores;
  let other: Database.Database;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ga-atomic-'));
    const path = join(dir, 'hunts.db');
    stores = createStores(`sqlite:${path}`);
    other = new Database(path);
    other.pragma('busy_timeout = 20');
  });
  afterEach(async () => {
    other.close();
    await stores.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const count = (): unknown => other.prepare('SELECT count(*) AS n FROM jobs').get();

  it('stores all of the work or none of it, the stores’ own transactions included', async () => {
    await expect(
      stores.atomically(async () => {
        await stores.jobs.create(job('2026'));
        throw new Error('halfway');
      }),
    ).rejects.toThrow('halfway');
    expect(count()).toEqual({ n: 0 });
    await stores.atomically(() => stores.jobs.create(job('2026')));
    expect(count()).toEqual({ n: 1 });
  });

  it('holds back other connections’ writes until it is through, and never their reads', async () => {
    await stores.atomically(async () => {
      await stores.jobs.create(job('2026'));
      expect(count()).toEqual({ n: 0 });
      expect(() => other.exec('DELETE FROM jobs')).toThrow(/locked/);
    });
    expect(() => other.exec('DELETE FROM jobs')).not.toThrow();
  });
});

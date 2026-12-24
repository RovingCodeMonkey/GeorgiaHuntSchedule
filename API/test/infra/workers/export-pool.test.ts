import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Worker } from 'node:worker_threads';
import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import type { HuntAntlers } from '../../../src/domain/antlers.js';
import { RateLimitedError } from '../../../src/domain/errors.js';
import type { HuntExportJob } from '../../../src/domain/hunt-export.js';
import type { StoredHunt, Stores } from '../../../src/domain/stores.js';
import {
  EXPORT_QUEUE_LENGTH,
  EXPORTS_PER_VISITOR,
  ExportPool,
  startExportWorker,
  type ExportPoolOptions,
} from '../../../src/infra/workers/export-pool.js';
import { createLogger } from '../../../src/lib/logger.js';
import { buildHuntExport } from '../../../src/services/hunt-export.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { listAll, memoryStores } from '../../helpers/stores.js';

const pools: ExportPool[] = [];
const pool = (options: Partial<ExportPoolOptions> = {}): ExportPool => {
  const created = new ExportPool({ workers: 1, ...options });
  pools.push(created);
  return created;
};
afterEach(async () => {
  await Promise.all(pools.splice(0).map((p) => p.close()));
});

const antlers: HuntAntlers = {
  score_eighths: 1300,
  kind: 'scored',
  non_typical: true,
  method: null,
  source: 'list',
  county: { county: 'Bibb', score_eighths: 1400, non_typical: false, method: null, source: 'list' },
};

/** The fixture's hunts repeated, each row with its own id and a long text, as a real season has. */
async function manyHunts(count: number, stores: Stores = memoryStores()): Promise<StoredHunt[]> {
  await seedHunts(stores);
  const hunts = await listAll(stores);
  return Array.from({ length: count }, (_, i) => {
    const hunt = hunts[i % hunts.length];
    if (!hunt) throw new Error('no fixture hunts');
    return { ...hunt, id: i + 1, distanceMiles: i / 8, source_text: `Row ${String(i)} ${'text '.repeat(20)}` };
  });
}

const job = (hunts: readonly StoredHunt[], format: 'csv' | 'xlsx'): HuntExportJob => ({
  format,
  hunts,
  columns: ['distance', 'history', 'antlers', 'rut', 'notices', 'area-page'],
  antlers: new Map([[1, antlers]]),
  ruts: new Map([[1, { parts: [{ peak_start: '11-24', counties: ['Irwin'], low_sample: false }] }]]),
  notices: new Map([[1, ['A notice']]]),
  areaPages: new Map(hunts.flatMap((h) => (h.publicLandId === null ? [] : [[h.publicLandId, 'https://a.example/1']]))),
});

/** Every cell and column width; the file itself also holds the minute it was made. */
async function sheetOf(file: Uint8Array<ArrayBuffer>): Promise<unknown> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.buffer);
  return book.worksheets.map((s) => ({
    name: s.name,
    filter: s.autoFilter,
    widths: s.columns.map((c) => c.width),
    rows: s.getSheetValues(),
  }));
}

/** Builds in one go, as a visitor of its own unless named. */
let visitors = 0;
const build = async (target: ExportPool, j: HuntExportJob, client = `visitor ${String((visitors += 1))}`) =>
  target.reserve({ client }).build(j);

const MAX_PLACES = 1 + EXPORT_QUEUE_LENGTH;

describe('ExportPool', () => {
  it('builds the same files as building them directly', async () => {
    const target = pool();
    const hunts = await manyHunts(2_000);
    const [csv, xlsx] = await Promise.all([build(target, job(hunts, 'csv')), build(target, job(hunts, 'xlsx'))]);
    const direct = await buildHuntExport(job(hunts, 'csv'));
    expect(Buffer.from(csv).equals(direct)).toBe(true);
    expect(Buffer.from(csv).toString()).toContain('162 4/8 non-typical,Scored buck,Bibb: 175 0/8');
    expect(Buffer.from(csv).toString()).toContain('-11-24 to ');
    expect(await sheetOf(xlsx)).toEqual(await sheetOf(await buildHuntExport(job(hunts, 'xlsx'))));
  });

  it('refuses a place while all are taken, searches still running included, then has room again', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const places = Array.from({ length: MAX_PLACES }, (_, i) => target.reserve({ client: `v${String(i)}` }));
    expect(() => target.reserve({ client: 'late' })).toThrow(RateLimitedError);
    places.pop()?.release();
    const late = target.reserve({ client: 'late' });
    expect(await Promise.all([...places, late].map((p) => p.build(csv)))).toHaveLength(MAX_PLACES);
    expect((await build(target, csv)).byteLength).toBeGreaterThan(0);
  });

  it('gives one visitor two places at most, so others can still download', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const own = Array.from({ length: EXPORTS_PER_VISITOR }, () => target.reserve({ client: 'greedy' }));
    expect(() => target.reserve({ client: 'greedy' })).toThrow(/still being prepared/);
    expect((await build(target, csv, 'other')).byteLength).toBeGreaterThan(0);
    await Promise.all(own.map((p) => p.build(csv)));
    expect((await build(target, csv, 'greedy')).byteLength).toBeGreaterThan(0);
  });

  it('rejects a job that fails, and keeps building the ones after it', async () => {
    const target = pool();
    const good = job(await manyHunts(5), 'csv');
    const broken = { ...good, hunts: [null] } as unknown as HuntExportJob;
    const unsendable = { ...good, hunts: [() => null] } as unknown as HuntExportJob;
    const results = await Promise.allSettled([broken, unsendable, good].map((j) => build(target, j)));
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'fulfilled']);
  });

  it('fails only the download when a thread can’t start or crashes', async () => {
    let starts = 0;
    const target = pool({
      startWorker: () => {
        starts += 1;
        if (starts === 1) throw new Error('no threads left');
        return new Worker('process.exit(3)', { eval: true });
      },
    });
    const csv = job(await manyHunts(5), 'csv');
    await expect(build(target, csv)).rejects.toThrow('no threads left');
    const crashes = await Promise.allSettled([build(target, csv), build(target, csv)]);
    expect(crashes.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    // Every place is free again.
    for (let i = 0; i < MAX_PLACES; i += 1) target.reserve({ client: `v${String(i)}` });
  });

  it('gives up a download past its time, running or waiting, and builds the next on a new thread', async () => {
    let hang = true;
    const target = pool({
      timeoutMs: 5_000,
      startWorker: () => {
        if (!hang) return startExportWorker();
        return new Worker("require('node:worker_threads').parentPort.on('message', () => {})", { eval: true });
      },
    });
    const csv = job(await manyHunts(5), 'csv');
    const stuck = Promise.allSettled([build(target, csv), build(target, csv)]);
    hang = false;
    const reasons = (await stuck).map((r) => (r.status === 'rejected' ? (r.reason as Error).message : 'built'));
    expect(reasons[0]).toMatch(/took too long/);
    expect((await build(target, csv)).byteLength).toBeGreaterThan(0);
  });

  it('stops a cancelled download, whether searching, waiting or running', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const controllers = [1, 2, 3].map(() => new AbortController());
    const [running, waiting, searching] = controllers.map((c, i) =>
      target.reserve({ client: `v${String(i)}`, signal: c.signal }),
    );
    const builds = Promise.allSettled([running?.build(csv), waiting?.build(csv)]);
    const patient = build(target, csv);
    for (const c of controllers) c.abort();
    expect((await builds).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(searching?.build(csv)).rejects.toMatchObject({ code: 'EXPORT_STOPPED', cancelled: true });
    expect((await patient).byteLength).toBeGreaterThan(0);
  });

  it('rejects unfinished downloads when closed', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const unfinished = Promise.allSettled([build(target, csv), build(target, csv)]);
    await target.close();
    expect((await unfinished).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(() => target.reserve({ client: 'late' })).toThrow(/restarting/);
  });
});

describe('POST /api/hunts/export through the pool', () => {
  const post = (target: ReturnType<typeof createApp>, format: 'csv' | 'xlsx') =>
    target.request('/api/hunts/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format }),
    });
  const app = (stores: Stores, huntExporter: ExportPool) =>
    createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
      huntExporter,
    });

  it('answers 429 with Retry-After when too many downloads are waiting', async () => {
    const stores = memoryStores();
    await seedHunts(stores);
    const exporter = pool();
    const target = app(stores, exporter);
    expect((await post(target, 'csv')).status).toBe(200);
    const places = Array.from({ length: MAX_PLACES }, (_, i) => exporter.reserve({ client: `v${String(i)}` }));
    const refused = await post(target, 'csv');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('5');
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    for (const place of places) place.release();
    expect((await post(target, 'csv')).status).toBe(200);
  });

  it('keeps answering other requests while a whole season is built as Excel', async () => {
    const stores = memoryStores();
    const hunts = await manyHunts(10_000, stores);
    const target = app(
      {
        ...stores,
        hunts: Object.assign(Object.create(stores.hunts) as Stores['hunts'], {
          searchHunts: () => Promise.resolve({ hunts, total: hunts.length }),
        }),
      },
      pool(),
    );
    const progress = { done: false };
    const download = Promise.resolve(post(target, 'xlsx')).finally(() => {
      progress.done = true;
    });
    // The time from when each /health was due to its answer: a blocked thread shows in it.
    const waits: number[] = [];
    while (!progress.done) {
      const due = performance.now() + 50;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await target.request('/health')).status).toBe(200);
      waits.push(performance.now() - due);
    }
    expect((await download).status).toBe(200);
    // Built in the request, this same file holds the thread for most of a second (measured Dec 2026).
    expect(waits.length).toBeGreaterThan(5);
    expect(Math.max(...waits)).toBeLessThan(200);
  });
});

describe('an export thread’s memory', () => {
  it('has its own limit, also when the server is started with a bigger one', async () => {
    const pool = pathToFileURL(join(import.meta.dirname, '../../../src/infra/workers/export-pool.ts')).href;
    const script = `
      import { getHeapStatistics } from 'node:v8';
      import { startExportWorker } from '${pool}';
      const before = getHeapStatistics().heap_size_limit;
      const worker = startExportWorker();
      await new Promise((resolve) => worker.once('online', resolve));
      const { heap_size_limit: thread } = await worker.getHeapStatistics();
      console.log(JSON.stringify({ thread, before, after: getHeapStatistics().heap_size_limit }));
      await worker.terminate();`;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', script],
      { env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=1024' } },
    );
    const { thread, before, after } = JSON.parse(stdout) as Record<'thread' | 'before' | 'after', number>;
    expect(before).toBeGreaterThan(1024 * 2 ** 20);
    expect(after).toBe(before);
    // 384 MB, and what V8 adds for young objects.
    expect(thread).toBeLessThan(700 * 2 ** 20);
  });
});

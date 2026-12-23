import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import { georgiaProfile } from '../../../src/config/profiles/georgia.js';
import type { HuntAntlers } from '../../../src/domain/antlers.js';
import { RateLimitedError } from '../../../src/domain/errors.js';
import type { HuntExportJob } from '../../../src/domain/hunt-export.js';
import type { StoredHunt, Stores } from '../../../src/domain/stores.js';
import { EXPORT_QUEUE_LENGTH, ExportPool, type ExportPoolOptions } from '../../../src/infra/workers/export-pool.js';
import { createLogger } from '../../../src/lib/logger.js';
import { buildHuntExport } from '../../../src/services/hunt-export.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { listAll, memoryStores } from '../../helpers/stores.js';

const pools: ExportPool[] = [];
const pool = (options: Partial<ExportPoolOptions> = {}): ExportPool => {
  const created = new ExportPool({ workers: 1, timeoutMs: 30_000, ...options });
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
  columns: ['distance', 'history', 'antlers'],
  antlers: new Map([[1, antlers]]),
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

describe('ExportPool', () => {
  it('builds the same files as building them directly', async () => {
    const target = pool();
    const hunts = await manyHunts(2_000);
    const [csv, xlsx] = await Promise.all([target.build(job(hunts, 'csv')), target.build(job(hunts, 'xlsx'))]);
    const direct = await buildHuntExport(job(hunts, 'csv'));
    expect(Buffer.from(csv).equals(direct)).toBe(true);
    expect(Buffer.from(csv).toString()).toContain('162 4/8 non-typical,Scored buck,Bibb: 175 0/8');
    expect(await sheetOf(xlsx)).toEqual(await sheetOf(await buildHuntExport(job(hunts, 'xlsx'))));
  });

  it('refuses a job while every thread is busy and the queue is full, then takes jobs again', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const accepted = Array.from({ length: 1 + EXPORT_QUEUE_LENGTH }, () => target.build(csv));
    expect(() => {
      target.checkRoom();
    }).toThrow(RateLimitedError);
    await expect(target.build(csv)).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 5 });
    expect(await Promise.all(accepted)).toHaveLength(1 + EXPORT_QUEUE_LENGTH);
    expect((await target.build(csv)).byteLength).toBeGreaterThan(0);
  });

  it('rejects a job that fails, and keeps building the ones after it', async () => {
    const target = pool();
    const good = job(await manyHunts(5), 'csv');
    const broken = { ...good, hunts: [null] } as unknown as HuntExportJob;
    const unsendable = { ...good, hunts: [() => null] } as unknown as HuntExportJob;
    const results = await Promise.allSettled([broken, unsendable, good].map((j) => target.build(j)));
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'fulfilled']);
  });

  it('gives up on a job past its time, whether running or waiting, and starts a new thread', async () => {
    const target = pool({ timeoutMs: 1_500 });
    const slow = job(await manyHunts(40_000), 'xlsx');
    const quick = job(await manyHunts(5), 'csv');
    const results = await Promise.allSettled([target.build(slow), target.build(quick)]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    const patient = pool();
    expect((await patient.build(quick)).byteLength).toBeGreaterThan(0);
    target.checkRoom();
  });

  it('rejects unfinished jobs when closed', async () => {
    const target = pool();
    const csv = job(await manyHunts(5), 'csv');
    const waiting = Promise.allSettled([target.build(csv), target.build(csv)]);
    await target.close();
    expect((await waiting).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await expect(target.build(csv)).rejects.toThrow('closed');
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
    const csv = job(await manyHunts(5, stores), 'csv');
    const exporter = pool();
    const target = app(stores, exporter);
    expect((await post(target, 'csv')).status).toBe(200);
    const running = Array.from({ length: 1 + EXPORT_QUEUE_LENGTH }, () => exporter.build(csv));
    const refused = await post(target, 'csv');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('5');
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    await Promise.all(running);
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

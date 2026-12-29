import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { Job } from '../../src/domain/jobs.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { createLogger } from '../../src/lib/logger.js';
import { VERIFICATION_FAILED } from '../../src/services/job-tasks.js';
import { authApp, signedInUser } from '../helpers/auth.js';
import { miniBooklet } from '../helpers/booklet-pdf.js';
import { resultOf, testJobs, type TestJobs } from '../helpers/jobs.js';
import { listAll, memoryStores } from '../helpers/stores.js';

let running: TestJobs[] = [];
afterEach(async () => {
  for (const jobs of running) await jobs.remove();
  running = [];
});

/**
 * The app with sign-in on and every request made by a signed-in admin with MFA (import is a
 * staff endpoint).
 */
async function testApp(env: Record<string, string> = {}) {
  const database = openDatabase('sqlite::memory:');
  const jobs = await testJobs(database.stores);
  running.push(jobs);
  const ctx = authApp(env, { jobs: jobs.jobs }, database);
  const { cookie } = await signedInUser(ctx, { totp: true });
  const request = (path: string, init: { method?: string; body?: FormData } = {}) =>
    ctx.request(path, { ...init, cookie });
  return {
    stores: ctx.stores,
    request,
    /** Uploads a booklet and waits until its job has ended. */
    imported: async (body: FormData): Promise<Job> => {
      const res = await request('/api/admin/imports', { method: 'POST', body });
      expect(res.status).toBe(202);
      return jobs.ended(((await res.json()) as Job).id);
    },
  };
}

function form(file: Blob, name: string, fields: Record<string, string> = {}): FormData {
  const body = new FormData();
  body.set('file', file, name);
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return body;
}

const booklet = async (fields: Record<string, string> = {}, name = 'regs.pdf'): Promise<FormData> =>
  form(new Blob([await miniBooklet()], { type: 'application/pdf' }), name, { use_llm: 'false', ...fields });

describe('POST /api/admin/imports authorization', () => {
  it('is disabled (404) when sign-in is off', async () => {
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores: memoryStores(),
    });
    const res = await app.request('/api/admin/imports', { method: 'POST', body: await booklet() });
    expect(res.status).toBe(404);
  });

  it('rejects a request without a session with 401 before reading the upload', async () => {
    const res = await authApp().request('/api/admin/imports', { method: 'POST', body: await booklet() });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/admin/imports', () => {
  it('answers at once with the job, before anything of the booklet is read', async () => {
    const app = await testApp();
    const res = await app.request('/api/admin/imports', { method: 'POST', body: await booklet({ force: 'true' }) });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({
      id: 1,
      kind: 'booklet-import',
      status: 'queued',
      fileName: 'regs.pdf',
      result: null,
      error: null,
    });
  });

  it('rejects a request without a file', async () => {
    const res = await (await testApp()).request('/api/admin/imports', { method: 'POST', body: new FormData() });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a non-PDF upload, by its type or by what is in it, without starting a job', async () => {
    const app = await testApp();
    const upload = async (type: string, name: string): Promise<number> =>
      (await app.request('/api/admin/imports', { method: 'POST', body: form(new Blob(['hello'], { type }), name) }))
        .status;
    expect(await upload('text/plain', 'notes.txt')).toBe(400);
    expect(await upload('application/pdf', 'regs.pdf')).toBe(422);
    expect(await app.stores.jobs.unfinished()).toBe(0);
    expect(await app.stores.jobs.get(1)).toBeNull();
  });

  it('rejects uploads over the configured size limit', async () => {
    const app = await testApp({ MAX_UPLOAD_MB: '0.0001' });
    const res = await app.request('/api/admin/imports', { method: 'POST', body: await booklet() });
    expect(res.status).toBe(413);
  });

  it('stores nothing of an unverified booklet unless force=true, and audits accepted imports', async () => {
    const app = await testApp();
    const blocked = await app.imported(await booklet());
    expect(blocked).toMatchObject({ status: 'failed', error: VERIFICATION_FAILED, key: '2026' });
    if (blocked.kind !== 'booklet-import' || !blocked.result) throw new Error('no result');
    expect(blocked.result.import).toBeNull();
    expect(blocked.result.verification.passed).toBe(false);
    expect(blocked.result.verification.checks.some((c) => !c.passed)).toBe(true);
    expect(await listAll(app.stores, { seasonStartYears: [2026] })).toHaveLength(0);
    expect((await app.request(`/api/admin/jobs/${String(blocked.id)}/rows`)).status).toBe(404);

    const forced = await app.imported(await booklet({ force: 'true' }));
    expect(resultOf(forced, 'booklet-import').verification.passed).toBe(false);
    const audit = await app.stores.audit.list({ entity: 'import' });
    expect(audit.total).toBe(1);
    expect(audit.entries[0]?.action).toBe('import.booklet');
    expect(audit.entries[0]?.after).toMatchObject({
      seasonStartYear: 2026,
      sourceFile: 'regs.pdf',
      verificationPassed: false,
      forced: true,
    });
  });

  it('extracts hunts from a booklet (parser only)', async () => {
    const app = await testApp();
    const result = resultOf(await app.imported(await booklet({ force: 'true' })), 'booklet-import');
    expect(result.seasonStartYear).toBe(2026);
    const stored = await listAll(app.stores, { seasonStartYears: [2026] });
    expect(result.records).toBe(stored.length);
    const sample = stored.filter((r) => r.location_name === 'Sample Creek WMA');
    expect(sample.map((r) => [r.animal, r.start_date, r.end_date])).toEqual(
      expect.arrayContaining([
        ['Deer', '2026-09-12', '2026-10-16'],
        ['Deer', '2026-11-09', '2026-11-15'],
        ['Turkey', '2027-04-03', '2027-05-15'],
      ]),
    );
  });

  it('stores the import, and a re-import updates the same rows in place instead of duplicating them', async () => {
    const app = await testApp();
    const first = resultOf(await app.imported(await booklet({ force: 'true' })), 'booklet-import').import;
    expect(first).toMatchObject({ importId: 1, seasonStartYear: 2026, rowsReplaced: 0 });
    const stored = await listAll(app.stores, { seasonStartYears: [2026] });
    expect(stored).toHaveLength(first?.rowsInserted ?? 0);
    expect(stored.some((h) => h.location_name === 'Sample Creek WMA' && h.animal === 'Turkey')).toBe(true);

    const second = resultOf(await app.imported(await booklet({ force: 'true' })), 'booklet-import').import;
    expect(second).toMatchObject({
      importId: 2,
      rowsInserted: 0,
      rowsReplaced: 0,
      rowsUpdated: stored.length,
      rowsKept: 0,
    });
    const again = await listAll(app.stores, { seasonStartYears: [2026] });
    expect(again.map((h) => h.id)).toEqual(stored.map((h) => h.id));
  });

  it('shows one import with its warnings, and 404 for one that isn’t there', async () => {
    const app = await testApp();
    await app.imported(await booklet({ force: 'true' }));
    await app.imported(await booklet({ force: 'true' }));
    const [, first] = await app.stores.hunts.listImports();
    const res = await app.request('/api/admin/imports/1');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(first);
    expect((await app.request('/api/admin/imports/99')).status).toBe(404);
  });

  it('keeps the rows of a finished import as files named after the upload', async () => {
    const app = await testApp();
    const job = await app.imported(await booklet({ force: 'true' }, 'My Regs.pdf'));
    const rows = `/api/admin/jobs/${String(job.id)}/rows`;
    const res = await app.request(rows);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="My Regs-output.xlsx"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // zip container
    const csv = await app.request(`${rows}?format=csv`);
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(await csv.text()).toContain('Sample Creek WMA');
    expect((await app.request(`${rows}?format=docx`)).status).toBe(400);
  });
});

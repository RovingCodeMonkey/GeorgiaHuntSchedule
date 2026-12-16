import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { HuntRecord } from '../../src/domain/hunt.js';
import type { ImportSummary } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser } from '../helpers/auth.js';
import { listAll, memoryStores } from '../helpers/stores.js';

/**
 * The app with sign-in on and every request made by a signed-in admin with MFA (import is a
 * staff endpoint).
 */
async function testApp(env: Record<string, string> = {}) {
  const ctx = authApp(env);
  const { cookie } = await signedInUser(ctx, { totp: true });
  return {
    stores: ctx.stores,
    request: (path: string, init: { method: string; body: FormData }) => ctx.request(path, { ...init, cookie }),
  };
}

/** A one-page "booklet": section header in the running-header band, one area with two hunts. */
async function miniBooklet(): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Real booklets set the "»" bullet as its own glyph run in a separate font.
  const bulletFont = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const page = pdf.addPage([612, 792]);
  const line = (text: string, y: number, font = regular, size = 7, x = 36): void => {
    page.drawText(text, { x, y, size, font });
  };
  line('SPECIFIC WMA REGULATIONS', 770, bold, 14);
  line('2026-2027 Georgia Hunting Seasons & Regulations', 750, regular, 7);
  line('SAMPLE CREEK WMA', 700, bold, 9);
  line('1,000 acres • 555.555.5555', 690);
  line('DEER', 678, bold, 8);
  const hunt = (dates: string, y: number): void => {
    line('»', y, bulletFont, 7, 40);
    line(dates, y, regular, 7, 46);
  };
  hunt('Sept. 12-Oct. 16', 668);
  hunt('Oct. 17-Nov. 1', 658);
  hunt('Nov. 2-8', 648);
  hunt('Nov. 9-15', 638);
  line('TURKEY', 626, bold, 8);
  hunt('Apr. 3-May 15', 616);
  for (let k = 0; k < 40; k++)
    line(`Hunters must follow all general regulations ${String(k)}.`, 590 - k * 9, regular, 7, 320);
  return new Uint8Array(await pdf.save()); // ArrayBuffer-backed copy, as Blob expects
}

function form(file: Blob, name: string, fields: Record<string, string> = {}): FormData {
  const body = new FormData();
  body.set('file', file, name);
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return body;
}

describe('POST /api/admin/imports authorization', () => {
  const body = async () =>
    form(new Blob([await miniBooklet()], { type: 'application/pdf' }), 'regs.pdf', {
      use_llm: 'false',
      force: 'true',
    });

  it('is disabled (404) when sign-in is off', async () => {
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores: memoryStores(),
    });
    const res = await app.request('/api/admin/imports?format=json', { method: 'POST', body: await body() });
    expect(res.status).toBe(404);
  });

  it('rejects a request without a session with 401 before reading the upload', async () => {
    const res = await authApp().request('/api/admin/imports?format=json', { method: 'POST', body: await body() });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('UNAUTHORIZED');
  });

  it('accepts a signed-in admin', async () => {
    const app = await testApp();
    expect((await app.request('/api/admin/imports?format=json', { method: 'POST', body: await body() })).status).toBe(
      200,
    );
  });
});

describe('POST /api/admin/imports', () => {
  it('rejects a request without a file', async () => {
    const res = await (
      await testApp()
    ).request('/api/admin/imports?format=json', { method: 'POST', body: new FormData() });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects a non-PDF upload', async () => {
    const res = await (
      await testApp()
    ).request('/api/admin/imports', {
      method: 'POST',
      body: form(new Blob(['hello'], { type: 'text/plain' }), 'notes.txt'),
    });
    expect(res.status).toBe(400);
  });

  it('rejects an unknown export format', async () => {
    const pdf = await miniBooklet();
    const res = await (
      await testApp()
    ).request('/api/admin/imports?format=docx', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'regs.pdf'),
    });
    expect(res.status).toBe(400);
  });

  it('rejects uploads over the configured size limit', async () => {
    const pdf = await miniBooklet();
    const res = await (
      await testApp({ MAX_UPLOAD_MB: '0.0001' })
    ).request('/api/admin/imports', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'regs.pdf'),
    });
    expect(res.status).toBe(413);
  });

  it('blocks an unverified booklet with 422 unless force=true, and audits accepted imports', async () => {
    const app = await testApp();
    const pdf = await miniBooklet();
    const blocked = await app.request('/api/admin/imports?format=json', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'regs.pdf', { use_llm: 'false' }),
    });
    expect(blocked.status).toBe(422);
    const blockedBody = (await blocked.json()) as {
      error: { code: string };
      verification: { passed: boolean; checks: { name: string; passed: boolean }[] };
    };
    expect(blockedBody.error.code).toBe('VERIFICATION_FAILED');
    expect(blockedBody.verification.passed).toBe(false);
    expect(blockedBody.verification.checks.some((c) => !c.passed)).toBe(true);
    expect(await listAll(app.stores, { seasonStartYears: [2026] })).toHaveLength(0);

    const forced = await app.request('/api/admin/imports?format=json', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'regs.pdf', { use_llm: 'false', force: 'true' }),
    });
    expect(forced.status).toBe(200);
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

  it('extracts hunts from a booklet as JSON (parser only)', async () => {
    const pdf = await miniBooklet();
    const res = await (
      await testApp()
    ).request('/api/admin/imports?format=json', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'regs.pdf', { use_llm: 'false', force: 'true' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { seasonStartYear: number; records: HuntRecord[] };
    expect(body.seasonStartYear).toBe(2026);
    const sample = body.records.filter((r) => r.location_name === 'Sample Creek WMA');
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
    const stores = app.stores;
    const upload = async (): Promise<Response> =>
      app.request('/api/admin/imports?format=json', {
        method: 'POST',
        body: form(new Blob([await miniBooklet()], { type: 'application/pdf' }), 'regs.pdf', {
          use_llm: 'false',
          force: 'true',
        }),
      });

    const first = await upload();
    expect(first.headers.get('x-import-id')).toBe('1');
    const firstBody = (await first.json()) as { import: ImportSummary };
    expect(firstBody.import).toMatchObject({ importId: 1, seasonStartYear: 2026, rowsReplaced: 0 });
    const stored = await listAll(stores, { seasonStartYears: [2026] });
    expect(stored).toHaveLength(firstBody.import.rowsInserted);
    expect(stored.some((h) => h.location_name === 'Sample Creek WMA' && h.animal === 'Turkey')).toBe(true);

    const secondRes = await upload();
    expect(secondRes.headers.get('x-rows-updated')).toBe(String(stored.length));
    const second = (await secondRes.json()) as { import: ImportSummary };
    expect(second.import).toMatchObject({
      importId: 2,
      rowsInserted: 0,
      rowsReplaced: 0,
      rowsUpdated: stored.length,
      rowsKept: 0,
    });
    const again = await listAll(stores, { seasonStartYears: [2026] });
    expect(again.map((h) => h.id)).toEqual(stored.map((h) => h.id));
  });

  it('returns an xlsx attachment named after the upload', async () => {
    const pdf = await miniBooklet();
    const res = await (
      await testApp()
    ).request('/api/admin/imports?format=xlsx', {
      method: 'POST',
      body: form(new Blob([pdf], { type: 'application/pdf' }), 'My Regs.pdf', { use_llm: 'false', force: 'true' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="My Regs-output.xlsx"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // zip container
  });
});

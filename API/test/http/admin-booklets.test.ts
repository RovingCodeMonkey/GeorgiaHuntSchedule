import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { folderSourceArchive } from '../../src/infra/data/source-archive.js';
import { pdfPageRenderer } from '../../src/infra/pdf/page-pictures.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { bookletPdf, importedFrom, miniBooklet, sha256Of } from '../helpers/booklet-pdf.js';

function pdfForm(pdf: Uint8Array, name = 'regs.pdf', fields: Record<string, string> = {}): FormData {
  const body = new FormData();
  body.set('file', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), name);
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return body;
}

describe('/api/admin/booklets', () => {
  let dir: string;
  let ctx: AuthApp;
  let cookie: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ga-booklets-http-'));
    ctx = authApp({}, { sourceArchive: folderSourceArchive(dir), pageRenderer: pdfPageRenderer() });
    cookie = (await signedInUser(ctx, { totp: true })).cookie;
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('lists each hunt year with its page pictures, none until a PDF is attached', async () => {
    const pdf = await bookletPdf();
    await importedFrom(ctx.stores, 2026, pdf, '2026-2027 regs.pdf');
    const res = await ctx.request('/api/admin/booklets', { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      years: [{ season: 2026, pages: 0, file: '2026-2027 regs.pdf' }],
      drawing: true,
    });
  });

  it('404s for a page with no picture stored', async () => {
    const res = await ctx.request('/api/admin/booklets/2026/pages/1', { cookie });
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it("attaches the year's own PDF, refuses another booklet, and serves each page privately cached", async () => {
    const pdf = await bookletPdf();
    await importedFrom(ctx.stores, 2026, pdf);

    const wrong = await ctx.request('/api/admin/booklets/2026/pdf', {
      method: 'POST',
      cookie,
      body: pdfForm(await bookletPdf('ANOTHER')),
    });
    expect(wrong.status).toBe(409);

    const res = await ctx.request('/api/admin/booklets/2026/pdf', { method: 'POST', cookie, body: pdfForm(pdf) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ season: 2026, drawn: 2, failed: [], skipped: false });
    const audit = await ctx.stores.audit.list({ entity: 'booklet', limit: 10, offset: 0 });
    expect(audit.entries[0]).toMatchObject({ action: 'booklet.attach', entityId: '2026' });

    const page = await ctx.request('/api/admin/booklets/2026/pages/2', { cookie });
    expect(page.status).toBe(200);
    expect(page.headers.get('Content-Type')).toBe('image/webp');
    expect(page.headers.get('Cache-Control')).toBe('private, max-age=86400');
    const etag = page.headers.get('ETag') ?? '';
    expect(etag).toBe(`"${sha256Of(pdf).slice(0, 16)}-2"`);
    expect((await page.arrayBuffer()).byteLength).toBeGreaterThan(1000);

    const again = await ctx.request('/api/admin/booklets/2026/pages/2', { cookie, headers: { 'If-None-Match': etag } });
    expect(again.status).toBe(304);
  });

  it('draws the pages of a booklet uploaded on Booklet imports', async () => {
    const pdf = await miniBooklet();
    const res = await ctx.request('/api/admin/imports?format=json', {
      method: 'POST',
      cookie,
      body: pdfForm(pdf, 'regs.pdf', { use_llm: 'false', force: 'true', season_start_year: '2026' }),
    });
    expect(res.status).toBe(200);
    expect((await ctx.stores.booklet.pages(2026))?.sha256).toBe(sha256Of(pdf));

    // The hunt's edit page gets its listing and the size of the printed page it is on.
    const { hunts } = await ctx.stores.hunts.searchHunts({}, { limit: 10 });
    const hunt = hunts.find((h) => h.animal === 'Deer');
    if (!hunt) throw new Error('no deer hunt imported');
    const detail = (await (await ctx.request(`/api/admin/hunts/${String(hunt.id)}`, { cookie })).json()) as {
      booklet: { excerpt: { page_from: number } } | null;
      booklet_pages: unknown;
    };
    expect(detail.booklet?.excerpt.page_from).toBe(1);
    expect(detail.booklet_pages).toEqual({ count: 1, scale: 2, pages: [{ page: 1, width: 1224, height: 1584 }] });
  });

  it('refuses Attach PDF on a server that keeps no pictures', async () => {
    const plain = authApp();
    const staff = (await signedInUser(plain, { totp: true })).cookie;
    const res = await plain.request('/api/admin/booklets/2026/pdf', {
      method: 'POST',
      cookie: staff,
      body: pdfForm(await bookletPdf()),
    });
    expect(res.status).toBe(404);
  });
});

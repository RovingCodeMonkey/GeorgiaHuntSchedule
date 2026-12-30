import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bookletPageKey, bookletPdfKey, type PageRenderer } from '../../src/domain/booklet-pages.js';
import type { SourceArchive } from '../../src/domain/data-sources.js';
import { ConflictError, NotFoundError } from '../../src/domain/errors.js';
import type { Stores } from '../../src/domain/stores.js';
import { folderSourceArchive } from '../../src/infra/data/source-archive.js';
import { pdfPageRenderer } from '../../src/infra/pdf/page-pictures.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  attachBookletPdf,
  bookletPagePicture,
  bookletPageYears,
  drawBookletPages,
  excerptPages,
  pagesOf,
} from '../../src/services/booklet-pages.js';
import { bookletPdf, importedFrom, sha256Of } from '../helpers/booklet-pdf.js';
import { memoryStores } from '../helpers/stores.js';

const logger = createLogger('error');

describe('booklet page pictures', () => {
  let dir: string;
  let stores: Stores;
  let archive: SourceArchive;
  let drawn: number;
  let renderer: PageRenderer;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ga-pages-test-'));
    stores = memoryStores();
    archive = folderSourceArchive(dir);
    drawn = 0;
    const real = pdfPageRenderer();
    // Counts the pages drawn, so a second import of the same file can be shown to draw nothing.
    renderer = {
      drawPages: (pdf, onPage, onError) =>
        real.drawPages(
          pdf,
          async (page, picture, total) => {
            drawn++;
            await onPage(page, picture, total);
          },
          onError,
        ),
    };
  });
  afterEach(async () => {
    await stores.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('draws every page as a WebP at twice the page size, stored beside the PDF', async () => {
    const pdf = await bookletPdf();
    const result = await drawBookletPages({ stores, archive, renderer, logger }, 2026, pdf);
    expect(result).toEqual({ drawn: 2, failed: [], skipped: false });

    const sha = sha256Of(pdf);
    expect(await archive.get(bookletPdfKey(sha))).toEqual(pdf);
    const set = await stores.booklet.pages(2026);
    expect(set?.sha256).toBe(sha);
    expect(set?.pages.map((p) => [p.page, p.width, p.height])).toEqual([
      [1, 1152, 1512],
      [2, 1152, 1512],
    ]);

    const webp = await archive.get(bookletPageKey(sha, 1));
    if (!webp) throw new Error('page 1 not stored');
    expect(new TextDecoder().decode(webp.slice(0, 4))).toBe('RIFF');
    expect(new TextDecoder().decode(webp.slice(8, 12))).toBe('WEBP');
    expect(set?.pages[0]?.bytes).toBe(webp.byteLength);

    // Not blank: the black band (36–76 pt from the top, so 72–152 px) is dark, the margin white.
    const image = await loadImage(Buffer.from(webp));
    const canvas = createCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const [band] = ctx.getImageData(400, 110, 1, 1).data;
    const [margin] = ctx.getImageData(10, 10, 1, 1).data;
    expect(band).toBeLessThan(60);
    expect(margin).toBeGreaterThan(240);
  });

  it('draws nothing for a booklet whose pictures are stored, and replaces them for another', async () => {
    const first = await bookletPdf('FIRST');
    await drawBookletPages({ stores, archive, renderer, logger }, 2026, first);
    expect(drawn).toBe(2);
    expect(await drawBookletPages({ stores, archive, renderer, logger }, 2026, first)).toEqual({
      drawn: 0,
      failed: [],
      skipped: true,
    });
    expect(drawn).toBe(2);

    const second = await bookletPdf('SECOND');
    await drawBookletPages({ stores, archive, renderer, logger }, 2026, second);
    expect(drawn).toBe(4);
    expect((await stores.booklet.pages(2026))?.sha256).toBe(sha256Of(second));
  });

  it('keeps the other pages when one fails to draw', async () => {
    const failing: PageRenderer = {
      drawPages: async (pdf, onPage, onError) => {
        await pdfPageRenderer().drawPages(
          pdf,
          async (page, picture, total) => {
            if (page === 2) onError(page, new Error('bad page'));
            else await onPage(page, picture, total);
          },
          onError,
        );
      },
    };
    const result = await drawBookletPages({ stores, archive, renderer: failing, logger }, 2026, await bookletPdf());
    expect(result).toEqual({ drawn: 1, failed: [2], skipped: false });
    expect((await stores.booklet.pages(2026))?.pages.map((p) => p.page)).toEqual([1]);
  });

  it("attaches only the booklet the year's hunts came from", async () => {
    const pdf = await bookletPdf();
    await expect(attachBookletPdf({ stores, archive, renderer, logger }, 2026, pdf)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await importedFrom(stores, 2026, pdf, '2026-2027 regs.pdf');
    await expect(
      attachBookletPdf({ stores, archive, renderer, logger }, 2026, await bookletPdf('ANOTHER')),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await stores.booklet.pages(2026)).toBeNull();

    const result = await attachBookletPdf({ stores, archive, renderer, logger }, 2026, pdf);
    expect(result).toMatchObject({ drawn: 2, sha256: sha256Of(pdf) });
    expect(await bookletPageYears(stores)).toEqual([{ season: 2026, pages: 2, file: '2026-2027 regs.pdf' }]);
  });

  it('serves a stored page with an ETag naming the booklet and page, and nothing for others', async () => {
    const pdf = await bookletPdf();
    await drawBookletPages({ stores, archive, renderer, logger }, 2026, pdf);
    const picture = await bookletPagePicture(stores, archive, 2026, 2);
    expect(picture?.etag).toBe(`"${sha256Of(pdf).slice(0, 16)}-2"`);
    expect(await bookletPagePicture(stores, archive, 2026, 3)).toBeNull();
    expect(await bookletPagePicture(stores, archive, 2025, 1)).toBeNull();
  });

  it("lists an excerpt's own pages that are stored", async () => {
    await drawBookletPages({ stores, archive, renderer, logger }, 2026, await bookletPdf());
    const body = {
      kind: 'listing' as const,
      name: 'Test WMA',
      location_type: 'WMA' as const,
      lines: [
        {
          kind: 'title' as const,
          text: 'TEST WMA',
          page: 2,
          box: [36, 600, 200, 24] as [number, number, number, number],
        },
        { kind: 'hunt' as const, text: 'Sept. 12', page: 3, box: null },
        { kind: 'hunt' as const, text: 'Copied', page: 1, box: null, copied: true as const },
      ],
    };
    expect(pagesOf(body)).toEqual([2, 3]);
    expect(await excerptPages(stores, 2026, body, 2)).toEqual({
      count: 2,
      scale: 2,
      pages: [{ page: 2, width: 1152, height: 1512 }],
    });
    expect(await excerptPages(stores, 2025, body, 2)).toBeNull();
  });
});

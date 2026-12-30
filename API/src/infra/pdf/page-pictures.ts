/**
 * Draws a PDF's pages as WebP pictures with pdf.js and `@napi-rs/canvas` (prebuilt for Windows, Linux and the
 * Docker image; no install script): the booklet page pictures (`domain/booklet-pages.ts`). One page at a time,
 * each canvas released before the next, so a 100-page booklet takes the memory of one page.
 */
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { BOOKLET_PAGE_QUALITY, BOOKLET_PAGE_SCALE, type PageRenderer } from '../../domain/booklet-pages.js';

/**
 * A page drawn larger than this many pixels is refused, and an image inside one that is larger is left out: a few bytes of
 * PDF can ask for a canvas of gigabytes, outside the heap limit of the job's thread. A booklet page takes 1.7 million.
 */
export const MAX_PAGE_PIXELS = 16_000_000;
export const MAX_IMAGE_PIXELS = 16_000_000;

export function pdfPageRenderer(options: { readonly scale?: number; readonly quality?: number } = {}): PageRenderer {
  const scale = options.scale ?? BOOKLET_PAGE_SCALE;
  const quality = options.quality ?? BOOKLET_PAGE_QUALITY;
  return {
    async drawPages(pdf, onPage, onError) {
      const task = getDocument({ data: pdf.slice(), verbosity: 0, maxImageSize: MAX_IMAGE_PIXELS });
      try {
        const doc = await task.promise;
        for (let n = 1; n <= doc.numPages; n++) {
          let picture: { webp: Uint8Array; width: number; height: number };
          try {
            const page = await doc.getPage(n);
            const viewport = page.getViewport({ scale });
            if (viewport.width * viewport.height > MAX_PAGE_PIXELS) throw new Error('The page is too large to draw');
            const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
            const context = canvas.getContext('2d');
            // PDFs leave the page transparent; the print is on white.
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({
              // pdf.js types these as the DOM's canvas (not in this project's types); `@napi-rs/canvas` has the
              // same drawing API.
              canvas: canvas as never,
              canvasContext: context as never,
              viewport,
            }).promise;
            picture = {
              webp: new Uint8Array(await canvas.encode('webp', quality)),
              width: canvas.width,
              height: canvas.height,
            };
            page.cleanup();
          } catch (err) {
            onError(n, err);
            continue;
          }
          await onPage(n, picture, doc.numPages);
        }
      } finally {
        await task.destroy();
      }
    },
  };
}

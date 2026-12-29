import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocumentSource } from '../../domain/document.js';
import { PdfError } from '../../domain/errors.js';
import type { PageText, TextItem } from '../../domain/text.js';

/**
 * Adapter over an uploaded PDF:
 * - pdf-lib: page count and sub-PDFs of selected pages (for multimodal LLM calls);
 * - pdf.js: positioned text items per page (for the deterministic parser).
 * All page numbers are 1-based PDF page indices.
 */
export class PdfSource implements DocumentSource {
  private textCache: readonly PageText[] | null = null;

  private constructor(
    private readonly doc: PDFDocument,
    private readonly bytes: Uint8Array,
  ) {}

  static async load(bytes: Uint8Array): Promise<PdfSource> {
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      return new PdfSource(doc, bytes);
    } catch (err) {
      throw new PdfError('Uploaded file is not a readable PDF', { cause: err });
    }
  }

  get pageCount(): number {
    return this.doc.getPageCount();
  }

  /** Builds a standalone PDF containing only the given pages, in the given order. */
  async subset(pages: readonly number[]): Promise<Uint8Array> {
    for (const p of pages) this.assertPage(p);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(
      this.doc,
      pages.map((p) => p - 1),
    );
    for (const page of copied) out.addPage(page);
    return out.save();
  }

  /** Positioned text for every page (cached). Pages without a text layer have no items. */
  async pages(onPage?: (done: number, total: number) => void): Promise<readonly PageText[]> {
    if (this.textCache) return this.textCache;

    // pdf.js may detach the buffer it is given, so hand it a copy.
    const task = getDocument({ data: this.bytes.slice(), disableFontFace: true, verbosity: 0 });
    try {
      const pdf = await task.promise;
      const result: PageText[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items: TextItem[] = [];
        for (const item of content.items) {
          if (!('str' in item) || item.str.trim() === '') continue;
          const [, skewY = 0, skewX = 0, , x = 0, y = 0] = item.transform as number[];
          const base = { str: item.str, x, y, width: item.width, height: item.height, font: item.fontName };
          // Rotated text (side tabs, table category labels) is flagged rather than dropped.
          items.push(Math.abs(skewY) > 0.01 || Math.abs(skewX) > 0.01 ? { ...base, rotated: true } : base);
        }
        result.push({ page: n, width: viewport.width, height: viewport.height, items });
        page.cleanup();
        onPage?.(n, pdf.numPages);
      }
      this.textCache = result;
      return result;
    } catch (err) {
      if (err instanceof PdfError) throw err; // from `onPage`
      throw new PdfError('Failed to read text from PDF', { cause: err });
    } finally {
      await task.destroy();
    }
  }

  private assertPage(page: number): void {
    if (!Number.isInteger(page) || page < 1 || page > this.pageCount) {
      throw new PdfError(`Page ${page} is out of range (1-${this.pageCount})`);
    }
  }
}

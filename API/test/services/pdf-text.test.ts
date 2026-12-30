import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { DocumentSource } from '../../src/domain/document.js';
import { PdfError } from '../../src/domain/errors.js';
import type { PageText, TextItem } from '../../src/domain/text.js';
import { PdfSource } from '../../src/infra/pdf/pdf-source.js';
import { PDF_TEXT_LIMITS, readPdfText } from '../../src/services/job-tasks.js';

const item = (str: string): TextItem => ({ str, x: 0, y: 0, width: 1, height: 1, font: 'f' });
const page = (...items: TextItem[]): PageText => ({ page: 1, width: 100, height: 100, items });

const read = (pages: readonly PageText[]): Promise<readonly PageText[]> => {
  const pdf: DocumentSource = {
    pageCount: pages.length,
    pages: () => Promise.resolve(pages),
    subset: () => Promise.reject(new Error('not asked')),
  };
  return readPdfText({ type: 'pdf-text', bytes: new Uint8Array() }, () => Promise.resolve(pdf));
};

/** A real PDF of this many empty pages, and how many were read. */
async function readEmpty(count: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i += 1) doc.addPage();
  let done = 0;
  const answer = readPdfText({ type: 'pdf-text', bytes: await doc.save() }, async (bytes) => {
    const pdf = await PdfSource.load(bytes);
    return {
      pageCount: pdf.pageCount,
      subset: (wanted) => pdf.subset(wanted),
      pages: (onPage) =>
        pdf.pages((n, total) => {
          done = n;
          onPage?.(n, total);
        }),
    };
  });
  return { answer, done: () => done };
}

describe('readPdfText', () => {
  const { pages, items, characters } = PDF_TEXT_LIMITS;
  const tooLong = new PdfError('This PDF has far more pages or text than expected. Is it the right file?');

  it('answers a PDF at every limit', async () => {
    const all = [page(...Array.from({ length: items }, () => item('x'.repeat(characters / items))))];
    await expect(read(all)).resolves.toEqual(all);
    await expect((await readEmpty(pages)).answer).resolves.toHaveLength(pages);
  });

  it('refuses too many pages after the first one, not the last', async () => {
    const { answer, done } = await readEmpty(pages + 1);
    await expect(answer).rejects.toThrow(tooLong);
    expect(done()).toBe(1);
  });

  it.each([
    ['pieces of text', [page(...Array.from({ length: items + 1 }, () => item('x')))]],
    ['characters', [page(item('x'.repeat(characters + 1)))]],
  ])('refuses too many %s', async (_what, all) => {
    await expect(read(all)).rejects.toThrow(tooLong);
  });
});

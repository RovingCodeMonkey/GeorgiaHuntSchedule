import { createHash } from 'node:crypto';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { Stores } from '../../src/domain/stores.js';

/** A small two-page "booklet" (the booklet's 576 × 756 pt page): a black band and a line of text on each page. */
export async function bookletPdf(title = 'TEST WMA'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const n of [1, 2]) {
    const page = doc.addPage([576, 756]);
    page.drawRectangle({ x: 36, y: 680, width: 504, height: 40, color: rgb(0, 0, 0) });
    page.drawText(`${title} page ${String(n)}`, { x: 36, y: 600, size: 24, font });
  }
  return doc.save();
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Records an import of `pdf` for the hunt year (no hunts needed): the year's hunts "came from" this file. */
export async function importedFrom(
  stores: Stores,
  season: number,
  pdf: Uint8Array,
  file = 'booklet.pdf',
): Promise<void> {
  await stores.hunts.importSeason({
    seasonStartYear: season,
    sourceFile: file,
    fileSha256: sha256Of(pdf),
    llmCalls: 0,
    warnings: [],
    records: [],
  });
}

/** A one-page "booklet": section header in the running-header band, one area with two hunts. */
export async function miniBooklet(): Promise<Uint8Array<ArrayBuffer>> {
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

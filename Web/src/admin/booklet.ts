import type { AdminHuntDetailDto } from '@ga-hunts/api/rpc';

type HuntBooklet = NonNullable<AdminHuntDetailDto['booklet']>;
/** A line's rectangle on its page in PDF points: x, y (baseline, from the bottom), width, height. */
type PdfBox = readonly [number, number, number, number];

/** A rectangle on a page picture, as percentages of its width and height (so it scales with the picture). */
export interface PictureBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Points of slack left and right of a line, so the outline doesn't touch its letters. */
const PAD = 2;
/**
 * A box's y is its last line's baseline, and its height reaches the top of its first line (a listing line can
 * wrap). The type's capitals stop about 1 pt below that top and its descenders hang about 2 pt below the
 * baseline: the outline runs from just over the one to just under the other, so it never crosses the lines
 * around it (booklet lines sit close).
 */
const ABOVE_CAPS = 1;
const DESCENT = 2;

/**
 * Places a line's box (PDF points, y up from the bottom) on its page picture (pixels, y down from the top):
 * `scale` pixels a point, the picture `width` × `height` pixels.
 */
export function boxOnPicture(box: PdfBox, picture: { width: number; height: number }, scale: number): PictureBox {
  const [x, baseline, w, h] = box;
  const pageWidth = picture.width / scale;
  const pageHeight = picture.height / scale;
  const bottom = baseline - DESCENT;
  const top = baseline + h - ABOVE_CAPS;
  const pct = (n: number, of: number): number => Math.min(100, Math.max(0, (n / of) * 100));
  return {
    left: pct(x - PAD, pageWidth),
    top: pct(pageHeight - top, pageHeight),
    width: pct(w + 2 * PAD, pageWidth),
    height: pct(top - bottom, pageHeight),
  };
}

/** The hunt's own lines (listing lines or table rows) with a box, by the page they are printed on. */
export function huntBoxes(booklet: HuntBooklet): Map<number, PdfBox[]> {
  const { body } = booklet.excerpt;
  const rows = body.kind === 'listing' ? body.lines : body.rows;
  const out = new Map<number, PdfBox[]>();
  for (const i of booklet.lines) {
    const row = rows[i];
    if (!row?.box) continue;
    if (body.kind === 'listing' && body.lines[i]?.copied === true) continue; // printed under another area
    out.set(row.page, [...(out.get(row.page) ?? []), row.box]);
  }
  return out;
}

/** The page a hunt's picture opens on: where its first line is printed, else the excerpt's first page. */
export function firstHuntPage(booklet: HuntBooklet, pages: readonly number[]): number | undefined {
  const marked = [...huntBoxes(booklet).keys()].sort((a, b) => a - b);
  return marked.find((p) => pages.includes(p)) ?? pages[0];
}

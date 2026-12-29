/**
 * Pictures of the booklet's printed pages, for staff checking the parser's text against the print (the
 * admin hunt page's "Printed page"). Drawn once, during the booklet import, and kept as WebP files in the
 * source archive beside the PDF; the database records which pages are stored (`BookletPageStore`).
 */

/** Pixels per PDF point: a 576 × 756 pt page is drawn 1152 × 1512 px. */
export const BOOKLET_PAGE_SCALE = 2;
/** WebP quality (0–100): about 150–250 KB a page. */
export const BOOKLET_PAGE_QUALITY = 80;

/** One stored page picture. */
export interface BookletPage {
  /** PDF page number, from 1 (the excerpts' `page`). */
  readonly page: number;
  /** Picture size in pixels (`BOOKLET_PAGE_SCALE` × the page in points). */
  readonly width: number;
  readonly height: number;
  /** The WebP file's size. */
  readonly bytes: number;
}

/** A hunt year's stored pictures: the booklet they were drawn from and its pages. */
export interface BookletPageSet {
  readonly seasonStartYear: number;
  /** SHA-256 of the PDF they were drawn from. */
  readonly sha256: string;
  readonly pages: readonly BookletPage[];
}

/** Draws a PDF's pages one at a time (`infra/pdf/page-pictures.ts`). */
export interface PageRenderer {
  /**
   * Draws every page in order, calling `onPage` with each picture before drawing the next (memory stays flat).
   * A page that fails to draw is reported to `onError` and skipped.
   */
  drawPages(
    pdf: Uint8Array,
    onPage: (
      page: number,
      picture: { readonly webp: Uint8Array; readonly width: number; readonly height: number },
      /** The PDF's pages. */
      total: number,
    ) => Promise<void>,
    onError: (page: number, error: unknown) => void,
  ): Promise<void>;
}

/** The archive key of a page picture: under the PDF's hash, so a new booklet never overwrites the old pictures. */
export function bookletPageKey(sha256: string, page: number): string {
  return `booklet/${sha256}/page-${String(page).padStart(3, '0')}.webp`;
}

/** Page picture keys the archive hands out (anything else is refused before touching storage). */
export const BOOKLET_PAGE_KEY_PATTERN = /^booklet\/[0-9a-f]{64}\/page-\d{3,4}\.webp$/;

/** The archive key of a booklet PDF itself (the same layout as other raw source files). */
export function bookletPdfKey(sha256: string): string {
  return `raw/booklet/${sha256}.pdf`;
}

/** What the admin hunt page needs to show a hunt's printed pages: their sizes, by page number. */
export interface BookletPagesDto {
  /** Pages stored for the hunt year. */
  readonly count: number;
  /** Pixels per PDF point, to place the excerpt's line boxes (PDF points) on the picture. */
  readonly scale: number;
  /** The excerpt's own pages that are stored. */
  readonly pages: readonly { readonly page: number; readonly width: number; readonly height: number }[];
}

/** One hunt year on the Booklet imports page. */
export interface BookletPagesYearDto {
  readonly season: number;
  /** Pages stored; 0 when none. */
  readonly pages: number;
  /** The booklet file the year's hunts came from, when known. */
  readonly file: string | null;
}

/**
 * The booklet page pictures (`domain/booklet-pages.ts`): drawn once from the PDF during the booklet import (or
 * Attach PDF, or `extract-booklet`), stored in the source archive beside the PDF, and recorded per hunt year.
 */
import { createHash } from 'node:crypto';
import {
  bookletPageKey,
  bookletPdfKey,
  type BookletPage,
  type BookletPageSet,
  type BookletPagesDto,
  type BookletPagesYearDto,
  type PageRenderer,
} from '../domain/booklet-pages.js';
import type { BookletExcerpt } from '../domain/booklet.js';
import type { SourceArchive } from '../domain/data-sources.js';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import type { OnProgress } from '../domain/jobs.js';
import type { Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { heldBooklet } from './booklet.js';

export interface BookletPageDeps {
  readonly stores: Stores;
  readonly archive: SourceArchive;
  readonly renderer: PageRenderer;
  readonly logger: Logger;
}

export interface DrawPagesResult {
  /** Pages drawn and stored now; 0 when the year already had this booklet's pictures. */
  readonly drawn: number;
  /** Pages that failed to draw (each also logged). */
  readonly failed: readonly number[];
  /** The year already had pictures of this booklet: nothing was drawn. */
  readonly skipped: boolean;
}

/** Pictures drawn into the archive, not yet the hunt year's: `recordPages` makes them so. */
export interface DrawnPages {
  readonly result: DrawPagesResult;
  /** Null: there is nothing to record (skipped, or no page could be drawn). */
  readonly set: BookletPageSet | null;
}

/**
 * Stores the booklet PDF and draws every page of it for the hunt year, unless the year's pictures already come
 * from this file (same SHA-256). A page that fails to draw is a warning: the others are kept.
 */
export async function drawBookletPages(
  deps: BookletPageDeps,
  seasonStartYear: number,
  pdf: Uint8Array,
): Promise<DrawPagesResult> {
  const drawn = await drawIntoArchive(deps, seasonStartYear, pdf);
  await recordPages(deps.stores, drawn);
  return drawn.result;
}

/** The hunt year's pictures are these from now on. */
export async function recordPages(stores: Stores, drawn: DrawnPages | null): Promise<void> {
  if (drawn?.set) await stores.booklet.replacePages(drawn.set);
}

/** The slow part of `drawBookletPages`, which writes nothing to the database. */
export async function drawIntoArchive(
  deps: BookletPageDeps,
  seasonStartYear: number,
  pdf: Uint8Array,
  onProgress?: OnProgress,
): Promise<DrawnPages> {
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  const stored = await deps.stores.booklet.pages(seasonStartYear);
  if (stored?.sha256 === sha256) return { result: { drawn: 0, failed: [], skipped: true }, set: null };

  await deps.archive.putAt(bookletPdfKey(sha256), pdf);
  const pages: BookletPage[] = [];
  const failed: number[] = [];
  await deps.renderer.drawPages(
    pdf,
    async (page, picture, total) => {
      await deps.archive.putAt(bookletPageKey(sha256, page), picture.webp);
      pages.push({ page, width: picture.width, height: picture.height, bytes: picture.webp.byteLength });
      onProgress?.({ step: 'drawing', done: page, total });
    },
    (page, error) => {
      failed.push(page);
      deps.logger.warn('booklet page picture failed', {
        seasonStartYear,
        page,
        error: error instanceof Error ? error.message : String(error),
      });
    },
  );
  deps.logger.info('booklet page pictures drawn', { seasonStartYear, pages: pages.length, failed: failed.length });
  return {
    result: { drawn: pages.length, failed, skipped: false },
    set: pages.length > 0 ? { seasonStartYear, sha256, pages } : null,
  };
}

/** Draws the pages, logging instead of throwing: an import never fails for its pictures. */
export async function drawQuietly(
  deps: BookletPageDeps,
  seasonStartYear: number,
  pdf: Uint8Array,
  onProgress?: OnProgress,
): Promise<DrawnPages | null> {
  try {
    return await drawIntoArchive(deps, seasonStartYear, pdf, onProgress);
  } catch (err) {
    deps.logger.warn('booklet page pictures not drawn', {
      seasonStartYear,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/**
 * Attach PDF: draws the pictures for a hunt year imported before (or on another server) from its PDF, without
 * touching hunts or excerpts, if `checkOwnPdf` allows it. `record` (default: just the pictures) stores what the caller
 * has to store with them.
 */
export async function attachBookletPdf(
  deps: BookletPageDeps,
  seasonStartYear: number,
  pdf: Uint8Array,
  options: {
    readonly onProgress?: OnProgress;
    readonly record?: (result: DrawPagesResult & { readonly sha256: string }) => Promise<void>;
  } = {},
): Promise<DrawPagesResult & { readonly sha256: string }> {
  const { stores } = deps;
  const sha256 = await checkOwnPdf(stores, seasonStartYear, pdf);
  const drawn = await drawIntoArchive(deps, seasonStartYear, pdf, options.onProgress);
  const result = { ...drawn.result, sha256 };
  await stores.atomically(async () => {
    // Drawing takes minutes: the year may have another booklet's hunts by now.
    await checkOwnPdf(stores, seasonStartYear, pdf);
    await recordPages(stores, drawn);
    await options.record?.(result);
  });
  return result;
}

/**
 * The PDF's SHA-256. ConflictError unless it is the very booklet the year's hunts came from, so the pictures always
 * match our text; NotFoundError when the year has no hunts.
 */
export async function checkOwnPdf(stores: Stores, seasonStartYear: number, pdf: Uint8Array): Promise<string> {
  const held = await heldBooklet(stores, seasonStartYear);
  if (!held) throw new NotFoundError(`No ${String(seasonStartYear)} hunts: import the booklet first`);
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  if (sha256 !== held.sha256) {
    throw new ConflictError(
      `This PDF is not the booklet the ${String(seasonStartYear)}–${String(seasonStartYear + 1)} hunts came from (${held.file}). ` +
        'Attach that file, or import this one as the new booklet.',
    );
  }
  return sha256;
}

/** One stored picture's bytes and its ETag, or null when the year has no picture of that page. */
export async function bookletPagePicture(
  stores: Stores,
  archive: SourceArchive,
  seasonStartYear: number,
  page: number,
): Promise<{ readonly webp: Uint8Array<ArrayBuffer>; readonly etag: string } | null> {
  const set = await stores.booklet.pages(seasonStartYear);
  if (!set?.pages.some((p) => p.page === page)) return null;
  const webp = await archive.get(bookletPageKey(set.sha256, page));
  return webp && { webp, etag: `"${set.sha256.slice(0, 16)}-${String(page)}"` };
}

/** What the admin hunt page needs for an excerpt's printed pages, or null without stored pictures. */
export async function excerptPages(
  stores: Stores,
  seasonStartYear: number,
  body: BookletExcerpt | null,
  scale: number,
): Promise<BookletPagesDto | null> {
  const set = await stores.booklet.pages(seasonStartYear);
  if (!set) return null;
  const own = new Set(body ? pagesOf(body) : []);
  return {
    count: set.pages.length,
    scale,
    pages: set.pages.filter((p) => own.has(p.page)).map(({ page, width, height }) => ({ page, width, height })),
  };
}

/** The pages an excerpt's own lines (or rows) are printed on. */
export function pagesOf(body: BookletExcerpt): number[] {
  const pages =
    body.kind === 'listing'
      ? body.lines.filter((l) => l.copied !== true).map((l) => l.page)
      : body.rows.map((r) => r.page);
  return [...new Set(pages)].sort((a, b) => a - b);
}

/** Every hunt year with hunts, and the page pictures stored for it (Booklet imports). */
export async function bookletPageYears(stores: Stores): Promise<BookletPagesYearDto[]> {
  const [runs, counts] = await Promise.all([stores.hunts.listImports(), stores.booklet.pageCounts()]);
  const latest = new Map<number, (typeof runs)[number]>();
  for (const run of runs) {
    const held = latest.get(run.seasonStartYear);
    if (!held || run.id > held.id) latest.set(run.seasonStartYear, run);
  }
  return [...latest.values()]
    .sort((a, b) => b.seasonStartYear - a.seasonStartYear)
    .map((run) => ({ season: run.seasonStartYear, pages: counts.get(run.seasonStartYear) ?? 0, file: run.sourceFile }));
}

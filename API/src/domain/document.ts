import type { PageText } from './text.js';

/**
 * A loaded regulations document. Implemented by the PDF adapter; tests use
 * fixture-backed fakes so the pipeline runs without the real booklet.
 */
export interface DocumentSource {
  readonly pageCount: number;
  /** Positioned text for every page (1-based `page`). `onPage` is told how many are read; a `PdfError` it throws ends the reading. */
  pages(onPage?: (done: number, total: number) => void): Promise<readonly PageText[]>;
  /** A standalone PDF of the given 1-based pages, for multimodal LLM calls. */
  subset(pages: readonly number[]): Promise<Uint8Array>;
}

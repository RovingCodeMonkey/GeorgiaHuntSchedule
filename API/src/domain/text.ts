/** A positioned run of text on a PDF page (PDF user-space units, origin bottom-left). */
export interface TextItem {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Document-scoped font id (e.g. "g_d0_f4"); stable within one PDF, not across PDFs. */
  readonly font: string;
  /**
   * Set for vertical text (side tabs, rotated table category labels). Layout
   * ignores it; table parsing uses it to label row bands. For rotated items
   * the text runs upward from `y` over `width` points.
   */
  readonly rotated?: true;
}

/** Non-rotated (normal reading) items. */
export function uprightItems(items: readonly TextItem[]): TextItem[] {
  return items.filter((i) => !i.rotated);
}

export interface PageText {
  /** 1-based PDF page number. */
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly items: readonly TextItem[];
}

/** Plain text of a page, items joined in content-stream order. */
export function pageToPlainText(page: PageText): string {
  return page.items
    .map((i) => i.str)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Declarative description of an unruled table (see parser/table.ts).
 * Lives in `domain` because booklet profiles configure tables as data.
 */
export interface TableSpec {
  /** Identifies how rows are interpreted (e.g. "zone", "summary"). */
  readonly name: string;
  /** Upper-case header texts; every one must be present on the header row. */
  readonly headers: readonly string[];
  readonly anchor: string;
  /** Anchor entries must match this (e.g. a date) — filters footnotes out of the anchor column. */
  readonly anchorPattern?: RegExp;
  /** Anchor entries wider than this (pt) are prose, not row labels. */
  readonly maxAnchorWidth?: number;
  readonly values: readonly string[];
  readonly labels: readonly string[];
  readonly paragraphs: readonly { readonly column: string; readonly groupBy: string | null }[];
  /** Collect prose just below the last row as table notes (e.g. zone table footnotes). */
  readonly notesBelow: boolean;
}

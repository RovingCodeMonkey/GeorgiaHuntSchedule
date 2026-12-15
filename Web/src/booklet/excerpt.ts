/**
 * How a booklet excerpt is laid out (pure): which lines are the hunt's own, how lines group into lists,
 * which part is the area's directions (folded on a hunt card), and the page labels. The API sends the
 * booklet's lines as typed text (`ExcerptLine`); nothing here is markup.
 */
import type { BookletExcerpt, ExcerptLine, ListingExcerpt, TableExcerpt, TableExcerptRow } from '../api/client';

/** "2025–2026 booklet" for hunt year 2025. */
export function bookletName(season: number): string {
  return `${String(season)}–${String(season + 1)} booklet`;
}

/** "page 30", "pages 30–31", "pages 30, 47"; null without pages. */
export function pagesLabel(pages: readonly number[]): string | null {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const [first] = sorted;
  if (first === undefined) return null;
  if (sorted.length === 1) return `page ${String(first)}`;
  const last = sorted.at(-1) ?? first;
  const consecutive = last - first === sorted.length - 1;
  return `pages ${consecutive ? `${String(first)}–${String(last)}` : sorted.join(', ')}`;
}

/** The pages an excerpt's own lines are printed on (a listing's copied lines left out: they have their own label). */
export function ownPages(body: BookletExcerpt): number[] {
  if (body.kind === 'table') return body.rows.map((r) => r.page);
  const own = body.lines.filter((l) => !l.copied).map((l) => l.page);
  return own.length > 0 ? own : body.lines.map((l) => l.page);
}

/** "2025–2026 booklet, page 30". */
export function excerptPageLabel(season: number, body: BookletExcerpt): string {
  const pages = pagesLabel(ownPages(body));
  return pages ? `${bookletName(season)}, ${pages}` : bookletName(season);
}

/** One line as shown, with its index in the excerpt and whether it is (one of) the hunt's own. */
export interface ShownLine {
  readonly line: ExcerptLine;
  readonly index: number;
  readonly current: boolean;
}

/** A run of lines shown together: one line, or consecutive season lines or bulleted items as one list. */
export type ExcerptBlock =
  | { readonly type: 'line'; readonly item: ShownLine }
  | { readonly type: 'list'; readonly kind: 'hunt' | 'item'; readonly items: readonly ShownLine[] };

export interface ListingView {
  /** The listing's own lines, in print order (its directions left out when folded). */
  readonly own: readonly ExcerptBlock[];
  /** The directions' lines without their heading, when folded; empty otherwise or without directions. */
  readonly directions: readonly ExcerptBlock[];
  /** Lines copied from the area a "same season dates and regulations as …" listing points to. */
  readonly copied: readonly ExcerptBlock[];
  /** The pages the copied lines are printed on. */
  readonly copiedPages: readonly number[];
}

const DIRECTIONS = /^directions\b/i;

/** Whether a line starts the area's directions. */
export function isDirectionsHeading(line: ExcerptLine): boolean {
  return line.kind === 'heading' && DIRECTIONS.test(line.text.trim());
}

/** Groups shown lines into blocks: consecutive hunt lines (or items) become one list. */
export function blocksOf(lines: readonly ShownLine[]): ExcerptBlock[] {
  const blocks: ExcerptBlock[] = [];
  for (const item of lines) {
    const kind = item.line.kind;
    const last = blocks.at(-1);
    if (kind !== 'hunt' && kind !== 'item') blocks.push({ type: 'line', item });
    else if (last?.type === 'list' && last.kind === kind)
      blocks[blocks.length - 1] = { ...last, items: [...last.items, item] };
    else blocks.push({ type: 'list', kind, items: [item] });
  }
  return blocks;
}

/**
 * Lays a listing out: its own lines, the directions apart when `foldDirections` (from the DIRECTIONS
 * heading to the next heading or box, or the copied lines), and the copied lines. `current` holds the
 * hunt's own line indexes (empty on the area page).
 */
export function listingView(body: ListingExcerpt, current: readonly number[], foldDirections: boolean): ListingView {
  const mine = new Set(current);
  const own: ShownLine[] = [];
  const directions: ShownLine[] = [];
  const copied: ShownLine[] = [];
  let inDirections = false;
  body.lines.forEach((line, index) => {
    const shown: ShownLine = { line, index, current: mine.has(index) };
    if (line.copied) {
      inDirections = false;
      copied.push(shown);
      return;
    }
    if (foldDirections && isDirectionsHeading(line)) {
      inDirections = true;
      return;
    }
    if (inDirections && (line.kind === 'heading' || line.kind === 'box')) inDirections = false;
    (inDirections ? directions : own).push(shown);
  });
  return {
    own: blocksOf(own),
    directions: blocksOf(directions),
    copied: blocksOf(copied),
    copiedPages: [...new Set(copied.map((c) => c.line.page))].sort((a, b) => a - b),
  };
}

export interface TableView {
  readonly title: string | null;
  readonly headings: readonly string[];
  /** The hunt's own rows (every row when none is given), as printed. */
  readonly rows: readonly { readonly row: TableExcerptRow; readonly index: number }[];
  readonly notes: string;
}

/** A statewide table cut to the hunt's rows (`current`; every row when empty). */
export function tableView(body: TableExcerpt, current: readonly number[]): TableView {
  const mine = new Set(current);
  const rows = body.rows.map((row, index) => ({ row, index }));
  return {
    title: body.title,
    headings: body.headings,
    rows: mine.size === 0 ? rows : rows.filter((r) => mine.has(r.index)),
    notes: body.notes.trim(),
  };
}

/** The legend names of a line's icons, in order ("Quota Hunt (60)"), each once. */
export function iconNames(line: ExcerptLine): string[] {
  return [...new Set((line.icons ?? []).map((i) => i.name))];
}

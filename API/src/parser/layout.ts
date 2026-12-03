import type { PageText, TextItem } from '../domain/text.js';

/** A visual line of text: items sharing a baseline within one layout block. */
export interface Line {
  readonly text: string;
  readonly items: readonly TextItem[];
  readonly x: number;
  readonly y: number;
  /** Index of the layout block (column segment) in reading order. */
  readonly block: number;
}

export interface LayoutOptions {
  /** Fraction of page height treated as running header (top) / footer (bottom). */
  readonly headerBand: number;
  readonly footerBand: number;
  /** Minimum whitespace (pt) that separates columns. */
  readonly minColumnGap: number;
  /** Minimum whitespace (pt) that separates stacked blocks. */
  readonly minBlockGap: number;
}

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
  headerBand: 0.045,
  footerBand: 0.045,
  minColumnGap: 4,
  minBlockGap: 6,
};

/**
 * Orders a page's text into lines using a recursive XY-cut: split on vertical
 * whitespace gutters first (columns), then on horizontal whitespace bands,
 * recursing until neither applies. Handles mixed layouts such as a two-column
 * intro sitting above narrower listing columns.
 */
export function readingOrderLines(page: PageText, opts: LayoutOptions = DEFAULT_LAYOUT_OPTIONS): Line[] {
  const top = page.height * (1 - opts.headerBand);
  const bottom = page.height * opts.footerBand;
  const content = page.items.filter((i) => !i.rotated && i.y < top && i.y > bottom);

  const blocks = xyCut(content, opts);
  return blocks.flatMap((items, block) => toLines(items, block));
}

interface Interval {
  start: number;
  end: number;
}

function xyCut(items: readonly TextItem[], opts: LayoutOptions): TextItem[][] {
  if (items.length <= 1) return [[...items]];

  const columns = splitByGaps(items, xSpan, opts.minColumnGap);
  if (columns.length > 1) return columns.flatMap((c) => xyCut(c, opts));

  // Rows are ordered top-down, i.e. by descending y in PDF space.
  const rows = mergeColumnAlignedRows(
    splitByGaps(items, (i) => ({ start: -(i.y + i.height), end: -i.y }), opts.minBlockGap),
    opts,
  );
  if (rows.length > 1) return rows.flatMap((r) => xyCut(r, opts));

  // Fallback: a gutter crossed by a few stray items (printer's slugs, ad banners).
  const soft = splitBySoftGutter(items, opts.minColumnGap);
  if (soft) return soft.flatMap((c) => xyCut(c, opts));

  return [[...items]];
}

/**
 * A whitespace band that happens to run across every column (one column's area
 * ends where another's box starts) must not split the columns: merge adjacent
 * bands that are both multi-column and still share a gutter when combined, so
 * the next recursion cuts the columns first and keeps each column's text in order.
 */
function mergeColumnAlignedRows(rows: TextItem[][], opts: LayoutOptions): TextItem[][] {
  const columnCount = (items: readonly TextItem[]): number => splitByGaps(items, xSpan, opts.minColumnGap).length;
  const merged: TextItem[][] = [];
  for (const row of rows) {
    const previous = merged.at(-1);
    if (previous && columnCount(previous) > 1 && columnCount(row) > 1 && columnCount([...previous, ...row]) > 1) {
      previous.push(...row);
    } else {
      merged.push([...row]);
    }
  }
  return merged;
}

const xSpan = (i: TextItem): Interval => ({ start: i.x, end: i.x + i.width });

/** Max items allowed to cross a soft gutter, and min items required on each side. */
const SOFT_GUTTER_MAX_CROSSERS = 3;
const SOFT_GUTTER_MIN_SIDE = 15;

/**
 * Finds the widest vertical gutter (≥ minGap) crossed by at most a few items,
 * with substantial content on both sides. Crossing items go to the side that
 * holds their centre. Returns null when no such gutter exists.
 */
function splitBySoftGutter(items: readonly TextItem[], minGap: number): TextItem[][] | null {
  const left = Math.floor(Math.min(...items.map((i) => i.x)));
  const right = Math.ceil(Math.max(...items.map((i) => i.x + i.width)));
  const width = right - left;
  if (width <= 0) return null;

  const coverage = new Array<number>(width).fill(0);
  for (const item of items) {
    const from = Math.max(0, Math.floor(item.x) - left);
    const to = Math.min(width, Math.ceil(item.x + item.width) - left);
    for (let x = from; x < to; x++) coverage[x] = (coverage[x] ?? 0) + 1;
  }

  let best: { start: number; end: number } | null = null;
  let runStart = -1;
  for (let x = 0; x <= width; x++) {
    const low = x < width && (coverage[x] ?? 0) <= SOFT_GUTTER_MAX_CROSSERS;
    if (low && runStart < 0) runStart = x;
    if (!low && runStart >= 0) {
      if (x - runStart >= minGap && (!best || x - runStart > best.end - best.start)) best = { start: runStart, end: x };
      runStart = -1;
    }
  }
  if (!best) return null;

  const cut = left + (best.start + best.end) / 2;
  const westSide = items.filter((i) => i.x + i.width / 2 < cut);
  const eastSide = items.filter((i) => i.x + i.width / 2 >= cut);
  if (westSide.length < SOFT_GUTTER_MIN_SIDE || eastSide.length < SOFT_GUTTER_MIN_SIDE) return null;
  return [westSide, eastSide];
}

/** Groups items into clusters separated by empty gaps of at least `minGap` along one axis. */
function splitByGaps(items: readonly TextItem[], span: (i: TextItem) => Interval, minGap: number): TextItem[][] {
  const sorted = [...items].sort((a, b) => span(a).start - span(b).start);
  const groups: TextItem[][] = [];
  let current: TextItem[] = [];
  let reach = -Infinity;

  for (const item of sorted) {
    const { start, end } = span(item);
    if (current.length > 0 && start - reach >= minGap) {
      groups.push(current);
      current = [];
    }
    current.push(item);
    reach = Math.max(reach, end);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function toLines(items: readonly TextItem[], block: number): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextItem[][] = [];

  for (const item of sorted) {
    const line = lines.at(-1);
    const anchor = line?.[0];
    const tolerance = Math.max(1.5, (anchor?.height ?? item.height) * 0.4);
    if (line && anchor && Math.abs(anchor.y - item.y) <= tolerance) line.push(item);
    else lines.push([item]);
  }

  return lines.map((lineItems) => {
    const ordered = lineItems.sort((a, b) => a.x - b.x);
    const first = ordered[0];
    return {
      text: joinItems(ordered),
      items: ordered,
      x: first?.x ?? 0,
      y: first?.y ?? 0,
      block,
    };
  });
}

/**
 * Joins items, inserting a space where there is a visible gap or a line wrap.
 * A wrapped hyphenation ("al-" + "lowed") is joined without a space.
 */
export function joinItems(items: readonly TextItem[]): string {
  let text = '';
  let prev: TextItem | null = null;
  for (const item of items) {
    if (prev) {
      const wrapped = Math.abs(item.y - prev.y) > Math.max(1.5, prev.height * 0.4);
      const gap = item.x - (prev.x + prev.width) > 1;
      const hasSpace = text.endsWith(' ') || item.str.startsWith(' ');
      if (wrapped && /[a-z]-$/.test(text)) text = text.slice(0, -1);
      else if ((wrapped || gap) && !hasSpace) text += ' ';
    }
    text += item.str;
    prev = item;
  }
  return text.replace(/\s+/g, ' ').trim();
}

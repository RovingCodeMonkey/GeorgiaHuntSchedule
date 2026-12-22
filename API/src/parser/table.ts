import type { TableSpec } from '../domain/table-spec.js';
import { uprightItems, type PageText, type TextItem } from '../domain/text.js';

export type { TableSpec } from '../domain/table-spec.js';
import { joinItems } from './layout.js';
import { normalizeHeader } from './text.js';

/**
 * Generic extraction of unruled tables from positioned text.
 *
 * Rows are anchored on one column (one entry per row, e.g. SEASON or STARTING).
 * Other columns are attached to anchors:
 *  - `values`: lines split into contiguous groups, one per anchor (handles
 *    stacked multi-line cells such as a bear zone's three weapon seasons);
 *  - `labels`: merged cells spanning several rows (SPECIES, EQUIPMENT) — each
 *    label covers a contiguous run of anchors centred on it;
 *  - `paragraphs`: wrapped prose (limits, county lists) attached to a label
 *    group or to the nearest anchor.
 */

export interface TableRow {
  readonly y: number;
  readonly anchor: string;
  readonly values: Readonly<Record<string, readonly string[]>>;
  readonly labels: Readonly<Record<string, string>>;
  readonly paragraphs: Readonly<Record<string, string>>;
  /** Rotated band label covering this row (e.g. "TRAPPING"), if any. */
  readonly category: string | null;
}

export interface ParsedTable {
  readonly spec: TableSpec;
  readonly page: number;
  /** Text directly above the header row (e.g. "YELLOW", "EXTENDED ARCHERY SEASON"). */
  readonly title: string | null;
  /** The header row's column names, left to right as printed. */
  readonly headings: readonly string[];
  /** The table's left and right edges (PDF points), for each row's box in the booklet excerpt. */
  readonly left: number;
  readonly right: number;
  readonly rows: readonly TableRow[];
  readonly notes: string;
}

interface CellLine {
  readonly text: string;
  /** Vertical centre (for merged multi-line cells, the mean of first and last line). */
  readonly y: number;
  /** Baseline of the last physical line (used to measure wrap gaps). */
  readonly lastY: number;
  readonly x: number;
  readonly width: number;
}

interface Column {
  readonly name: string;
  readonly center: number;
  readonly left: number;
}

interface Instance {
  readonly spec: TableSpec;
  readonly headerY: number;
  readonly columns: readonly Column[];
  readonly minX: number;
  readonly maxX: number;
  readonly leftBound: number;
  readonly rightBound: number;
}

/** Geometry tunables (PDF points). */
const ROW_TOLERANCE = 1.6;
const WRAP_GAP = 10.5;
const TITLE_GAP = 22;
const MAX_ROW_GAP = 80;
const ROW_REACH = 30;
const MARGIN_TOLERANCE = 2.5;
const X_MARGIN_LEFT = 45;
/** Bounds beyond the outer column centres, as a fraction of the adjacent column spacing. */
const X_MARGIN_RIGHT_FRACTION = 0.6;
const X_MARGIN_RIGHT_MIN = 40;
const LINE_DISTANCE_WEIGHT = 0.3;
const LABEL_BELOW_TOLERANCE = 6;
const BAND_GAP_WEIGHT = 0.5;

export function extractTables(page: PageText, specs: readonly TableSpec[]): ParsedTable[] {
  const items = uprightItems(page.items);
  const instances = findInstances(items, specs);
  const tables: ParsedTable[] = [];

  for (const inst of instances) {
    const band = instances.filter((o) => Math.abs(o.headerY - inst.headerY) <= ROW_TOLERANCE);
    const below = instances
      .filter((o) => o.headerY < inst.headerY - ROW_TOLERANCE && overlaps(o, inst))
      .map((o) => o.headerY);
    const bottom = below.length > 0 ? Math.max(...below) + TITLE_GAP : page.height * 0.045;

    const mine = items.filter((i) => {
      if (i.y >= inst.headerY - ROW_TOLERANCE || i.y <= bottom) return false;
      const center = i.x + i.width / 2;
      return center >= inst.leftBound && center <= inst.rightBound && nearestInstance(i, band) === inst;
    });

    const table = buildTable(inst, assignColumns(mine, inst), page);
    if (table) tables.push(table);
  }
  return tables;
}

/** True when two tables share horizontal extent (one can end the other's region). */
function overlaps(a: Instance, b: Instance): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX;
}

/**
 * Header rows: items matching a spec's header words. An instance starts at the
 * spec's first (leftmost) header and ends when a header repeats, so tables that
 * share a baseline side by side are separated correctly.
 */
function findInstances(items: readonly TextItem[], specs: readonly TableSpec[]): Instance[] {
  const result: Instance[] = [];
  for (const spec of specs) {
    const headerItems = items.filter((i) => spec.headers.includes(normalizeHeader(i.str)));
    for (const row of groupByY(headerItems)) {
      const sorted = [...row].sort((a, b) => a.x - b.x);
      let current: TextItem[] = [];
      const flush = (): void => {
        const names = new Set(current.map((i) => normalizeHeader(i.str)));
        if (spec.headers.every((h) => names.has(h))) {
          const columns = current.map((i) => ({ name: normalizeHeader(i.str), center: i.x + i.width / 2, left: i.x }));
          const centers = columns.map((c) => c.center).sort((a, b) => a - b);
          const firstCenter = centers[0] ?? 0;
          const last = centers.at(-1) ?? 0;
          const spacing = last - (centers.at(-2) ?? last);
          const firstSpacing = (centers[1] ?? firstCenter) - firstCenter;
          result.push({
            spec,
            headerY: current[0]?.y ?? 0,
            columns,
            minX: Math.min(...columns.map((c) => c.left)),
            maxX: last,
            leftBound: firstCenter - Math.max(X_MARGIN_LEFT, X_MARGIN_RIGHT_FRACTION * firstSpacing),
            rightBound: last + Math.max(X_MARGIN_RIGHT_MIN, X_MARGIN_RIGHT_FRACTION * spacing),
          });
        }
        current = [];
      };
      const firstHeader = spec.headers[0];
      for (const item of sorted) {
        const name = normalizeHeader(item.str);
        if (name === firstHeader) {
          flush();
          current.push(item);
        } else if (current.length > 0) {
          if (current.some((c) => normalizeHeader(c.str) === name)) flush();
          else current.push(item);
        }
      }
      flush();
    }
  }
  return result;
}

function nearestInstance(item: TextItem, band: readonly Instance[]): Instance | undefined {
  const center = item.x + item.width / 2;
  return minBy(band, (inst) => Math.min(...inst.columns.map((c) => Math.abs(c.center - center))));
}

/**
 * Assigns items to the column with the nearest header centre (cells are
 * centred), then moves items that start on a paragraph column's left margin
 * into that column (prose is left-aligned and can stray past centred columns).
 */
function assignColumns(items: readonly TextItem[], inst: Instance): Map<string, TextItem[]> {
  const byColumn = new Map<string, TextItem[]>();
  const push = (name: string, item: TextItem): void => {
    byColumn.set(name, [...(byColumn.get(name) ?? []), item]);
  };
  for (const item of items) {
    const center = item.x + item.width / 2;
    const col = minBy(inst.columns, (c) => Math.abs(c.center - center));
    if (col) push(col.name, item);
  }

  for (const { column } of inst.spec.paragraphs) {
    const margin = modalLeft(byColumn.get(column) ?? []);
    if (margin === null) continue;
    for (const [name, colItems] of byColumn) {
      if (name === column) continue;
      const stray = colItems.filter((i) => Math.abs(i.x - margin) <= MARGIN_TOLERANCE);
      if (stray.length === 0) continue;
      byColumn.set(
        name,
        colItems.filter((i) => !stray.includes(i)),
      );
      for (const i of stray) push(column, i);
    }
  }
  return byColumn;
}

function modalLeft(items: readonly TextItem[]): number | null {
  const counts = new Map<number, number>();
  for (const i of items) counts.set(Math.round(i.x), (counts.get(Math.round(i.x)) ?? 0) + 1);
  const best = minBy([...counts], ([, count]) => -count);
  return best && best[1] >= 2 ? best[0] : null;
}

function groupByY(items: readonly TextItem[]): TextItem[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextItem[][] = [];
  for (const item of sorted) {
    const row = rows.at(-1);
    if (row?.[0] && Math.abs(row[0].y - item.y) <= ROW_TOLERANCE) row.push(item);
    else rows.push([item]);
  }
  return rows;
}

function toLines(items: readonly TextItem[]): CellLine[] {
  return groupByY(items).map((row) => {
    const ordered = [...row].sort((a, b) => a.x - b.x);
    const left = ordered[0]?.x ?? 0;
    const right = Math.max(...ordered.map((i) => i.x + i.width));
    const y = ordered[0]?.y ?? 0;
    return { text: joinItems(ordered), y, lastY: y, x: left, width: right - left };
  });
}

function buildTable(
  inst: Instance,
  columns: ReadonlyMap<string, readonly TextItem[]>,
  page: PageText,
): ParsedTable | null {
  const pageItems = page.items;
  const { spec } = inst;
  // Only value cells (dates/limits) define row alignment; prose paragraphs run independently.
  const otherYs = spec.values.flatMap((name) => (columns.get(name) ?? []).map((i) => i.y));

  const anchors = collectAnchors(toLines(columns.get(spec.anchor) ?? []), otherYs, spec);
  const first = anchors[0];
  const last = anchors.at(-1);
  if (!first || !last) return null;

  // Footnotes under the table span several columns, so read them across all columns at once.
  const belowRows = (y: number): boolean => y < last.y - 6 && y >= last.y - 3 * ROW_REACH;
  const notes = spec.notesBelow
    ? toLines([...columns.values()].flat().filter((i) => belowRows(i.y))).map((l) => l.text)
    : [];
  const paragraphColumns = new Set(spec.paragraphs.map((p) => p.column));
  const columnLines = (name: string): CellLine[] => {
    // "*…" lines inside a prose cell are part of it; below the table they are footnotes.
    const all = toLines(columns.get(name) ?? []);
    const lines = paragraphColumns.has(name)
      ? all.filter((l) => l.y >= last.y - 6 || !isFootnote(l))
      : all.filter((l) => !isFootnote(l));
    if (spec.notesBelow) return lines.filter((l) => l.y <= first.y + ROW_REACH && l.y >= last.y - 6);
    // Paragraph cells (county lists) can be much taller than a row; the region bounds them instead.
    if (paragraphColumns.has(name)) return lines;
    return lines.filter((l) => l.y <= first.y + ROW_REACH && l.y >= last.y - ROW_REACH);
  };

  const values: Record<string, string[]>[] = anchors.map(() => ({}));
  for (const name of spec.values) {
    assignValueGroups(columnLines(name), anchors).forEach((group, idx) => {
      const row = values[idx];
      if (row) row[name] = group.map((l) => l.text);
    });
  }

  const labels: Record<string, string>[] = anchors.map(() => ({}));
  const labelSpans = new Map<string, number[][]>();
  for (const name of spec.labels) {
    // Labels sit within their rows; anything centred below the last row is a footnote.
    const labelLines = mergeWrapped(columnLines(name)).filter((l) => l.y >= last.y - LABEL_BELOW_TOLERANCE);
    const spans = assignLabelSpans(labelLines, anchors);
    labelSpans.set(name, spans);
    spans.forEach((span, labelIdx) => {
      const text = labelLines[labelIdx]?.text;
      for (const anchorIdx of span) {
        const row = labels[anchorIdx];
        if (row && text) row[name] = text;
      }
    });
  }

  const paragraphs: Record<string, string>[] = anchors.map(() => ({}));
  for (const { column, groupBy } of spec.paragraphs) {
    const spans = groupBy ? labelSpans.get(groupBy) : undefined;
    // Paragraphs of adjacent rows can run together without a blank line: a sentence that
    // ends where the next label's band begins, or where a row's first line sits beside the
    // next line (2024's gobbler limits under the youth turkey note), closes the paragraph.
    const startsRow = (line: CellLine): boolean =>
      anchors.some((a) => Math.abs(a.y + (a.y - a.lastY) - line.y) <= ROW_TOLERANCE);
    const crossesBand = (start: CellLine, prev: CellLine, line: CellLine): boolean =>
      spans !== undefined &&
      /[.)]$/.test(prev.text) &&
      /^[A-Z0-9*]/.test(line.text) &&
      (startsRow(line) || spanForY(start.y, spans, anchors) !== spanForY(line.y, spans, anchors));
    const regionLines = untilGap(columnLines(column), last.y);
    const give = (idx: number, para: Paragraph): void => {
      const row = paragraphs[idx];
      if (row) row[column] = row[column] ? `${row[column]} ${para.text}` : para.text;
    };
    const paras = mergeParagraphs(regionLines, crossesBand);
    if (!spans) {
      for (const para of paras) {
        const center = (para.top + para.bottom) / 2;
        const nearest = nearestIndex(anchors, center);
        if (Math.abs((anchors[nearest]?.y ?? Infinity) - center) <= ROW_REACH) give(nearest, para);
      }
      continue;
    }
    const bands = new Map<readonly number[], Paragraph[]>();
    for (const para of paras) {
      const band = spanForY(para.top, spans, anchors);
      bands.set(band, [...(bands.get(band) ?? []), para]);
    }
    for (const [band, bandParas] of bands) {
      for (const [idx, list] of paragraphsByRow(band, bandParas, anchors)) for (const para of list) give(idx, para);
    }
  }

  const categories = categoryBands(
    pageItems.filter((i) => i.rotated && i.x < inst.minX + 20 && i.x > inst.minX - 80),
    anchors,
  );
  const titleItems = uprightItems(pageItems).filter((i) => {
    const center = i.x + i.width / 2;
    return (
      i.y > inst.headerY + ROW_TOLERANCE &&
      i.y <= inst.headerY + TITLE_GAP &&
      center >= inst.minX - 20 &&
      center <= inst.maxX + 60
    );
  });

  return {
    spec,
    page: page.page,
    title: titleItems.length > 0 ? joinItems([...titleItems].sort((a, b) => a.x - b.x)) : null,
    headings: [...inst.columns].sort((a, b) => a.left - b.left).map((c) => c.name),
    left: inst.leftBound,
    right: inst.rightBound,
    rows: anchors.map((anchor, idx) => ({
      y: anchor.y,
      anchor: anchor.text,
      values: values[idx] ?? {},
      labels: labels[idx] ?? {},
      paragraphs: paragraphs[idx] ?? {},
      category: categories[idx] ?? null,
    })),
    notes: notes.join(' '),
  };
}

/**
 * Anchor entries in reading order. A wrapped anchor label continues when the
 * next line has nothing aligned beside it; the table ends at a large gap.
 */
function collectAnchors(lines: readonly CellLine[], otherYs: readonly number[], spec: TableSpec): CellLine[] {
  const anchors: CellLine[] = [];
  for (const line of lines) {
    if (isFootnote(line)) break;
    if (spec.maxAnchorWidth !== undefined && line.width > spec.maxAnchorWidth) {
      if (anchors.length > 0) break;
      continue;
    }
    const prev = anchors.at(-1);
    if (prev && prev.y - line.y > MAX_ROW_GAP) break;
    const aligned = otherYs.some((y) => Math.abs(y - line.y) <= ROW_TOLERANCE);
    // An uppercase line after a finished entry starts a new row even when the values are
    // vertically centred on multi-line entries ("Archery" / "Extended Archery: See" / "page 20…").
    const prevTop = prev ? prev.y + (prev.y - prev.lastY) : 0;
    const prevDone = prev
      ? prev.text.endsWith('.') || otherYs.some((y) => Math.abs(y - prevTop) <= ROW_TOLERANCE)
      : false;
    const startsNew = /^[A-Z]/.test(line.text) && prevDone && !/[&,-]$/.test(prev?.text ?? '');
    if (prev && prev.lastY - line.y <= WRAP_GAP && !startsNew && (!aligned || /[&,-]$/.test(prev.text))) {
      anchors[anchors.length - 1] = mergeLines(prev, line);
      continue;
    }
    if (spec.anchorPattern && !spec.anchorPattern.test(line.text)) {
      if (anchors.length > 0) break; // first non-matching entry after the rows: end of table
      continue;
    }
    anchors.push(line);
  }
  return anchors;
}

/**
 * Rotated band labels ("BIG GAME", "TRAPPING") are centred on their band of
 * rows; assign them like merged label cells.
 */
function categoryBands(rotated: readonly TextItem[], anchors: readonly CellLine[]): (string | null)[] {
  const labels = [...rotated]
    .map((r) => {
      const y = r.y + r.width / 2;
      return { text: r.str.trim(), y, lastY: y, x: r.x, width: r.height };
    })
    .sort((a, b) => b.y - a.y);
  const result: (string | null)[] = anchors.map(() => null);
  assignLabelSpans(labels, anchors, BAND_GAP_WEIGHT).forEach((span, idx) => {
    for (const anchorIdx of span) result[anchorIdx] = labels[idx]?.text ?? null;
  });
  return result;
}

/** Joins label lines wrapped across rows ("Fox &" / "Bobcat", "Bobcat," / "Fox, Mink,"). */
function mergeWrapped(lines: readonly CellLine[]): CellLine[] {
  const out: CellLine[] = [];
  for (const line of lines) {
    const prev = out.at(-1);
    if (prev && prev.lastY - line.y <= WRAP_GAP && (/[&,-]$/.test(prev.text) || /^[a-z(]/.test(line.text))) {
      out[out.length - 1] = mergeLines(prev, line);
    } else {
      out.push(line);
    }
  }
  return out;
}

function mergeLines(prev: CellLine, line: CellLine): CellLine {
  const top = prev.y + (prev.y - prev.lastY); // first line of prev
  return {
    text: `${prev.text} ${line.text}`,
    y: (top + line.y) / 2,
    lastY: line.y,
    x: prev.x,
    width: Math.max(prev.width, line.width),
  };
}

/** "* Possession limits are …" style footnotes under a table. */
function isFootnote(line: CellLine): boolean {
  return /^\*\s*\S/.test(line.text) && line.text.length > 12;
}

interface Paragraph {
  readonly text: string;
  readonly top: number;
  readonly bottom: number;
}

function mergeParagraphs(
  lines: readonly CellLine[],
  startsNew: (start: CellLine, prev: CellLine, line: CellLine) => boolean = () => false,
): Paragraph[] {
  const groups: CellLine[][] = [];
  for (const line of lines) {
    const current = groups.at(-1);
    const prev = current?.at(-1);
    const start = current?.[0];
    if (current && start && prev && prev.y - line.y <= WRAP_GAP && !startsNew(start, prev, line)) current.push(line);
    else groups.push([line]);
  }
  return groups.map((ls) => ({
    text: ls
      .map((l) => l.text)
      .join(' ')
      .replace(/([a-z])- (?=[a-z])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim(),
    top: ls[0]?.y ?? 0,
    bottom: ls.at(-1)?.y ?? 0,
  }));
}

/** Drops lines below the table separated by a blank band (ads, captions under the last row). */
function untilGap(lines: readonly CellLine[], lastRowY: number): CellLine[] {
  const kept: CellLine[] = [];
  for (const line of lines) {
    const prev = kept.at(-1);
    if (prev && line.y < lastRowY && prev.lastY - line.y > TITLE_GAP) break;
    kept.push(line);
  }
  return kept;
}

function nearestIndex(anchors: readonly CellLine[], y: number): number {
  let best = 0;
  anchors.forEach((a, idx) => {
    if (Math.abs(a.y - y) < Math.abs((anchors[best]?.y ?? Infinity) - y)) best = idx;
  });
  return best;
}

/**
 * Shares one label band's paragraphs among its rows (anchor indices), in reading order.
 *
 * A band is one merged cell unless its paragraphs fit its rows exactly: every row has exactly
 * one paragraph beside it (their vertical extents meet) and every paragraph sits beside at least
 * one row. Then each row takes its own paragraph ("3 per day" beside Grouse Statewide, another
 * beside Grouse Falconry; turkey's youth note beside the youth row, the gobbler limits beside
 * the two seasons after it). Otherwise every row takes every paragraph: deer's merged cell
 * prints several, one of them below the last row, and bear's footnote sits beside no row.
 */
export function paragraphsByRow(
  band: readonly number[],
  paras: readonly Paragraph[],
  anchors: readonly CellLine[],
): Map<number, Paragraph[]> {
  const beside = (idx: number, para: Paragraph): boolean => {
    const anchor = anchors[idx];
    if (!anchor) return false;
    const rowTop = anchor.y + (anchor.y - anchor.lastY);
    return anchor.lastY <= para.top + ROW_TOLERANCE && rowTop >= para.bottom - ROW_TOLERANCE;
  };
  const own = band.map((idx) => paras.filter((p) => beside(idx, p)));
  const split =
    paras.length > 1 &&
    own.every((list) => list.length === 1) &&
    paras.every((p) => own.some((list) => list.includes(p)));
  return new Map(band.map((idx, i) => [idx, split ? (own[i] ?? []) : [...paras]]));
}

/** The label span (anchor indices) whose vertical extent contains y. */
function spanForY(y: number, spans: readonly number[][], anchors: readonly CellLine[]): number[] {
  return (
    minBy(spans, (span) => {
      const ys = span.map((i) => anchors[i]?.y ?? 0);
      const top = Math.max(...ys) + WRAP_GAP;
      const bottom = Math.min(...ys) - WRAP_GAP;
      return y <= top && y >= bottom ? 0 : Math.min(Math.abs(y - top), Math.abs(y - bottom));
    }) ?? []
  );
}

function minBy<T>(values: readonly T[], score: (v: T) => number): T | undefined {
  let best: T | undefined;
  let bestScore = Infinity;
  for (const v of values) {
    const s = score(v);
    if (s < bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return best;
}

/** Dense 2-D numeric table for the dynamic programs below. */
class Grid {
  private readonly data: Float64Array;
  constructor(
    private readonly cols: number,
    rows: number,
    fill: number,
  ) {
    this.data = new Float64Array(rows * cols).fill(fill);
  }
  get(r: number, c: number): number {
    return this.data[r * this.cols + c] ?? Infinity;
  }
  set(r: number, c: number, v: number): void {
    this.data[r * this.cols + c] = v;
  }
}

/**
 * Splits ordered lines into contiguous (possibly empty) groups, one per anchor.
 * Cost per group = n·|centre − anchor| + w·Σ|line − anchor|: the centre term
 * keeps stacked cells together, the per-line term stops one anchor from
 * swallowing distant lines.
 */
export function assignValueGroups(lines: readonly CellLine[], anchors: readonly CellLine[]): CellLine[][] {
  const n = lines.length;
  const m = anchors.length;
  const ys = lines.map((l) => l.y);
  const groupCost = (from: number, to: number, anchorY: number): number => {
    if (from === to) return 0;
    const center = ((ys[from] ?? 0) + (ys[to - 1] ?? 0)) / 2;
    let spread = 0;
    for (let t = from; t < to; t++) spread += Math.abs((ys[t] ?? 0) - anchorY);
    return (to - from) * Math.abs(center - anchorY) + LINE_DISTANCE_WEIGHT * spread;
  };

  const cost = new Grid(m + 1, n + 1, Infinity);
  const choice = new Grid(m + 1, n + 1, 0);
  cost.set(0, 0, 0);
  for (let j = 1; j <= m; j++) {
    const anchorY = anchors[j - 1]?.y ?? 0;
    for (let i = 0; i <= n; i++) {
      for (let k = 0; k <= i; k++) {
        const prev = cost.get(k, j - 1);
        if (prev === Infinity) continue;
        const c = prev + groupCost(k, i, anchorY);
        if (c < cost.get(i, j)) {
          cost.set(i, j, c);
          choice.set(i, j, k);
        }
      }
    }
  }

  const groups: CellLine[][] = Array.from({ length: m }, () => []);
  let i = n;
  for (let j = m; j >= 1; j--) {
    const k = choice.get(i, j);
    groups[j - 1] = lines.slice(k, i);
    i = k;
  }
  return groups;
}

/**
 * Assigns each label a contiguous, non-empty run of anchors so the label sits
 * at the vertical centre of its run. Returns anchor indices per label.
 * `gapWeight` > 0 rewards placing span boundaries at large vertical gaps
 * (used for band labels, whose bands are separated by visible whitespace).
 */
export function assignLabelSpans(labels: readonly CellLine[], anchors: readonly CellLine[], gapWeight = 0): number[][] {
  const k = labels.length;
  const m = anchors.length;
  if (k === 0) return [];
  if (k >= m) return labels.map((l) => [nearestIndex(anchors, l.y)]);
  const center = (from: number, to: number): number => ((anchors[from]?.y ?? 0) + (anchors[to - 1]?.y ?? 0)) / 2;

  const cost = new Grid(k + 1, m + 1, Infinity);
  const choice = new Grid(k + 1, m + 1, 0);
  cost.set(0, 0, 0);
  for (let j = 1; j <= k; j++) {
    const labelY = labels[j - 1]?.y ?? 0;
    for (let i = j; i <= m; i++) {
      for (let s = j - 1; s < i; s++) {
        const prev = cost.get(s, j - 1);
        if (prev === Infinity) continue;
        const gapBefore = s > 0 ? (anchors[s - 1]?.y ?? 0) - (anchors[s]?.y ?? 0) : 0;
        const c = prev + Math.abs(center(s, i) - labelY) - gapWeight * gapBefore;
        if (c < cost.get(i, j)) {
          cost.set(i, j, c);
          choice.set(i, j, s);
        }
      }
    }
  }

  const spans: number[][] = Array.from({ length: k }, () => []);
  let i = m;
  for (let j = k; j >= 1; j--) {
    const s = choice.get(i, j);
    spans[j - 1] = Array.from({ length: i - s }, (_, idx) => s + idx);
    i = s;
  }
  return spans;
}

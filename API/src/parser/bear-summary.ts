/**
 * Reads Georgia DNR's North Georgia Black Bear Harvest Summary PDF (one page of tables, one page of
 * the zone chart) from its text layer: the county and WMA tables' legal harvest by sex, their
 * subtotal rows, and the chart's legal harvest per bear zone and year.
 *
 * A number is placed in a column only when that is certain:
 * - The subtotal rows fill every column, so their numbers' right edges mark the columns (DNR's
 *   numbers are right-aligned). Each number of a row goes to the column whose edge is nearest,
 *   within half the narrowest gap between columns; a number near none is not the table's (DNR
 *   puts its summary boxes beside and between the tables).
 * - The row must satisfy its own sums: harvest = legal + illegal (female and male), and, for
 *   counties, total mortality = harvest + road-killed (female, male, unknown). Blank cells are 0.
 * - Otherwise (no column edges, two numbers on one edge, sums that don't hold) every placement of
 *   the row's numbers into the columns, in their order, is tried, and the row is kept only if
 *   exactly one placement satisfies its sums. Anything else is left blank for staff to type.
 */
import type { PageText, TextItem } from '../domain/text.js';

/** One table row: legal harvest by sex, null where it couldn't be read with certainty. */
export interface BearSummaryRow {
  readonly name: string;
  readonly female: number | null;
  readonly male: number | null;
}

export interface BearSummaryZone {
  readonly season: number;
  readonly north: number;
  readonly central: number;
  readonly south: number;
}

export interface BearSummaryParse {
  /** The year in the title ("2025 NORTH GEORGIA BLACK BEAR HARVEST SUMMARY"), or null. */
  readonly season: number | null;
  readonly counties: readonly BearSummaryRow[];
  readonly wmas: readonly BearSummaryRow[];
  /** The subtotal rows' legal harvest, null where not read. */
  readonly countySubtotal: { readonly female: number | null; readonly male: number | null };
  readonly wmaSubtotal: { readonly female: number | null; readonly male: number | null };
  /** The chart's years whose zones add up to its Statewide figure (empty when unreadable). */
  readonly zones: readonly BearSummaryZone[];
}

/**
 * The tables' columns, in DNR's order: legal female, legal male, illegal female, illegal male,
 * harvest total, then (counties only) road-killed female, male, unknown, and total mortality.
 */
const COUNTY_COLUMNS = 9;
const WMA_COLUMNS = 5;

/** Items within this many points of each other's baseline are one line. */
const LINE_TOLERANCE = 3;

const TITLE = /(\d{4})\s+NORTH\s+GEORGIA\s+BLACK\s+BEAR\s+HARVEST\s+SUMMARY/i;
const NUMBER = /^\d{1,5}$/;

const right = (i: TextItem): number => i.x + i.width;
const isNumber = (i: TextItem): boolean => NUMBER.test(i.str.trim());

/** Whether a row's cells (blank = 0) satisfy the table's sums. */
function sumsHold(cells: readonly (number | null)[], columns: number): boolean {
  const v = (n: number): number => cells[n] ?? 0;
  if (v(4) !== v(0) + v(1) + v(2) + v(3)) return false;
  return columns === WMA_COLUMNS || v(8) === v(4) + v(5) + v(6) + v(7);
}

/** Every way to pick `k` of `n` columns in order. */
function* orderedPicks(n: number, k: number, from = 0): Generator<number[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= n - k; i++) {
    for (const rest of orderedPicks(n, k - 1, i + 1)) yield [i, ...rest];
  }
}

/** The one placement of `values` (in order) into `columns` cells that satisfies the sums, or null. */
function uniquePlacement(values: readonly number[], columns: number): (number | null)[] | null {
  if (values.length > columns) return null;
  let found: (number | null)[] | null = null;
  for (const pick of orderedPicks(columns, values.length)) {
    const cells: (number | null)[] = Array.from({ length: columns }, () => null);
    pick.forEach((column, i) => (cells[column] = values[i] ?? null));
    if (!sumsHold(cells, columns)) continue;
    if (found) return null; // a second placement: not certain
    found = cells;
  }
  return found;
}

/** Column right edges and how far a number may sit from one. */
interface Columns {
  readonly edges: readonly number[];
  readonly reach: number;
}

function columnsOf(subtotal: readonly TextItem[], count: number): Columns | null {
  if (subtotal.length !== count) return null;
  const edges = subtotal.map(right);
  const gaps = edges.slice(1).map((e, i) => e - (edges[i] ?? 0));
  const narrowest = Math.min(...gaps);
  return narrowest > 0 ? { edges, reach: narrowest / 2 } : null;
}

/** Places a row's numbers: by column edges when they agree with the sums, else the unique placement. */
function place(numbers: readonly TextItem[], columns: Columns | null, count: number): (number | null)[] | null {
  const values = numbers.map((n) => Number(n.str.trim()));
  if (columns) {
    const cells: (number | null)[] = Array.from({ length: count }, () => null);
    let clash = false;
    for (const n of numbers) {
      const distances = columns.edges.map((e) => Math.abs(e - right(n)));
      const nearest = distances.indexOf(Math.min(...distances));
      if (cells[nearest] !== null) clash = true;
      cells[nearest] = Number(n.str.trim());
    }
    if (!clash && sumsHold(cells, count)) return cells;
  }
  return uniquePlacement(values, count);
}

/** Groups items into lines, top of the page first. */
function lines(items: readonly TextItem[]): TextItem[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: TextItem[][] = [];
  for (const item of sorted) {
    const line = out.at(-1);
    const first = line?.[0];
    if (line && first && first.y - item.y <= LINE_TOLERANCE) line.push(item);
    else out.push([item]);
  }
  return out.map((l) => l.sort((a, b) => a.x - b.x));
}

interface TableResult {
  rows: BearSummaryRow[];
  subtotal: { female: number | null; male: number | null };
}

/**
 * One table: its rows lie between its header ("County" / "WMA") and its subtotal row; names sit
 * near the subtotal label's left edge; its numbers end on (or, without edges, between) its columns.
 */
function readTable(
  items: readonly TextItem[],
  header: TextItem,
  label: TextItem,
  rightLimit: number,
  count: number,
): TableResult {
  const inBand = (i: TextItem): boolean => i.x >= label.x - 40 && i.x <= label.x + 25;
  const subtotalItems = items
    .filter((i) => isNumber(i) && Math.abs(i.y - label.y) <= LINE_TOLERANCE && i.x > label.x && i.x < rightLimit)
    .sort((a, b) => a.x - b.x)
    .slice(0, count);
  const columns = columnsOf(subtotalItems, count);
  const belongs = (i: TextItem): boolean => {
    if (!isNumber(i)) return false;
    if (columns) return columns.edges.some((e) => Math.abs(e - right(i)) <= columns.reach);
    return i.x > label.x + 25 && i.x < rightLimit;
  };
  const body = items.filter(
    (i) =>
      i.y < header.y - LINE_TOLERANCE && i.y > label.y + LINE_TOLERANCE && ((inBand(i) && !isNumber(i)) || belongs(i)),
  );

  const rows: BearSummaryRow[] = [];
  let pending: string[] = []; // a name wrapped onto the next line
  for (const line of lines(body)) {
    const names = line.filter((i) => !isNumber(i)).map((i) => i.str.trim());
    const numbers = line.filter(isNumber);
    if (names.length === 0) continue; // numbers without a name aren't a row
    if (numbers.length === 0) {
      pending.push(...names);
      continue;
    }
    const name = [...pending, ...names].join(' ').replace(/\s+/g, ' ');
    pending = [];
    const cells = place(numbers, columns, count);
    rows.push({ name, female: cells ? (cells[0] ?? 0) : null, male: cells ? (cells[1] ?? 0) : null });
  }
  if (pending.length > 0) rows.push({ name: pending.join(' '), female: null, male: null });

  const totals = columns ? subtotalItems.map((i) => Number(i.str.trim())) : null;
  const subtotalHolds = totals !== null && sumsHold(totals, count);
  return {
    rows,
    subtotal: subtotalHolds ? { female: totals[0] ?? null, male: totals[1] ?? null } : { female: null, male: null },
  };
}

const exact = (items: readonly TextItem[], pattern: RegExp): TextItem | undefined =>
  items.find((i) => pattern.test(i.str.trim()));

/** The chart's North, Central and South rows by year; only years that add up to Statewide. */
function readZones(page: PageText, lastYear: number): BearSummaryZone[] {
  const series = (name: string): TextItem[] => {
    for (const line of lines(page.items)) {
      const [first, ...rest] = line;
      if (first?.str.trim() === name && rest.some(isNumber)) return rest.filter(isNumber);
    }
    return [];
  };
  const north = series('North');
  const statewide = series('Statewide');
  if (north.length === 0 || north.length !== statewide.length) return [];
  const centre = (i: TextItem): number => i.x + i.width / 2;
  const first = north[0];
  const last = north.at(-1);
  const step = first && last && north.length > 1 ? (centre(last) - centre(first)) / (north.length - 1) : 0;
  const yearIndex = (i: TextItem): number | null => {
    const distances = north.map((n) => Math.abs(centre(n) - centre(i)));
    const nearest = distances.indexOf(Math.min(...distances));
    return (distances[nearest] ?? Infinity) <= step / 2 ? nearest : null;
  };
  const byYear = (items: readonly TextItem[]): Map<number, number> => {
    const out = new Map<number, number>();
    for (const i of items) {
      const index = yearIndex(i);
      if (index !== null) out.set(index, Number(i.str.trim()));
    }
    return out;
  };
  const central = byYear(series('Central'));
  const south = byYear(series('South'));
  const firstYear = lastYear - north.length + 1;
  const zones: BearSummaryZone[] = [];
  north.forEach((n, index) => {
    const zone = {
      season: firstYear + index,
      north: Number(n.str.trim()),
      central: central.get(index) ?? 0,
      south: south.get(index) ?? 0,
    };
    if (zone.north + zone.central + zone.south === Number(statewide[index]?.str.trim())) zones.push(zone);
  });
  return zones;
}

/** Reads a bear harvest summary's pages (`PdfSource.pages()`). */
export function parseBearSummary(pages: readonly PageText[]): BearSummaryParse {
  const blank = { female: null, male: null };
  const tablePage = pages.find((p) => p.items.some((i) => TITLE.test(i.str)));
  const title = tablePage?.items.map((i) => TITLE.exec(i.str)).find((m) => m);
  const season = title?.[1] ? Number(title[1]) : null;
  const items = tablePage?.items.filter((i) => !i.rotated) ?? [];

  const countyLabel = exact(items, /^County\s*Sub\s*Total$/i);
  const wmaLabel = exact(items, /^WMA\s*Sub\s*Total$/i);
  const countyHeader = exact(items, /^County$/i);
  const wmaHeader = exact(items, /^WMA$/i);

  // The county table ends where the WMA table's names begin, when the WMA table is to its right.
  const wmaNames =
    wmaLabel && wmaHeader
      ? items.filter(
          (i) =>
            !isNumber(i) &&
            i.x >= wmaLabel.x - 40 &&
            i.x <= wmaLabel.x + 25 &&
            i.y < wmaHeader.y - LINE_TOLERANCE &&
            i.y > wmaLabel.y + LINE_TOLERANCE,
        )
      : [];
  const countyLimit =
    wmaLabel && countyLabel && wmaLabel.x > countyLabel.x
      ? Math.min(wmaLabel.x, ...wmaNames.map((i) => i.x))
      : Infinity;
  const counties =
    countyLabel && countyHeader
      ? readTable(items, countyHeader, countyLabel, countyLimit, COUNTY_COLUMNS)
      : { rows: [], subtotal: blank };
  const wmas =
    wmaLabel && wmaHeader
      ? readTable(items, wmaHeader, wmaLabel, Infinity, WMA_COLUMNS)
      : { rows: [], subtotal: blank };

  const chart = pages.find((p) => p !== tablePage && p.items.some((i) => /Bear Harvest/i.test(i.str)));
  return {
    season,
    counties: counties.rows,
    wmas: wmas.rows,
    countySubtotal: counties.subtotal,
    wmaSubtotal: wmas.subtotal,
    zones: chart && season !== null ? readZones(chart, season) : [],
  };
}

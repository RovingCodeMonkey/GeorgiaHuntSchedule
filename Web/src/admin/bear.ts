/**
 * The bear harvest summary's grid form (pure): a season's legal harvest by sex per county and WMA,
 * read from DNR's PDF where certain, typed or pasted for the rest, and the PDF's SubTotal rows the
 * column sums must match. The server checks it again and previews it before anything changes.
 */
import type { SourceFormInput } from './api';

export type BearSummaryInput = Extract<SourceFormInput, { county_table: string }>;
export type BearTable = 'counties' | 'wmas';
export type BearSex = 'female' | 'male';
export interface BearCounts {
  readonly female: number | null;
  readonly male: number | null;
}

export function isBearSummary(input: SourceFormInput): input is BearSummaryInput {
  return 'county_table' in input;
}

const NO_COUNTS: BearCounts = { female: null, male: null };

/**
 * A new season, started from the latest one held: its counties and WMAs with nothing typed (DNR
 * lists the same ones every year), and no zone chart.
 */
export function blankBearSummary(season: number, from: BearSummaryInput | null): BearSummaryInput {
  return {
    season,
    pdf: '',
    county_table: 'all',
    county_subtotal: NO_COUNTS,
    wma_subtotal: NO_COUNTS,
    counties: (from?.counties ?? []).map((c) => ({ county: c.county, ...NO_COUNTS })),
    wmas: (from?.wmas ?? []).map((w) => ({ wma: w.wma, ...NO_COUNTS })),
  };
}

/** The row's name, whichever table it is in. */
export function rowName(row: BearSummaryInput[BearTable][number]): string {
  return 'county' in row ? row.county : row.wma;
}

/** The summary with one cell set (null: blank). */
export function withCount(
  summary: BearSummaryInput,
  table: BearTable,
  index: number,
  sex: BearSex,
  value: number | null,
): BearSummaryInput {
  if (table === 'counties') {
    return { ...summary, counties: summary.counties.map((r, i) => (i === index ? { ...r, [sex]: value } : r)) };
  }
  return { ...summary, wmas: summary.wmas.map((r, i) => (i === index ? { ...r, [sex]: value } : r)) };
}

/** The summary with a SubTotal cell set. */
export function withSubtotal(
  summary: BearSummaryInput,
  table: BearTable,
  sex: BearSex,
  value: number | null,
): BearSummaryInput {
  const key = table === 'counties' ? 'county_subtotal' : 'wma_subtotal';
  return { ...summary, [key]: { ...summary[key], [sex]: value } };
}

/** A table's column sums (blank cells count as 0) and whether they match its SubTotal row. */
export function tableSums(
  summary: BearSummaryInput,
  table: BearTable,
): { female: number; male: number; matches: boolean | null } {
  const rows: readonly BearCounts[] = summary[table];
  const female = rows.reduce((n, r) => n + (r.female ?? 0), 0);
  const male = rows.reduce((n, r) => n + (r.male ?? 0), 0);
  const total = table === 'counties' ? summary.county_subtotal : summary.wma_subtotal;
  const matches = total.female === null || total.male === null ? null : total.female === female && total.male === male;
  return { female, male, matches };
}

/** Rows with a blank cell, by name: what staff still have to type from the PDF. */
export function blankRows(summary: BearSummaryInput, table: BearTable): string[] {
  return summary[table].filter((r) => r.female === null || r.male === null).map(rowName);
}

const loose = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const countOf = (cell: string): number | null | undefined => {
  if (cell === '' || cell === '-') return null;
  return /^\d+$/.test(cell) ? Number(cell) : undefined;
};

/**
 * Fills rows from spreadsheet lines (tabs or commas): a county or WMA name, then legal female and
 * male. Names match either table, ignoring case, spaces and punctuation. Lines that aren't a name
 * and two counts (a header) are skipped; names in neither table are reported.
 */
export function pasteCounts(
  summary: BearSummaryInput,
  text: string,
): { summary: BearSummaryInput; filled: number; unknown: string[] } {
  let next = summary;
  let filled = 0;
  const unknown: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const [name = '', ...values] = (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim());
    const [female, male] = values.slice(0, 2).map(countOf);
    if (values.length < 2 || female === undefined || male === undefined) {
      if (!/female|male/i.test(line)) unknown.push(name);
      continue;
    }
    const tables: BearTable[] = ['counties', 'wmas'];
    const found = tables
      .map((table) => ({ table, index: next[table].findIndex((r) => loose(rowName(r)) === loose(name)) }))
      .find((f) => f.index >= 0);
    if (!found) {
      unknown.push(name);
      continue;
    }
    next = withCount(
      withCount(next, found.table, found.index, 'female', female),
      found.table,
      found.index,
      'male',
      male,
    );
    filled++;
  }
  return { summary: next, filled, unknown };
}

/** The summary with a WMA added (DNR lists a new one) or removed. */
export function withWma(summary: BearSummaryInput, name: string): BearSummaryInput {
  return { ...summary, wmas: [...summary.wmas, { wma: name.trim(), ...NO_COUNTS }] };
}
export function withoutWma(summary: BearSummaryInput, index: number): BearSummaryInput {
  return { ...summary, wmas: summary.wmas.filter((_, i) => i !== index) };
}

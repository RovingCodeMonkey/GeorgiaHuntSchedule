import { writeToBuffer } from '@fast-csv/format';
import ExcelJS from 'exceljs';
import { HUNT_RECORD_COLUMNS, type HuntRecord } from '../domain/hunt.js';

/** Human-readable column headers, in export order. */
const HEADERS: Readonly<Record<(typeof HUNT_RECORD_COLUMNS)[number], string>> = {
  location_type: 'Location Type',
  location_name: 'Location Name',
  counties: 'Counties',
  animal: 'Animal',
  weapon_type: 'Weapon Type',
  start_date: 'Start Date',
  end_date: 'End Date',
  specifications: 'Specifications',
  bag_limit_notes: 'Bag Limit / Notes',
  source_page: 'Source Page',
  source_text: 'Source Text',
};

const LIST_SEPARATOR = '; ';

type Cell = string | number | null;

/** A column appended after the standard ones (e.g. "Distance (mi)" for distance searches). */
export interface ExtraColumn<T> {
  readonly header: string;
  readonly value: (record: T) => Cell;
  readonly width?: number;
}

function toRow<T extends HuntRecord>(record: T, extras: readonly ExtraColumn<T>[]): Cell[] {
  return [
    ...HUNT_RECORD_COLUMNS.map((column) => {
      const value = record[column];
      return Array.isArray(value) ? value.join(LIST_SEPARATOR) : value;
    }),
    ...extras.map((c) => c.value(record)),
  ];
}

/** A formula trigger, possibly after whitespace or control characters a spreadsheet skips. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what it looks for
const FORMULA_START = /^[\s\x00-\x1f]*[=+\-@\t\r]/;

/**
 * Text a spreadsheet would run as a formula (=, +, -, @, tab, carriage return first, even after
 * leading spaces or other control characters, which some spreadsheets skip) gets a leading
 * apostrophe, as OWASP advises for CSV: staff-edited text reaches public exports. XLSX needs no
 * guard, since its cells are typed text.
 */
export function csvSafe(value: Cell): Cell {
  return typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : value;
}

/** CSV with a header row; list fields joined with "; ". */
export async function toCsv<T extends HuntRecord>(
  records: readonly T[],
  extras: readonly ExtraColumn<T>[] = [],
): Promise<Buffer> {
  const header = [...HUNT_RECORD_COLUMNS.map((c) => HEADERS[c]), ...extras.map((c) => c.header)];
  return writeToBuffer([header, ...records.map((r) => toRow(r, extras).map(csvSafe))], {
    headers: false,
    includeEndRowDelimiter: true,
  });
}

/** An additional plain worksheet (e.g. review summaries). */
export interface ExtraSheet {
  readonly name: string;
  readonly columns: readonly { readonly header: string; readonly key: string; readonly width: number }[];
  readonly rows: readonly Readonly<Record<string, string | number>>[];
}

/** XLSX workbook: bold frozen header, auto-filter, real date cells, sensible widths. */
export async function toXlsx<T extends HuntRecord>(
  records: readonly T[],
  title = 'Hunting Seasons',
  extraSheets: readonly ExtraSheet[] = [],
  extras: readonly ExtraColumn<T>[] = [],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'hunt-regs-extractor';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    ...HUNT_RECORD_COLUMNS.map((key) => ({ header: HEADERS[key], key, width: COLUMN_WIDTHS[key] })),
    ...extras.map((c, i) => ({ header: c.header, key: `extra_${String(i)}`, width: c.width ?? 14 })),
  ];

  for (const record of records) {
    sheet.addRow({
      ...Object.fromEntries(HUNT_RECORD_COLUMNS.map((key) => [key, record[key]])),
      ...Object.fromEntries(extras.map((c, i) => [`extra_${String(i)}`, c.value(record)])),
      counties: record.counties.join(LIST_SEPARATOR),
      specifications: record.specifications.join(LIST_SEPARATOR),
      start_date: record.start_date ? isoToDate(record.start_date) : null,
      end_date: record.end_date ? isoToDate(record.end_date) : null,
    });
  }

  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF7' } };
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: HUNT_RECORD_COLUMNS.length + extras.length },
  };
  for (const key of ['start_date', 'end_date'] as const) sheet.getColumn(key).numFmt = 'yyyy-mm-dd';
  for (const key of ['bag_limit_notes', 'source_text'] as const) {
    sheet.getColumn(key).alignment = { wrapText: true, vertical: 'top' };
  }

  for (const extra of extraSheets) {
    const ws = workbook.addWorksheet(extra.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = extra.columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    for (const row of extra.rows) ws.addRow(row);
    ws.getRow(1).font = { bold: true };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: extra.columns.length } };
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const COLUMN_WIDTHS: Readonly<Record<(typeof HUNT_RECORD_COLUMNS)[number], number>> = {
  location_type: 14,
  location_name: 40,
  counties: 30,
  animal: 16,
  weapon_type: 20,
  start_date: 12,
  end_date: 12,
  specifications: 40,
  bag_limit_notes: 60,
  source_page: 8,
  source_text: 60,
};

/** "2026-09-12" → a UTC Date so Excel shows the calendar day regardless of timezone. */
function isoToDate(iso: string): Date {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

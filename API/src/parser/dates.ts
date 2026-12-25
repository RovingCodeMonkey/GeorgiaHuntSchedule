import type { RawDateRange } from '../domain/hunt.js';

/** Month-name prefixes (lower-case) → month number. Longest prefixes are checked first by the tokenizer. */
const MONTHS: readonly (readonly [string, number])[] = [
  ['january', 1],
  ['jan', 1],
  ['february', 2],
  ['feb', 2],
  ['march', 3],
  ['mar', 3],
  ['april', 4],
  ['apr', 4],
  ['may', 5],
  ['june', 6],
  ['jun', 6],
  ['july', 7],
  ['jul', 7],
  ['august', 8],
  ['aug', 8],
  ['september', 9],
  ['sept', 9],
  ['sep', 9],
  ['october', 10],
  ['oct', 10],
  ['november', 11],
  ['nov', 11],
  ['december', 12],
  ['dec', 12],
];

type Token =
  | { readonly kind: 'month'; readonly value: number; readonly start: number; readonly end: number }
  | { readonly kind: 'day'; readonly value: number; readonly start: number; readonly end: number }
  | { readonly kind: 'dash' | 'comma' | 'other'; readonly start: number; readonly end: number };

/** A word takes the point after it, also one printed on the wrong side of the space ("Jan .12"). */
const TOKEN_RE = /([A-Za-z]+)(?:\.|\s\.(?=\d))?|(\d{1,2})(?!\d|\/|%|:\d)|(\s*[-–—]\s*)|(,)|(\S)/g;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    const [, word, day, dash, comma] = m;
    if (word !== undefined) {
      const lower = word.toLowerCase();
      const month = MONTHS.find(([name]) => lower === name)?.[1];
      tokens.push(month ? { kind: 'month', value: month, start, end } : { kind: 'other', start, end });
    } else if (day !== undefined) {
      tokens.push({ kind: 'day', value: Number(day), start, end });
    } else if (dash !== undefined) {
      tokens.push({ kind: 'dash', start, end });
    } else if (comma !== undefined) {
      tokens.push({ kind: 'comma', start, end });
    } else {
      tokens.push({ kind: 'other', start, end });
    }
  }
  return tokens;
}

export interface ParsedDates {
  readonly ranges: RawDateRange[];
  /** Input with the consumed date text removed (for notes). */
  readonly remainder: string;
  /** Number of separate month-led lists found (prose with several lists is ambiguous). */
  readonly lists: number;
  /** Ranges that are impossible (end before start in season order, e.g. a typo "May 16-3"). */
  readonly invalid: readonly RawDateRange[];
}

/**
 * Parses booklet date lists, e.g.
 *   "Sept. 12-Oct. 9, Dec. 1-Jan. 10" → 2 ranges
 *   "Nov. 5-7, 19-21"                 → Nov 5-7, Nov 19-21 (month carries forward)
 *   "Jan. 2, 6, 9"                    → three single days
 * A list must start with a month name; bare numbers before any month are ignored.
 * Explicit years ("Sept. 12, 2026") are dropped — the season year rule assigns them.
 */
export function parseDateList(input: string): ParsedDates {
  const text = input.replace(/,?\s*\b(19|20)\d\d\b/g, '');
  const tokens = tokenize(text);
  const ranges: RawDateRange[] = [];
  const consumed: { start: number; end: number }[] = [];

  let i = 0;
  let month: number | null = null;
  let lists = 0;

  const peek = (offset = 0): Token | undefined => tokens[i + offset];

  /** Reads `[Month] Day`; returns null (without consuming) if not a date. */
  const readDate = (): { month: number; day: number; start: number; end: number } | null => {
    const t = peek();
    if (t?.kind === 'month') {
      const d = peek(1);
      if (d?.kind !== 'day') return null;
      i += 2;
      month = t.value;
      return { month: t.value, day: d.value, start: t.start, end: d.end };
    }
    if (t?.kind === 'day' && month !== null) {
      i += 1;
      return { month, day: t.value, start: t.start, end: t.end };
    }
    return null;
  };

  while (i < tokens.length) {
    const token = peek();
    // A list (re)starts only at a month name.
    if (token?.kind !== 'month') {
      month = null;
      i++;
      continue;
    }

    // Read comma-separated items until something that isn't a date.
    const listStart = i;
    const rangesBefore = ranges.length;
    for (;;) {
      const startDate = readDate();
      if (!startDate) {
        // A month word without a day (e.g. "hogs may be hunted") is not a date; always make progress.
        if (i === listStart) {
          month = null;
          i++;
        }
        break;
      }
      let endDate = startDate;
      if (peek()?.kind === 'dash') {
        const save = i;
        i++;
        const next = readDate();
        if (next) endDate = next;
        else i = save;
      }
      ranges.push({
        start: { month: startDate.month, day: startDate.day },
        end: { month: endDate.month, day: endDate.day },
      });
      consumed.push({ start: startDate.start, end: endDate.end });

      if (peek()?.kind === 'comma') {
        const after = peek(1);
        if (after?.kind === 'day' || after?.kind === 'month') {
          consumed.push({ start: peek()?.start ?? 0, end: peek()?.end ?? 0 });
          i++;
          continue;
        }
      }
      // Tolerate a missing comma before the next month name ("Sept. 12-23 Sept. 27-Oct. 12").
      if (peek()?.kind === 'month' && peek(1)?.kind === 'day') continue;
      break;
    }
    if (ranges.length > rangesBefore) lists++;
  }

  const valid = ranges.filter(isValidRange);
  return {
    ranges: valid.filter(isOrdered),
    remainder: removeSpans(text, consumed),
    lists,
    invalid: valid.filter((r) => !isOrdered(r)),
  };
}

/** Position within the July–June season, so "Dec. 19-Jan. 31" is ordered but "May 16-3" is not. */
function seasonOrdinal(d: { month: number; day: number }): number {
  return ((d.month - 7 + 12) % 12) * 32 + d.day;
}

function isOrdered(r: RawDateRange): boolean {
  return seasonOrdinal(r.start) <= seasonOrdinal(r.end);
}

function isValidRange(r: RawDateRange): boolean {
  return [r.start, r.end].every((d) => d.day >= 1 && d.day <= daysIn(d.month));
}

/** The most days the month can have (29 in February). */
export function daysIn(month: number): number {
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

function removeSpans(text: string, spans: readonly { start: number; end: number }[]): string {
  let out = '';
  let cursor = 0;
  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    if (start < cursor) continue;
    out += text.slice(cursor, start);
    cursor = end;
  }
  out += text.slice(cursor);
  return out
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const MONTH_WORD = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?/gi;

/**
 * Whole-month spans written without days: "during Dec., Jan., & Feb." →
 * Dec 1 – Feb 28. Requires "during"/"in" before a list of two or more months.
 */
export function parseMonthSpan(text: string): RawDateRange | null {
  const m =
    /\b(?:during|in)\s+((?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s*,)?\s*(?:&|and)?\s*){2,})/i.exec(
      text,
    );
  if (!m?.[1]) return null;
  const months = [...m[1].matchAll(MONTH_WORD)]
    .map((w) => MONTHS.find(([name]) => (w[1] ?? '').toLowerCase() === name.slice(0, 3))?.[1])
    .filter((n): n is number => n !== undefined);
  const first = months[0];
  const last = months.at(-1);
  if (first === undefined || last === undefined) return null;
  return { start: { month: first, day: 1 }, end: { month: last, day: last === 2 ? 28 : daysIn(last) } };
}

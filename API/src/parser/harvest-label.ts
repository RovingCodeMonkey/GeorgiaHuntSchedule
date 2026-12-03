/**
 * Parses the free-text hunt labels of the state's harvest summaries, e.g.
 *   "Deer/Bear Firearms Bonus Buck Only Dec 03-Dec 06"
 *   "Deer Firearms Either Sex Youth 09/23 - 09/25 Sign-in"
 *   "Deer Archery Either Sex"                       (no dates: the whole archery season)
 * Pure; the state's words come from the profile.
 */
import type { BookletProfile } from '../config/profile.js';
import type { ParsedHarvestLabel } from '../domain/harvest.js';
import type { SpecificationTag } from '../domain/hunt.js';

export type HarvestLabelResult =
  | { readonly kind: 'ok'; readonly label: ParsedHarvestLabel }
  /** A species we don't store (feral hogs…). */
  | { readonly kind: 'other-species' }
  /** No weapon, or dates that don't make sense. */
  | { readonly kind: 'unparsed' };

const MONTH_WORDS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;

/** "Oct 19 -  Jan 12", "Sept. 21 - Sep 27" */
const NAMED_RANGE = new RegExp(String.raw`\b${MONTH}\s*(\d{1,2})\s*-\s*${MONTH}\s*(\d{1,2})\b`, 'i');
/** "09/23 - 09/25", "1/06-1/07", "10/2/2020-10/4/2020" */
const NUMERIC_RANGE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*-\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;

/** Months from July on belong to the season's first year; January–June to the next. */
const SEASON_SPLIT_MONTH = 7;

interface DayOfYear {
  readonly month: number;
  readonly day: number;
  readonly year: number | null;
}

export function parseHarvestLabel(
  text: string,
  seasonStartYear: number,
  vocabulary: BookletProfile['harvest'],
): HarvestLabelResult {
  const species = vocabulary.species.find((s) => s.pattern.test(text));
  if (!species && vocabulary.otherSpecies.test(text)) return { kind: 'other-species' };
  const animals = species?.animals ?? vocabulary.defaultAnimals;

  const weapon = vocabulary.weapons.find((w) => w.pattern.test(text))?.weapon;
  if (weapon === undefined) return { kind: 'unparsed' };

  const range = findRange(text);
  let startDate: string | null = null;
  let endDate: string | null = null;
  if (range) {
    startDate = toIso(range[0], seasonStartYear);
    endDate = toIso(range[1], seasonStartYear);
    if (startDate === null || endDate === null || endDate < startDate) return { kind: 'unparsed' };
  }

  const tags: SpecificationTag[] = vocabulary.tags.filter((t) => t.pattern.test(text)).map((t) => t.tag);
  return { kind: 'ok', label: { animals, weaponType: weapon, startDate, endDate, tags } };
}

function findRange(text: string): readonly [DayOfYear, DayOfYear] | null {
  const named = NAMED_RANGE.exec(text);
  if (named) {
    return [
      { month: monthNumber(named[1]), day: Number(named[2]), year: null },
      { month: monthNumber(named[3]), day: Number(named[4]), year: null },
    ];
  }
  const numeric = NUMERIC_RANGE.exec(text);
  if (numeric) {
    return [
      { month: Number(numeric[1]), day: Number(numeric[2]), year: fullYear(numeric[3]) },
      { month: Number(numeric[4]), day: Number(numeric[5]), year: fullYear(numeric[6]) },
    ];
  }
  return null;
}

function monthNumber(word: string | undefined): number {
  return MONTH_WORDS.indexOf((word ?? '').slice(0, 3).toLowerCase()) + 1;
}

function fullYear(text: string | undefined): number | null {
  if (text === undefined) return null;
  const n = Number(text);
  return text.length === 2 ? 2000 + n : n;
}

/** ISO date, or null for an impossible day. */
function toIso(d: DayOfYear, seasonStartYear: number): string | null {
  if (d.month < 1 || d.month > 12 || d.day < 1) return null;
  const year = d.year ?? (d.month >= SEASON_SPLIT_MONTH ? seasonStartYear : seasonStartYear + 1);
  const date = new Date(Date.UTC(year, d.month - 1, d.day));
  if (date.getUTCMonth() !== d.month - 1) return null;
  return date.toISOString().slice(0, 10);
}

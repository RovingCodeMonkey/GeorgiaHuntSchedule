import type { BookletProfile } from '../config/profile.js';
import type { MonthDay, SeasonLimit } from '../domain/hunt.js';
import { daysIn, parseDateList } from './dates.js';

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DATE = `${MONTH}\\s*\\d{1,2}(?!\\d)`;

/** Right after the state season: "State seasons through Jan. 1", "State Season after Nov. 11". */
const THROUGH = new RegExp(`^\\s+through\\s+(${DATE})`, 'i');
const AFTER = new RegExp(`^\\s+after\\s+(${DATE})`, 'i');
/** "State seasons except no early antlerless firearms season Oct. 4-5": one of the state's seasons left out. */
const WITHOUT = new RegExp(
  `^\\s+except\\s+no\\s[a-z ]*\\bseason\\s+(${DATE}(?:\\s*[-–]\\s*(?:${MONTH}\\s*)?\\d{1,2})?)`,
  'i',
);
/** "January: Saturdays only during statewide season": the one month it is open. */
const ONE_MONTH = new RegExp(`^\\W*(${MONTH})\\s*[:–—-]\\s`, 'i');

export interface LimitedSeason {
  /** What the text takes off the state season; null when it follows the whole of it. */
  readonly limit: SeasonLimit | null;
  /** The text without the limit's own dates, so that they aren't read as hunt dates. */
  readonly rest: string;
}

/** Reads the limit printed beside a state season, in a hunt line or a box's prose. */
export function readSeasonLimit(text: string, vocab: BookletProfile['listings']): LimitedSeason {
  const season = vocab.stateSeasonText.exec(text);
  if (!season) return { limit: null, rest: text };

  const end = season.index + season[0].length;
  const tail = text.slice(end);
  const month = monthOf(ONE_MONTH.exec(text)?.[1]);
  const through = THROUGH.exec(tail);
  const after = AFTER.exec(tail);
  const without = WITHOUT.exec(tail);
  const lastDay = firstDate(through?.[1]);
  const dayBefore = firstDate(after?.[1]);
  const leftOut = parseDateList(without?.[1] ?? '').ranges;

  const from = dayBefore ? nextDay(dayBefore) : month === null ? null : { month, day: 1 };
  const to = lastDay ?? (month === null ? null : { month, day: lastDayOf(month) });
  const limit: SeasonLimit = {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(leftOut.length > 0 ? { without: leftOut } : {}),
    ...(vocab.lastSplitText.test(season[0]) ? { lastSplit: true } : {}),
  };
  const phrase = lastDay ? through : dayBefore ? after : leftOut.length > 0 ? without : null;
  return {
    limit: Object.keys(limit).length > 0 ? limit : null,
    rest: text.slice(0, end) + tail.slice(phrase?.[0].length ?? 0),
  };
}

function firstDate(text: string | undefined): MonthDay | null {
  return text === undefined ? null : (parseDateList(text).ranges[0]?.start ?? null);
}

function monthOf(word: string | undefined): number | null {
  return word === undefined ? null : (firstDate(`${word} 1`)?.month ?? null);
}

/** February ends on the 28th: a limit never names a day the hunt year may not have. */
function lastDayOf(month: number): number {
  return month === 2 ? 28 : daysIn(month);
}

function nextDay({ month, day }: MonthDay): MonthDay {
  return day < lastDayOf(month) ? { month, day: day + 1 } : { month: (month % 12) + 1, day: 1 };
}

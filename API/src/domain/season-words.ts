/**
 * What the site says while no public-land season is open, in one place for the server's page and the Web
 * (`@ga-hunts/api/season-words`). Pure. The years, days, animals and places come from the data.
 */
import { huntYearLabel } from './addresses.js';
import type { OffSeason, SeasonDates } from './season-phase.js';

/** Where and when the state publishes its new dates (`BookletProfile.regulations`). */
export interface RegulationsInfo {
  /** The month the new booklet usually comes out, by the publisher's own statement ("August"). */
  readonly bookletMonth: string;
  /** The publisher's page about its regulations. */
  readonly url: string;
}

/** The first opening of a hunt year: its day, the animals (at most areas first) and where. */
export interface FirstOpening {
  /** ISO. */
  readonly date: string;
  readonly animals: readonly string[];
  readonly areas: number;
  /** The area's name when there is only one. */
  readonly area: string | null;
}

/** "Duck season", from the word before it in a sentence. */
export const seasonName = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)} season`;

/** The season pages' titles: here and not in `addresses.ts`, which every visitor's first load holds. */
export const seasonsTitle = (stateName: string, season: number | null): string =>
  `${stateName} Hunting Seasons by Animal${season === null ? '' : ` ${huntYearLabel(season)}`}`;
/** `word`: "feral hog" as in "feral hog season". */
export const seasonTitle = (stateName: string, word: string, season: number): string => {
  const animal = word.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  return `${stateName} ${animal} Season ${huntYearLabel(season)}: Dates by WMA`;
};

const DAY_MS = 86_400_000;
const dayStart = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

/** Whole days from one day to another (ISO). */
export const daysBetween = (from: string, to: string): number => (dayStart(to) - dayStart(from)) / DAY_MS;

const format = (iso: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(dayStart(iso));

/** "tomorrow", "in 4 days". */
export function inDays(from: string, to: string): string {
  const days = daysBetween(from, to);
  return days === 1 ? 'tomorrow' : `in ${String(days)} days`;
}

/** An animal inside a sentence: "alligator", "Canada goose". */
const inText = (name: string): string => name.toLowerCase().replace('canada', 'Canada');

/** Animals or weapons as a line of their own: "Squirrel, raccoon, opossum". */
export function namesLine(names: readonly string[]): string {
  const text = names.map(inText).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Two are both named; of more, the two at most areas: "squirrel, raccoon and others". */
function animalsInText(animals: readonly string[]): string {
  const [first = '', second, ...rest] = animals.map(inText);
  if (second === undefined) return first;
  return rest.length > 0 ? `${first}, ${second} and others` : `${first} and ${second}`;
}

export const seasonHeading = (phase: OffSeason, season: number): string =>
  phase === 'ended' ? `The ${huntYearLabel(season)} season has ended` : `The ${huntYearLabel(season)} dates are in`;

export function endedText(stateName: string, dates: SeasonDates, { bookletMonth }: RegulationsInfo): string {
  const closed = format(dates.closes, { month: 'long', day: 'numeric' });
  return (
    `Public-land hunting closed ${closed}. ${stateName} DNR usually releases the new booklet in ${bookletMonth}, and ` +
    `the ${huntYearLabel(dates.season + 1)} dates will be here soon after.`
  );
}

/** `today` null leaves out "in 4 days", for a page kept longer than a day. */
export function beforeText(first: FirstOpening, today: string | null): string {
  const day = format(first.date, { weekday: 'short', month: 'short', day: 'numeric' });
  const wait = today === null ? '' : `, ${inDays(today, first.date)}`;
  const where = first.area ?? `${String(first.areas)} areas`;
  return (
    `Nothing is open on public land yet. The first hunt opens ${day}${wait}: ${animalsInText(first.animals)}, ` +
    `at ${where}.`
  );
}

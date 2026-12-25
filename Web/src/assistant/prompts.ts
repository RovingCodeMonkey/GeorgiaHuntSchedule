/**
 * The prompts hunters paste into their own AI assistant. Pure. A location is never written into one: the assistant asks
 * where the hunter is driving from.
 */
import dayjs from 'dayjs';
import type { AnimalGroup } from '../api/client';
import { HUNT_MARKS, MARK_LABELS, type HuntMark, type MarkView } from '../marks/marks';
import { rutChipLabel, rutFilterAvailable } from '../rut/rut';
import { countyLabel, filterValueLabel, landLabel, radiusLabel } from '../search/chipLabels';
import { seasonLabel } from '../search/format';
import { scopeOf, type ListFilter, type SearchState } from '../search/schema';
import { specialtyFilterLabel } from '../search/specifics';
import type { DateWindow } from '../search/when';

/** What a search's prompt needs beside the search itself. */
export interface SearchPromptFacts {
  /** How many hunts the file holds. */
  readonly hunts: number;
  readonly season: number | null;
  /** The dates searched: "This weekend" as days, so the prompt still means the same tomorrow. */
  readonly dates: DateWindow;
  /** Whether hunts have a distance: the file then has a "Distance (mi)" column. */
  readonly hasDistance: boolean;
  /** Public land id → name. */
  readonly landNames: ReadonlyMap<number, string>;
  readonly groups: readonly AnimalGroup[] | undefined;
  /** The account's "My marks" choice. */
  readonly marks: readonly MarkView[];
}

/**
 * Which search settings the prompt puts in words. Typed against `SearchState`, so a new filter doesn't compile until it
 * is classified here, and a test changes each one marked `true` to see the prompt change. The rest choose no hunts
 * (order, page, view, the calendar's settings) or hold a location (`near`).
 */
export const PROMPT_KEYS = {
  scope: true,
  season: true,
  location_type: true,
  location_name: true,
  public_land: true,
  county: true,
  animal: true,
  animal_group: true,
  weapon: true,
  specification: true,
  specialty: true,
  specialty_only: true,
  land_change: true,
  rut: true,
  when: true,
  start_date: true,
  end_date: true,
  include_undated: true,
  radius_miles: true,
  sort: false,
  page: false,
  page_size: false,
  view: false,
  on: false,
  events: false,
  cal: false,
  period: false,
  mine: false,
  near: false,
  notice: false,
  error: false,
} as const satisfies Record<keyof SearchState, boolean>;

/** For an assistant that reads the downloaded file: what is in it, and what to do with it. */
export function searchPrompt(search: SearchState, facts: SearchPromptFacts): string {
  const { hunts, dates, season } = facts;
  const side = scopeOf(search) === 'public' ? 'public land' : 'statewide';
  const animals = [
    ...(search.animal_group ?? []).map((v) => filterValueLabel('animal_group', v, facts.groups)),
    ...(search.animal ?? []),
  ].map((name) => name.toLowerCase());
  const what = [side, joined(animals, 'and'), hunts === 1 ? 'hunt' : 'hunts'].filter((part) => part !== '').join(' ');
  const open = openWords(dates);
  // Two dates say the year already.
  const year = season === null || (dates.start && dates.end) ? '' : ` in the ${seasonLabel(season)} hunt year`;
  const undated = open !== '' && search.include_undated ? ', and hunts without published dates' : '';
  const filters = otherFilters(search, facts);
  return [
    `The attached file from Georgia Hunting Seasons lists ${hunts.toLocaleString('en-US')} ${what}${open}${year}${undated}.`,
    filters.length > 0 ? `I also filtered by: ${filters.join('; ')}.` : '',
    specialtyWords(search),
    markWords(facts.marks),
    facts.hasDistance ? 'The "Distance (mi)" column is measured from about where I start.' : '',
    'Help me choose between them. Use only the hunts and dates in the file.',
    "Ask me where I am driving from and what matters most, then suggest a plan with each area's name, dates and rules.",
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

/** The filters that the first sentence doesn't say: values of one are alternatives, except where it says "and". */
function otherFilters(search: SearchState, { groups, landNames, hasDistance }: SearchPromptFacts): string[] {
  const labels = (filter: ListFilter): string[] =>
    (search[filter] ?? []).map((v) => filterValueLabel(filter, v, groups));
  const named = (name: string, values: readonly string[], word: 'or' | 'and' = 'or'): string[] =>
    values.length > 0 ? [`${name}: ${joined(values, word)}`] : [];
  return [
    ...named('Location type', labels('location_type')),
    ...named('Location', labels('location_name')),
    ...named(
      'Area',
      (search.public_land ?? []).map((id) => landLabel(id, landNames)),
    ),
    ...named('County', (search.county ?? []).filter(looksLikeCounty).map(countyLabel)),
    ...named('Weapon', labels('weapon')),
    ...named('Hunt specifics', labels('specification'), 'and'),
    ...(scopeOf(search) === 'public' ? named('Land', labels('land_change')) : []),
    ...(search.rut?.length && rutFilterAvailable(search, groups) ? [rutChipLabel(search.rut)] : []),
    ...(hasDistance && search.radius_miles !== undefined
      ? [`${radiusLabel(search.radius_miles)} of where I start`]
      : []),
  ];
}

/**
 * Every other name is checked against the hunt year's own when the page opens; counties aren't, so a link could carry
 * any text into the prompt. Text that can't be a county finds no hunts, so leaving it out changes nothing.
 */
const looksLikeCounty = (name: string): boolean => /^[a-z][a-z .'-]{0,24}$/i.test(name);

/** Specialty hunts are hidden unless picked, which nobody could tell from the file. */
function specialtyWords(search: SearchState): string {
  const kinds = (search.specialty ?? []).map((tag) => specialtyFilterLabel(tag).toLowerCase());
  if (kinds.length === 0) return 'Quota, youth and other specialty hunts are left out.';
  return search.specialty_only
    ? `Only these specialty hunts are in it: ${joined(kinds, 'and')}.`
    : `Of the specialty hunts, only these are in it, beside the regular hunts: ${joined(kinds, 'and')}.`;
}

/** Nothing for the usual choice, which hides only hunts marked Ignored. */
function markWords(show: readonly MarkView[]): string {
  const words = (marks: readonly HuntMark[]): string =>
    joined(
      marks.map((m) => MARK_LABELS[m]),
      'or',
    );
  if (!show.includes('none')) return `It has only hunts I marked ${words(HUNT_MARKS.filter((m) => show.includes(m)))}.`;
  const hidden = HUNT_MARKS.filter((m) => m !== 'ignored' && !show.includes(m));
  return [
    hidden.length > 0 ? `Hunts I marked ${words(hidden)} are left out.` : '',
    show.includes('ignored') ? `It includes hunts I marked ${MARK_LABELS.ignored}.` : '',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

/** " open November 7 to 15, 2026", " open December 28, 2026 to January 3, 2027"; empty for any time. */
function openWords({ start, end }: DateWindow): string {
  const full = (iso: string): string => dayjs(iso).format('MMMM D, YYYY');
  if (start && end) {
    const from = dayjs(start);
    const to = dayjs(end);
    if (start === end) return ` open on ${full(start)}`;
    if (from.year() !== to.year()) return ` open ${full(start)} to ${full(end)}`;
    return ` open ${from.format('MMMM D')} to ${to.format(from.month() === to.month() ? 'D, YYYY' : 'MMMM D, YYYY')}`;
  }
  if (start) return ` open on or after ${full(start)}`;
  if (end) return ` open on or before ${full(end)}`;
  return '';
}

/** "a", "a and b", "a, b and c". */
function joined(words: readonly string[], word: 'or' | 'and'): string {
  const last = words.at(-1) ?? '';
  return words.length <= 1 ? last : `${words.slice(0, -1).join(', ')} ${word} ${last}`;
}

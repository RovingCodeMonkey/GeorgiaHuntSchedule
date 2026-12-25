/**
 * The prompts hunters paste into their own AI assistant. Pure. A location is never written into one: the assistant asks
 * where the hunter is driving from.
 */
import { huntYearLabel } from '@ga-hunts/api/addresses';
import dayjs from 'dayjs';
import type { AnimalGroup } from '../api/client';
import { daysSummary, type DayRange } from '../marks/days';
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

/** What the search sentence starts with, without the trailing punctuation. */
function searchLead(search: SearchState, facts: SearchPromptFacts): {
  readonly what: string;
  readonly open: string;
  readonly year: string;
  readonly undated: string;
  readonly filters: string[];
} {
  const { dates, season } = facts;
  const side = scopeOf(search) === 'public' ? 'public land' : 'statewide';
  const animals = [
    ...(search.animal_group ?? []).map((v) => filterValueLabel('animal_group', v, facts.groups)),
    ...(search.animal ?? []),
  ].map((name) => name.toLowerCase());
  const what = [side, joined(animals, 'and'), facts.hunts === 1 ? 'hunt' : 'hunts'].filter((part) => part !== '').join(' ');
  const open = openWords(dates);
  // Two dates say the year already.
  const year = season === null || (dates.start && dates.end) ? '' : ` in the ${seasonLabel(season)} hunt year`;
  const undated = open !== '' && search.include_undated ? ', and hunts without published dates' : '';
  return { what, open, year, undated, filters: otherFilters(search, facts) };
}

/** For an assistant that reads the downloaded file: what is in it, and what to do with it. */
export function searchPrompt(search: SearchState, facts: SearchPromptFacts): string {
  const { what, open, year, undated, filters } = searchLead(search, facts);
  return [
    `The attached file from Georgia Hunting Seasons lists ${facts.hunts.toLocaleString('en-US')} ${what}${open}${year}${undated}.`,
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

/** For an assistant connected to `/mcp`: the same filters in words, with no file count or location. */
export function connectedSearchPrompt(search: SearchState, facts: SearchPromptFacts): string {
  const side = scopeOf(search) === 'public' ? 'public land' : 'statewide';
  const animals = [
    ...(search.animal_group ?? []).map((v) => filterValueLabel('animal_group', v, facts.groups)),
    ...(search.animal ?? []),
  ].map((name) => name.toLowerCase());
  const what = [side, joined(animals, 'and'), 'hunts'].filter((part) => part !== '').join(' ');
  const { open, year, undated, filters } = searchLead(search, facts);
  return [
    `Use Georgia Hunting Seasons to look at ${what}${open}${year}${undated}.`,
    filters.length > 0 ? `I also filtered by: ${filters.join('; ')}.` : '',
    specialtyWords(search),
    markWords(facts.marks),
    'Help me choose between them. Ask me where I am driving from and what matters most, then build a plan and show it to me before you save anything.',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

// ----- Guide page prompt builder ----------------------------------------------------------------

export type PlanAnimal = 'deer' | 'turkey';
export type PlanDays = 'we' | 'any' | 'dates';
export type PlanMiles = 'any' | '60' | '120';
export type PlanPriority = 'rut' | 'bonus' | 'success' | 'near';
export type PlanPresetId = 'rut' | 'home' | 'week' | 'new';

export interface PlanPromptAnswers {
  readonly animal: PlanAnimal;
  readonly days: PlanDays;
  readonly dates: string;
  readonly miles: PlanMiles;
  readonly town: string;
  readonly priorities: readonly PlanPriority[];
  readonly quota: boolean;
  readonly rules: boolean;
}

export interface PlanPreset {
  readonly id: PlanPresetId;
  readonly label: string;
  readonly set: Omit<PlanPromptAnswers, 'dates' | 'town'>;
}

export const PLAN_PRESETS: readonly PlanPreset[] = [
  {
    id: 'rut',
    label: 'Peak rut and bonus',
    set: { animal: 'deer', days: 'we', miles: 'any', priorities: ['rut', 'bonus'], quota: true, rules: false },
  },
  {
    id: 'home',
    label: 'Close to home',
    set: { animal: 'deer', days: 'we', miles: '60', priorities: ['near', 'success'], quota: false, rules: false },
  },
  {
    id: 'week',
    label: 'A week off',
    set: { animal: 'deer', days: 'dates', miles: 'any', priorities: ['rut', 'success'], quota: false, rules: true },
  },
  {
    id: 'new',
    label: 'New to public land',
    set: { animal: 'deer', days: 'we', miles: '60', priorities: ['near'], quota: false, rules: true },
  },
];

export interface PriorityOption {
  readonly id: PlanPriority;
  readonly label: string;
  readonly promptWord: string;
  readonly deerOnly: boolean;
}

export const PRIORITY_OPTIONS: readonly PriorityOption[] = [
  { id: 'rut', label: 'Peak rut', promptWord: 'time in peak rut', deerOnly: true },
  { id: 'bonus', label: 'Bonus hunts', promptWord: 'bonus hunts', deerOnly: false },
  { id: 'success', label: 'Success rate', promptWord: 'success rate', deerOnly: true },
  { id: 'near', label: 'Short drives', promptWord: 'short drives', deerOnly: false },
];

export const visiblePriorities = (animal: PlanAnimal): readonly PriorityOption[] =>
  PRIORITY_OPTIONS.filter((option) => animal === 'deer' || !option.deerOnly);

const PRIORITY_WORDS: Readonly<Record<PlanPriority, string>> = {
  rut: 'time in peak rut',
  bonus: 'bonus hunts',
  success: 'success rate',
  near: 'short drives',
};

export const DEFAULT_PLAN_ANSWERS: PlanPromptAnswers = {
  animal: 'deer',
  days: 'we',
  dates: 'November 7 to 15',
  miles: 'any',
  town: '',
  priorities: ['rut', 'bonus'],
  quota: true,
  rules: false,
};

/** Builds the season-planning prompt matching `GuideBuilder.html`. Town is pasted client-side only. */
export function planPrompt(answers: PlanPromptAnswers, season: number | null): string {
  const deer = answers.animal === 'deer';
  const seasonText = season === null ? 'the current season' : `the ${huntYearLabel(season)} season`;
  const trimmedDates = answers.dates.trim();
  const trimmedTown = answers.town.trim();
  const daysLine =
    answers.days === 'we'
      ? 'I will mostly hunt weekends.'
      : answers.days === 'any'
        ? 'I can hunt any day of the week.'
        : trimmedDates !== ''
          ? `I can hunt ${trimmedDates}.`
          : 'Ask me which dates I can hunt.';
  const milesLine =
    answers.miles === 'any'
      ? 'Anywhere in the state is fine.'
      : trimmedTown !== ''
        ? `Stay within ${answers.miles} miles of ${trimmedTown}.`
        : `Stay within ${answers.miles} miles of where I leave from (ask me my town).`;
  const wants = answers.priorities.filter((w) => deer || (w !== 'rut' && w !== 'success'));
  const wantsLine =
    wants.length > 1
      ? `What matters most, in order: ${wants.map((w) => PRIORITY_WORDS[w]).join(', then ')}.`
      : wants.length === 1 && wants[0] !== undefined
        ? `What matters most is ${PRIORITY_WORDS[wants[0]]}.`
        : '';
  return [
    `Use Georgia Hunting Seasons to build me a ${deer ? 'deer' : 'spring turkey'} hunt plan for ${seasonText}.`,
    daysLine,
    milesLine,
    wantsLine,
    answers.quota ? 'List quota hunts worth applying for separately, with their deadlines.' : 'Leave out quota hunts.',
    answers.rules ? 'Explain the sign-in, antler and weapon rules at each area.' : '',
    'Ask me if anything is unclear, and show me the plan before you save anything.',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

/** Second Saturday of November in `season` (e.g. `2026` → `"November 14"`). */
export function exampleSeasonSaturday(season: number): string {
  const nov1 = dayjs(`${String(season)}-11-01`);
  const daysToFirstSaturday = (6 - nov1.day() + 7) % 7;
  return nov1.add(daysToFirstSaturday + 7, 'day').format('MMMM D');
}

export interface FollowUpPrompt {
  readonly title: string;
  readonly text: string;
}

export function followUpPrompts(season: number): readonly FollowUpPrompt[] {
  const saturday = exampleSeasonSaturday(season);
  return [
    {
      title: 'Change it',
      text: `I can’t hunt ${saturday}. What is the next best choice for that weekend?`,
    },
    {
      title: 'Check it',
      text: 'For each area, tell me the sign-in, antler and weapon rules, and any notices.',
    },
    {
      title: 'Improve it',
      text: 'Which quota hunts would make this plan better, and when do applications close?',
    },
    {
      title: 'Save it',
      text: 'This looks good. Give me the link to review and save it.',
    },
  ];
}

/** Formats unbooked free day ranges for the `Your dates` input (`"Dec 24–25, Dec 29 – Jan 3"`). */
export function formatFreeDatesForPrompt(ranges: readonly DayRange[]): string {
  return daysSummary(ranges);
}

/** Claude's custom-connector install link (`connectorName` and `connectorUrl` pre-filled). */
export function claudeInstallUrl(assistantUrl: string, name = 'Georgia Hunting Seasons'): string {
  const params = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: name,
    connectorUrl: assistantUrl,
  });
  return `https://claude.ai/customize/connectors?${params.toString()}`;
}

/** Empty Claude chat URL so the prompt and town never enter a link. */
export const CLAUDE_NEW_CHAT_URL = 'https://claude.ai/new';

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

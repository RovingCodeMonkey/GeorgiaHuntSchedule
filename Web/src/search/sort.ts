import type { AnimalGroup } from '../api/client';
import { selectedAnimals } from './animals';
import { scopeOf, SORT_LABELS, type SearchState, type SortKey } from './schema';

export { SORT_LABELS };

export interface SortRule {
  readonly key: SortKey;
  readonly descending: boolean;
}

export function parseSort(tokens: readonly string[] | undefined): SortRule[] {
  return (tokens ?? []).map((t) => ({
    key: (t.startsWith('-') ? t.slice(1) : t) as SortKey,
    descending: t.startsWith('-'),
  }));
}

export function formatSort(rules: readonly SortRule[]): string[] {
  return rules.map((r) => `${r.descending ? '-' : ''}${r.key}`);
}

export interface SortPreset {
  readonly id: string;
  readonly label: string;
  readonly rules: readonly SortRule[];
  /** Needs a search point (distance sorting). */
  readonly needsLocation?: boolean;
  /** Only when the Recommended sort applies (`recommendAvailable`). */
  readonly needsRecommend?: boolean;
  /** Only where antler scores apply (`trophyAvailable`). */
  readonly needsTrophy?: boolean;
  /** What a weighted sort weighs, under its name in the menu (never odds: DESIGN.md rule 9). */
  readonly help?: string;
}

const asc = (key: SortKey): SortRule => ({ key, descending: false });

/** Keys whose first click sorts highest first (harvest figures: the best hunts on top). */
export const DESCENDING_FIRST: ReadonlySet<SortKey> = new Set([
  'recommended',
  'trophy',
  'trophy_success',
  'antlers',
  'last_hunters',
  'last_harvest',
  'last_success',
  'avg_success',
  'nearby_harvest',
]);

/** One-tap sorts; anything else is "Custom" (the advanced builder). */
export const SORT_PRESETS: readonly SortPreset[] = [
  {
    id: 'recommended',
    label: 'Recommended',
    rules: [{ key: 'recommended', descending: true }, asc('start_date')],
    needsRecommend: true,
  },
  {
    id: 'trophy',
    label: 'Trophy bucks',
    rules: [{ key: 'trophy', descending: true }, asc('start_date')],
    needsTrophy: true,
    help: 'Weighs distance and the best buck on record there',
  },
  {
    id: 'trophy_success',
    label: 'Trophy bucks + success',
    rules: [{ key: 'trophy_success', descending: true }, asc('start_date')],
    needsTrophy: true,
    help: 'Weighs distance, the best buck on record and how often hunters take a buck',
  },
  { id: 'nearest', label: 'Nearest', rules: [asc('distance'), asc('start_date')], needsLocation: true },
  { id: 'soonest', label: 'Soonest', rules: [asc('start_date'), asc('location_name')] },
  { id: 'latest', label: 'Latest start', rules: [{ key: 'start_date', descending: true }, asc('location_name')] },
  { id: 'ending', label: 'Ending soonest', rules: [asc('end_date'), asc('location_name')] },
  { id: 'az', label: 'Location A–Z', rules: [asc('location_name'), asc('start_date')] },
  { id: 'animal', label: 'Animal', rules: [asc('animal'), asc('start_date')] },
  {
    id: 'antlers',
    label: 'Best buck on record',
    rules: [{ key: 'antlers', descending: true }, asc('start_date')],
    needsTrophy: true,
  },
  { id: 'success', label: 'Best success rate', rules: [{ key: 'avg_success', descending: true }, asc('start_date')] },
];

/**
 * What decides whether the Recommended sort applies, from the all-years filter options: the animals
 * it rates (`recommendAnimals`, the API's profile) and the animal groups (a group counts as its animals).
 */
export interface RecommendOptions {
  readonly animals: readonly string[];
  readonly groups: readonly AnimalGroup[];
  /** The animals with antler scores (`trophyAnimals`): what the trophy sorts need searched alone. */
  readonly trophyAnimals?: readonly string[] | undefined;
}

/** The sort keys that need antler scores. */
export const TROPHY_KEYS: ReadonlySet<SortKey> = new Set(['trophy', 'trophy_success', 'antlers']);

/**
 * Whether the antler sorts apply: on the public-land side, with only animals that have scores
 * (Deer) searched. Unknown options (still loading) mean no.
 */
export function trophyAvailable(
  search: Pick<SearchState, 'animal' | 'animal_group' | 'scope'>,
  options: RecommendOptions | undefined,
): boolean {
  return recommendAvailable(search, options && { ...options, animals: options.trophyAnimals ?? [] });
}

/**
 * Whether the Recommended sort applies: on the public-land side, with at least one animal searched
 * (alone or through a group) and every one of them rated (Deer, Bear, Turkey). Unknown options
 * (still loading) mean no.
 */
export function recommendAvailable(
  search: Pick<SearchState, 'animal' | 'animal_group' | 'scope'>,
  options: RecommendOptions | undefined,
): boolean {
  if (!options || scopeOf(search) !== 'public') return false;
  const animals = selectedAnimals(search, options.groups);
  if (!animals || animals.length === 0) return false;
  const rated = new Set(options.animals.map((a) => a.toLowerCase()));
  return animals.every((a) => rated.has(a.toLowerCase()));
}

/**
 * What the Recommended sort weighs, for the sort menu. Bear and turkey use harvest around the area,
 * never a chance of success (DESIGN.md rule 9); a mixed selection reads as deer.
 */
export function recommendHelp(
  search: Pick<SearchState, 'animal' | 'animal_group'>,
  options: RecommendOptions | undefined,
): string {
  const animals = (selectedAnimals(search, options?.groups) ?? []).map((a) => a.toLowerCase());
  const only = (animal: string): boolean => animals.length > 0 && animals.every((a) => a === animal);
  if (only('bear')) return 'Weighs distance, bears taken nearby and your marks';
  if (only('turkey')) return 'Weighs distance, gobblers taken nearby and your marks';
  return "Weighs distance, past success and the hunts you've marked";
}

/**
 * The sort when the URL has none: Recommended when it applies, else nearest first with a search
 * point, else soonest.
 */
export function defaultSort(hasLocation: boolean, recommend = false): SortRule[] {
  const id = recommend ? 'recommended' : hasLocation ? 'nearest' : 'soonest';
  const preset = SORT_PRESETS.find((p) => p.id === id);
  return preset ? [...preset.rules] : [];
}

export function matchingPreset(rules: readonly SortRule[]): SortPreset | null {
  return (
    SORT_PRESETS.find(
      (p) =>
        p.rules.length === rules.length &&
        p.rules.every((r, i) => r.key === rules[i]?.key && r.descending === rules[i].descending),
    ) ?? null
  );
}

import { SORT_LABELS, type SortKey } from './schema';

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
}

const asc = (key: SortKey): SortRule => ({ key, descending: false });

/** Keys whose first click sorts highest first (harvest figures: the best hunts on top). */
export const DESCENDING_FIRST: ReadonlySet<SortKey> = new Set([
  'last_hunters',
  'last_harvest',
  'last_success',
  'avg_success',
  'nearby_harvest',
]);

/** One-tap sorts; anything else is "Custom" (the advanced builder). */
export const SORT_PRESETS: readonly SortPreset[] = [
  { id: 'nearest', label: 'Nearest', rules: [asc('distance'), asc('start_date')], needsLocation: true },
  { id: 'soonest', label: 'Soonest', rules: [asc('start_date'), asc('location_name')] },
  { id: 'latest', label: 'Latest start', rules: [{ key: 'start_date', descending: true }, asc('location_name')] },
  { id: 'ending', label: 'Ending soonest', rules: [asc('end_date'), asc('location_name')] },
  { id: 'az', label: 'Location A–Z', rules: [asc('location_name'), asc('start_date')] },
  { id: 'animal', label: 'Animal', rules: [asc('animal'), asc('start_date')] },
  { id: 'success', label: 'Best success rate', rules: [{ key: 'avg_success', descending: true }, asc('start_date')] },
];

/** The sort when the URL has none: nearest first with a search point, else soonest. */
export function defaultSort(hasLocation: boolean): SortRule[] {
  const preset = SORT_PRESETS.find((p) => p.id === (hasLocation ? 'nearest' : 'soonest'));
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

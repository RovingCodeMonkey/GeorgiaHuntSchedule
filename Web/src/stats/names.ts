/**
 * The names search features and actions are counted under ("Sort: Distance, ascending"). Every name comes from a fixed list.
 * Pure. The filters' names are in `picked.ts`.
 */
import type { QuickFilterEntryDto, SearchScope } from '../api/client';
import { SORT_LABELS, VIEW_LABELS, SCOPE_LABELS, type View, type When } from '../search/schema';
import type { SortRule } from '../search/sort';
import { WHEN_LABELS } from '../search/when';

/** Never the dates themselves: "Dates: Pick dates". */
export const whenName = (when: When): string => `Dates: ${WHEN_LABELS[when]}`;

export function sortName(rules: readonly SortRule[]): string | null {
  const [first] = rules;
  if (!first) return null;
  // Recommended has one direction.
  if (first.key === 'recommended') return `Sort: ${SORT_LABELS.recommended}`;
  return `Sort: ${SORT_LABELS[first.key]}, ${first.descending ? 'descending' : 'ascending'}`;
}

export const viewName = (view: View): string => `View: ${VIEW_LABELS[view]}`;
export const scopeName = (scope: SearchScope): string => `Side: ${SCOPE_LABELS[scope]}`;
export const huntYearName = (latest: boolean): string => `Hunt year: ${latest ? 'Latest' : 'Older'}`;
/** A quick filter picks its animal too; the dates and side it also sets weren't asked for. */
export const quickFilterNames = (entry: Pick<QuickFilterEntryDto, 'label' | 'animal'>): string[] => [
  `Quick filter: ${entry.label}`,
  `Animal: ${entry.animal ?? entry.label}`,
];

/** What people do with a hunt or a page, beside searching. */
export const ACTIONS = {
  calendarFile: 'Calendar file',
  exportCsv: 'Export: CSV',
  exportXlsx: 'Export: Excel',
  share: 'Share',
  directions: 'Directions',
  corpsPermit: 'Corps permit link',
  accountCreated: 'Account created',
  guidePromptCopied: 'Assistant guide: prompt copied',
  searchPromptCopied: 'Ask AI from search: prompt copied',
  addToClaude: 'Assistant guide: Add to Claude',
} as const;

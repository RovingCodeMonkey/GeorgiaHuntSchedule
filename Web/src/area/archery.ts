import { ARCHERY_ONLY_TAG } from '../search/specifics';

/**
 * What the area page says about an archery-only area (pure). The API tags the hunts (the booklet's `a` icon): in an
 * area whose notes say "No firearms hunting allowed" every tagged hunt is Archery; elsewhere only some are (deer,
 * or a part of the area), and the booklet's notes say which.
 */
export type ArcheryScope = 'all' | 'some';

interface TaggedHunt {
  readonly weapon_type: string;
  readonly specifications: readonly string[];
}

/** `all` when every tagged hunt of the season is Archery, `some` when not, null without tagged hunts. */
export function archeryScope(hunts: readonly TaggedHunt[]): ArcheryScope | null {
  const tagged = hunts.filter((h) => h.specifications.includes(ARCHERY_ONLY_TAG));
  if (tagged.length === 0) return null;
  return tagged.every((h) => h.weapon_type === 'Archery') ? 'all' : 'some';
}

export const ARCHERY_SCOPE_NOTES: Readonly<Record<ArcheryScope, string>> = {
  all: 'Archery equipment only for its seasons marked "Archery only area".',
  some: 'Archery equipment only for some seasons or part of the area: check the booklet\u2019s notes for which.',
};

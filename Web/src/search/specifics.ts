/**
 * The Specialty hunts and Hunt specifics filters. Specialty hunts (quota, youth, specialty,
 * mobility-impaired, veteran, Hunt & Learn) are left out of the search unless picked (`specialty`,
 * any of), with the regular hunts or, with `specialty_only`, instead of them; Hunt specifics narrow
 * it (`specification`, all of), four of them deer only. The tag lists are the API's
 * (`@ga-hunts/api/vocabulary`). Pure.
 */
import {
  DEER_ONLY_SPECIFIC_TAGS,
  HUNT_SPECIFIC_TAGS,
  SPECIALTY_TAGS,
  SPECIFICATION_TAGS,
} from '@ga-hunts/api/vocabulary';
import type { AnimalGroup } from '../api/client';
import { coversAnimal } from './animals';
import type { SearchState } from './schema';

export type SpecialtyTag = (typeof SPECIALTY_TAGS)[number];
export type HuntSpecificTag = (typeof HUNT_SPECIFIC_TAGS)[number];

export interface SpecialtyChip {
  readonly tag: SpecialtyTag;
  /** The booklet's word, on hunts' badges. */
  readonly label: string;
  /** The filter's own name for it, where it differs ("Specialty" inside "Specialty hunts" says nothing). */
  readonly filterLabel?: string;
  /**
   * A Mantine colour, clear of the location-type colours, the rut's and the CWD yellow. Always
   * beside the chip's name: colour is never the only signal.
   */
  readonly color: string;
}

export interface SpecificChip {
  readonly tag: HuntSpecificTag;
  readonly label: string;
  /** Shown (and applied) only while Deer is among the animals searched. */
  readonly deerOnly: boolean;
}

/** In display order. */
export const SPECIALTY_CHIPS: readonly SpecialtyChip[] = [
  { tag: 'Quota', label: 'Quota', color: 'indigo' },
  { tag: 'Youth', label: 'Youth', color: 'teal' },
  { tag: 'Specialty', label: 'Specialty', filterLabel: 'Other specialty', color: 'pink' },
  { tag: 'Mobility-Impaired', label: 'Mobility impaired', color: 'cyan' },
  { tag: 'Veteran', label: 'Veteran', color: 'violet' },
  { tag: 'Hunt & Learn', label: 'Hunt & Learn', color: 'lime' },
];

/** The tag on hunts in an archery-only area (the booklet's `a` icon). */
export const ARCHERY_ONLY_TAG: HuntSpecificTag = 'Archery Only Area';

/**
 * How the archery-only tag shows on cards, rows and the area page: violet, as archery-only areas are on the area
 * map, with a target icon and its name.
 */
export const ARCHERY_ONLY_BADGE = { label: 'Archery only area', color: 'violet' } as const;

const DEER_ONLY: readonly string[] = DEER_ONLY_SPECIFIC_TAGS;

/**
 * The deer bag rules (Bonus, Antler restricted, Antlerless only, Buck only): which deer a hunter may
 * take, and whether one counts against the season limit. They are the API's deer-only specifics, in
 * its order.
 */
export type BagRuleTag = (typeof DEER_ONLY_SPECIFIC_TAGS)[number];
export const BAG_RULE_TAGS: readonly BagRuleTag[] = DEER_ONLY_SPECIFIC_TAGS;

/**
 * How a bag rule shows wherever tags do: filled deep red, white text (at least 4.5:1, pinned by a
 * test), its own icon, first in the row. No other badge is filled red; CWD is filled yellow.
 */
export const BAG_RULE_BADGE = { color: 'red.9', variant: 'filled' } as const;

export function isBagRuleTag(tag: string): tag is BagRuleTag {
  return DEER_ONLY.includes(tag);
}

/** The tags with the bag rules first (in the API's order), then the rest as they were. */
export function bagRulesFirst(tags: readonly string[]): string[] {
  return [...BAG_RULE_TAGS.filter((t) => tags.includes(t)), ...tags.filter((t) => !isBagRuleTag(t))];
}

const SPECIFIC_LABELS: Readonly<Record<HuntSpecificTag, string>> = {
  Bonus: 'Bonus',
  'Antler Restricted': 'Antler restricted',
  'Antlerless Only': 'Antlerless only',
  'Buck Only': 'Buck only',
  'Archery Only Area': 'Archery only',
  'Dog Hunting': 'Dog hunting',
};

/** In display order (the API's); which ones are deer only is the API's list too. */
export const SPECIFIC_CHIPS: readonly SpecificChip[] = HUNT_SPECIFIC_TAGS.map((tag) => ({
  tag,
  label: SPECIFIC_LABELS[tag],
  deerOnly: DEER_ONLY.includes(tag),
}));

export const SPECIALTY_HELP = 'Quota, youth and other specialty hunts are hidden unless you pick them.';

/** The help under the Specialty hunts switch, once a kind is picked. */
export const SPECIALTY_MODE_HELP = {
  also: 'Regular hunts, plus the kinds picked.',
  only: 'Just the kinds picked, no regular hunts.',
} as const;

/** A specialty kind's name in the filter ("Other specialty"), by tag. */
export function specialtyFilterLabel(tag: string): string {
  const chip = SPECIALTY_CHIPS.find((c) => c.tag === tag);
  return chip?.filterLabel ?? chip?.label ?? tag;
}

/**
 * "Only these" needs a kind: without one it is dropped (a hand-edited link, the last chip removed,
 * a year without that kind), so the next pick starts with regular hunts again.
 */
export function withoutStaleSpecialtyOnly<T extends { specialty?: string[]; specialty_only?: true }>(search: T): T {
  if (search.specialty_only === undefined || (search.specialty?.length ?? 0) > 0) return search;
  return { ...search, specialty_only: undefined };
}

/** The values of `allowed` named in `values` (case-insensitive), in `allowed`'s spelling, once each. */
export function canonicalTags<T extends string>(values: readonly string[], allowed: readonly T[]): T[] {
  const byLower = new Map(allowed.map((a) => [a.toLowerCase(), a]));
  const out: T[] = [];
  for (const value of values) {
    const tag = byLower.get(value.toLowerCase());
    if (tag !== undefined && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Every specification tag the booklet has (old links may carry any of them). */
export const ALL_SPECIFICATION_TAGS: readonly string[] = SPECIFICATION_TAGS;

/**
 * An old link's `specification` meant "only these hunts" for every tag. Specialty tags there move
 * to `specialty` (the link's hunts still show, with the regular ones); tags that are no longer
 * filters (Sign-in Required, State Season…) drop out one by one.
 */
export function migrateSpecifications<T extends { specification?: string[]; specialty?: string[] }>(search: T): T {
  const given = search.specification ?? [];
  if (given.length === 0) return search;
  const moved = canonicalTags(given, SPECIALTY_TAGS);
  const kept = canonicalTags(given, HUNT_SPECIFIC_TAGS);
  if (moved.length === 0 && kept.length === given.length) return search;
  const specialty = canonicalTags([...(search.specialty ?? []), ...moved], SPECIALTY_TAGS);
  return {
    ...search,
    specification: kept.length > 0 ? kept : undefined,
    specialty: specialty.length > 0 ? specialty : undefined,
  };
}

/**
 * Whether the deer-only specifics apply: true, false, or null while a picked group isn't known (the
 * caller then keeps them).
 */
export function deerSpecificsAvailable(
  search: Pick<SearchState, 'animal' | 'animal_group'>,
  groups: readonly AnimalGroup[] | undefined,
): boolean | null {
  return coversAnimal(search, groups, 'deer');
}

/** The URL without deer-only specifics once Deer is no longer among the animals searched. */
export function withoutStaleSpecifics<T extends SearchState>(search: T, groups: readonly AnimalGroup[] | undefined): T {
  const picked = search.specification ?? [];
  if (!picked.some((t) => DEER_ONLY.includes(t)) || deerSpecificsAvailable(search, groups) !== false) return search;
  const kept = picked.filter((t) => !DEER_ONLY.includes(t));
  return { ...search, specification: kept.length > 0 ? kept : undefined };
}

/** The Specialty chips the year and side have (`filterOptions.specifications`). */
export function visibleSpecialty(available: readonly string[]): SpecialtyChip[] {
  return SPECIALTY_CHIPS.filter((c) => available.includes(c.tag));
}

/** The Hunt specifics chips the year and side have; deer-only ones only with Deer. */
export function visibleSpecifics(available: readonly string[], withDeer: boolean): SpecificChip[] {
  return SPECIFIC_CHIPS.filter((c) => available.includes(c.tag) && (withDeer || !c.deerOnly));
}

/** A Specialty pick as an active-filter chip: "Also: Quota" (it adds hunts, unlike other filters). */
export function specialtyChipLabel(tag: string): string {
  return `Also: ${specialtyFilterLabel(tag)}`;
}

/** "Only these" as one active-filter chip: "Only: Quota, youth". */
export function onlySpecialtyChipLabel(tags: readonly string[]): string {
  return `Only: ${tags.map((t, i) => (i === 0 ? specialtyFilterLabel(t) : specialtyFilterLabel(t).toLowerCase())).join(', ')}`;
}

/** A Hunt specifics pick as an active-filter chip ("Archery only", not the tag). */
export function specificChipLabel(tag: string): string {
  return SPECIFIC_CHIPS.find((c) => c.tag === tag)?.label ?? tag;
}

/** Every Specialty tag, for "Include specialty hunts" (the empty state's fix). */
export const ALL_SPECIALTY: readonly SpecialtyTag[] = SPECIALTY_TAGS;

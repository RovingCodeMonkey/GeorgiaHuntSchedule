/**
 * The names search features are counted under ("Animal: Deer"). Every name comes from a fixed list: a value that isn't in
 * one (typed into an address) has no name, so it can't be sent. Pure.
 */
import type { FilterOptions, QuickFilterEntryDto, SearchScope } from '../api/client';
import { LAND_CHANGE_CHIPS, LAND_CHANGE_KINDS } from '../lands/changes';
import { RUT_STAGE_KEYS, rutStageLabel } from '../rut/rut';
import { SORT_LABELS, VIEW_LABELS, SCOPE_LABELS, type SearchState, type View, type When } from '../search/schema';
import type { SortRule } from '../search/sort';
import { SPECIALTY_CHIPS, SPECIFIC_CHIPS, specialtyFilterLabel } from '../search/specifics';
import { WHEN_LABELS } from '../search/when';

type Lists = Pick<FilterOptions, 'animals' | 'animalGroups' | 'weaponTypes'>;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The values a change picks that weren't picked before (taking a pick away counts nothing). */
function added<T extends string | number>(before: readonly T[] | undefined, after: readonly T[] | undefined): T[] {
  return (after ?? []).filter((v) => !(before ?? []).includes(v));
}

/** `values` as `known` has them; the others are dropped. */
function named<T extends string>(values: readonly string[], known: readonly T[]): T[] {
  return known.filter((k) => values.some((v) => same(k, v)));
}

/**
 * What a change to the search picks, by name. Dates, sort, view and side have controls of their own that count
 * (`whenName`, `sortName`…): a patch also sets those in passing. `lists` (all years' options) undefined: animals and
 * weapons go uncounted.
 */
export function pickedNames(before: SearchState, patch: Partial<SearchState>, lists: Lists | undefined): string[] {
  const groups = lists?.animalGroups ?? [];
  // Unticking one animal of a whole group leaves the group's others picked one by one: not the user's picks.
  const left = groups.filter(
    (g) => 'animal_group' in patch && added(patch.animal_group, before.animal_group).includes(g.key),
  );
  const animals = added(before.animal, patch.animal).filter(
    (a) => !left.some((g) => g.animals.some((b) => same(a, b))),
  );
  const pickedGroups = added(before.animal_group, patch.animal_group);
  const specialty = added(before.specialty, patch.specialty);
  const specifics = added(before.specification, patch.specification);
  return [
    ...groups.filter((g) => pickedGroups.some((k) => same(k, g.key))).map((g) => `Animal: ${g.label}`),
    ...named(animals, lists?.animals ?? []).map((a) => `Animal: ${a}`),
    ...named(added(before.weapon, patch.weapon), lists?.weaponTypes ?? []).map((w) => `Weapon: ${w}`),
    ...named(added(before.rut, patch.rut), RUT_STAGE_KEYS).map((s) => `Rut: ${rutStageLabel(s)}`),
    ...SPECIFIC_CHIPS.filter((c) => specifics.includes(c.tag)).map((c) => `Hunt specifics: ${c.label}`),
    ...named(added(before.land_change, patch.land_change), LAND_CHANGE_KINDS).map(
      (k) => `Hunt specifics: ${LAND_CHANGE_CHIPS[k]}`,
    ),
    ...SPECIALTY_CHIPS.filter((c) => specialty.includes(c.tag)).map((c) => `Specialty: ${specialtyFilterLabel(c.tag)}`),
    ...(patch.specialty_only && !before.specialty_only ? ['Specialty: Only these'] : []),
    // Where people hunt stays out: only that a place, a county or a distance was used.
    ...(added(before.location_name, patch.location_name).length + added(before.public_land, patch.public_land).length >
    0
      ? ['Location: Place']
      : []),
    ...(added(before.county, patch.county).length > 0 ? ['Location: County'] : []),
    ...(patch.radius_miles !== undefined && patch.radius_miles !== before.radius_miles ? ['Location: Distance'] : []),
  ];
}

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
} as const;

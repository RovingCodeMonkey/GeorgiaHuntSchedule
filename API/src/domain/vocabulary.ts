/**
 * Fixed vocabularies, dependency-free so the Web app can import them (`@ga-hunts/api/vocabulary`)
 * for pickers. `domain/hunt.ts` builds its Zod enums from these lists.
 */

export const LOCATION_TYPES = ['Statewide', 'County Zone', 'WMA', 'PFA', 'VPA', 'State Park', 'Federal Land'] as const;

/**
 * The public search has two separate sides: hunts on public land, and statewide rules (statewide
 * seasons, deer and bear zones, county lists such as Extended Archery Counties). These location
 * types make up the statewide side; every other type, including any added later, is public land.
 */
export const STATEWIDE_LOCATION_TYPES = [
  'Statewide',
  'County Zone',
] as const satisfies readonly (typeof LOCATION_TYPES)[number][];

export const SEARCH_SCOPES = ['public', 'statewide'] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

/** Canonical specification tags decoded from icons and inline text. */
export const SPECIFICATION_TAGS = [
  'Quota',
  'Bonus',
  'Specialty',
  'Youth',
  'Veteran',
  'Mobility-Impaired',
  'Hunt & Learn',
  'Sign-in Required',
  'Either-Sex',
  'Either-Sex Last Day',
  'Either-Sex Last Two Days',
  'Antlerless Only',
  'Antlerless Last Day',
  'Buck Only',
  'Bear Only',
  'Antler Restricted',
  'Archery Only Area',
  'Dog Hunting',
  'Night Hunting Only',
  'Shooting Hours End at Noon',
  /** Added in post-processing only: dates cloned from the statewide season. */
  'State Season',
  /** The booklet gives no dates (e.g. "see refuge website"). */
  'Dates Not Published',
] as const;

type SpecificationTagName = (typeof SPECIFICATION_TAGS)[number];

/**
 * Restricted hunts (draw, age, ability or service): the public search leaves them out unless the
 * hunter picks them (`hide_specialty` plus `specialty`, any of).
 */
export const SPECIALTY_TAGS = [
  'Quota',
  'Youth',
  'Specialty',
  'Mobility-Impaired',
  'Veteran',
  'Hunt & Learn',
] as const satisfies readonly SpecificationTagName[];

/** The public search's narrowing tags ("Hunt specifics"): a hunt must carry every one picked. */
export const HUNT_SPECIFIC_TAGS = [
  'Bonus',
  'Antler Restricted',
  'Antlerless Only',
  'Buck Only',
  'Archery Only Area',
  'Dog Hunting',
] as const satisfies readonly SpecificationTagName[];

/** Hunt specifics that only deer hunts carry: they apply only while Deer is among the animals searched. */
export const DEER_ONLY_SPECIFIC_TAGS = [
  'Bonus',
  'Antler Restricted',
  'Antlerless Only',
  'Buck Only',
] as const satisfies readonly (typeof HUNT_SPECIFIC_TAGS)[number][];

/** What the booklet prints when it names no animal or weapon; never a public filter choice. */
export const NOT_SPECIFIED = 'Not Specified';

/** A public search's `season` for the newest hunt year held, given alone. No season at all still means every year. */
export const LATEST_SEASON = 'latest';

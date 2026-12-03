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

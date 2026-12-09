import type { LocationType } from './hunt.js';

/** Reference data for one public land (from the locations file / the PublicLand table). */
export interface LocationInfo {
  readonly name: string;
  /** `areaKey(name)`: stable identity used to match booklet names. */
  readonly key: string;
  /** Deer zone colours covering the area (e.g. ["Orange", "Green"]). */
  readonly zones: readonly string[];
  readonly counties: readonly string[];
  /** Representative point (decimal degrees), when known. */
  readonly position: { readonly lat: number; readonly lon: number } | null;
  /** The land's location type, when known (stored lands; the locations file has none). */
  readonly locationType?: LocationType | null;
}

/** Name lookup over locations, tolerant of booklet spelling variants. */
export interface LocationIndex {
  readonly all: readonly LocationInfo[];
  /**
   * The land a booklet listing names, or null. `locationType` is the listing's: a sub-area matched
   * by its land's name must be listed as the same type (a Federal Land listing never links to a WMA).
   */
  find(areaName: string, locationType?: LocationType): LocationInfo | null;
}

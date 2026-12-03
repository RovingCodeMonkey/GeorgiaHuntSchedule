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
}

/** Name lookup over locations, tolerant of booklet spelling variants. */
export interface LocationIndex {
  readonly all: readonly LocationInfo[];
  find(areaName: string): LocationInfo | null;
}

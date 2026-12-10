import type { AreaKind, LandAreaDto } from '../api/client';

/**
 * DNR's designated areas inside a land (no-hunting zones, archery-only areas, refuges), as the area
 * page draws them. Pure. The colour carries the kind; the legend always names DNR's own designations.
 */

/** Fill and edge colour per kind: red stays out, orange is restricted, violet archery, grey the rest. */
export const AREA_KIND_COLORS: Readonly<Record<AreaKind, string>> = {
  'no-hunting': '#d6336c',
  restricted: '#f08c00',
  archery: '#7048e8',
  other: '#868e96',
};

/** The legend's heading per kind, most binding first. */
export const AREA_KIND_LABELS: Readonly<Record<AreaKind, string>> = {
  'no-hunting': 'No hunting',
  restricted: 'Restricted',
  archery: 'Archery only',
  other: 'Other areas',
};

const KIND_ORDER: readonly AreaKind[] = ['no-hunting', 'restricted', 'archery', 'other'];

/** Under the legend: DNR's map marks the areas, the booklet sets the rules. */
export const AREAS_NOTE =
  'Areas as marked on Georgia DNR’s hunting map. The booklet’s rules for this area apply; check them before you go.';

export interface AreaLegendEntry {
  readonly kind: AreaKind;
  readonly label: string;
  readonly color: string;
  /** DNR's designations of this kind on the land, sorted, each once. */
  readonly designations: readonly string[];
}

/** The kinds a land's areas use, most binding first; empty without areas. */
export function areaLegend(areas: readonly LandAreaDto[]): AreaLegendEntry[] {
  return KIND_ORDER.flatMap((kind) => {
    const designations = [...new Set(areas.filter((a) => a.kind === kind).map((a) => a.designation))].sort();
    return designations.length === 0
      ? []
      : [{ kind, label: AREA_KIND_LABELS[kind], color: AREA_KIND_COLORS[kind], designations }];
  });
}

/** One area's popup line: "Lake Russell · No Hunting Zone", or the designation alone. */
export function areaLabel(area: Pick<LandAreaDto, 'name' | 'designation'>): string {
  return area.name === null || area.name === area.designation ? area.designation : `${area.name} · ${area.designation}`;
}

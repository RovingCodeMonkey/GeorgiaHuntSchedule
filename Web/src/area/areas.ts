import type { AreaKind, LandAreaDto, LandOutlineDto } from '../api/client';

/**
 * Designated areas inside a land, as the area page draws them: DNR's (no-hunting zones, archery-only
 * areas, refuges) or a Corps lake's hunting areas read off the project's maps. Pure. The colour carries
 * the kind; the legend always names the publisher's own designations.
 */

/**
 * Fill and edge colour per kind: red stays out, orange is restricted, violet archery, green a Corps
 * hunting area, grey the rest.
 */
export const AREA_KIND_COLORS: Readonly<Record<AreaKind, string>> = {
  'no-hunting': '#d6336c',
  restricted: '#f08c00',
  archery: '#7048e8',
  hunting: '#2f9e44',
  other: '#868e96',
};

/** The legend's heading per kind, most binding first. */
export const AREA_KIND_LABELS: Readonly<Record<AreaKind, string>> = {
  'no-hunting': 'No hunting',
  restricted: 'Restricted',
  archery: 'Archery only',
  hunting: 'Hunting area',
  other: 'Other areas',
};

const KIND_ORDER: readonly AreaKind[] = ['no-hunting', 'restricted', 'archery', 'hunting', 'other'];

/** Under the legend: DNR's map marks the areas, the booklet sets the rules. */
export const AREAS_NOTE =
  'Areas as marked on Georgia DNR’s hunting map. The booklet’s rules for this area apply; check them before you go.';

/** Under the legend of a Corps lake's hunting areas: the project's maps mark them, its rules apply. */
export const CORPS_AREAS_NOTE =
  'Areas as marked on the Corps of Engineers’ hunting maps. Hunting is allowed only inside them, with the project’s permit and rules; check them before you go.';

/** Under the legend of a Corps lake whose map marks only the exceptions on land open around it. */
export const CORPS_MARKED_NOTE =
  'Areas as marked on the Corps of Engineers’ hunting map: the exceptions on the project’s land. Its permit and rules apply; check them before you go.';

/** The note under the legend, by who marked the areas. */
export function areasNote(outline: Pick<LandOutlineDto, 'basis'> | null): string {
  switch (outline?.basis) {
    case 'corps-areas':
    case 'corps-approx':
      return CORPS_AREAS_NOTE;
    case 'corps':
      return CORPS_MARKED_NOTE;
    default:
      return AREAS_NOTE;
  }
}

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

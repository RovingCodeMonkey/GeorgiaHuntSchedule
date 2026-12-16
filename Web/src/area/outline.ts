import type { LandOutlineDto } from '../api/client';

/**
 * The area page's line about its map boundary: who published it, and, when it is a guess, what it
 * really shows. Null without a published outline (staff shapes, or a pin only).
 */
export function outlineNote(source: LandOutlineDto | null): string | null {
  if (!source) return null;
  switch (source.basis) {
    case 'own':
      return source.source === 'dod'
        ? `Boundary: the whole post (${source.source_label}). Only the training areas the post opens for hunting are huntable: check them in iSportsman.`
        : `Boundary: ${source.source_label}`;
    case 'parent':
      return `The outline shows all of ${source.parent ?? 'the larger area'} (${source.source_label}); this area's own boundary isn't published.`;
    case 'split':
      return `Approximate boundary: part of the ${source.parent ?? 'larger'} outline (${source.source_label}).`;
    case 'corps':
      return `Corps land around the lake, worked out from federal maps (${source.source_label}). Where you may hunt on it is the project’s to say: check its rules and hunting map.`;
    case 'corps-areas':
      return `Boundary: the project’s hunting areas, from the Corps of Engineers’ hunting maps (${source.source_label}). Hunting is allowed only inside them; the project’s permit and rules apply.`;
    case 'corps-approx':
      return `Approximate boundary: the project’s hunting areas, fitted to the Corps of Engineers’ hunting maps (${source.source_label}). Close, not exact: hunting is allowed only inside the areas the project marks, and its permit and rules apply.`;
    case 'outside':
      return `The forest’s land outside the WMAs in it, worked out from federal maps (${source.source_label}). The WMAs have their own pages and rules.`;
  }
}

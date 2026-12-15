import type { LandOutlineDto } from '../api/client';

/**
 * The area page's line about its map boundary: who published it, and, when it is a guess, what it
 * really shows. Null without a published outline (staff shapes, or a pin only).
 */
export function outlineNote(source: LandOutlineDto | null): string | null {
  if (!source) return null;
  switch (source.basis) {
    case 'own':
      return `Boundary: ${source.source_label}`;
    case 'parent':
      return `The outline shows all of ${source.parent ?? 'the larger area'} (${source.source_label}); this area's own boundary isn't published.`;
    case 'split':
      return `Approximate boundary: part of the ${source.parent ?? 'larger'} outline (${source.source_label}).`;
    case 'corps':
      return `Corps land around the lake, worked out from federal maps (${source.source_label}). Only the project’s designated hunting areas are open: see its hunting map.`;
  }
}

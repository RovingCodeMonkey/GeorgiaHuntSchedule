import type { OutlineSource, StoredLandOutline } from '../api/client';
import type { PublicLandDetail } from './api';

/** Who published an outline, as the admin pages name it. */
export const OUTLINE_SOURCE_LABELS: Readonly<Record<OutlineSource, string>> = {
  'ga-dnr-wma': 'Georgia DNR hunting map',
  'ga-dnr': 'Georgia DNR (2018)',
  'pad-us': 'USGS PAD-US',
  usace: 'US Army Corps of Engineers',
};

/** Geometry sources only the system writes: the locations-file point and the published outline. */
export const SEED_SOURCE = 'seed';
const SYSTEM_SOURCES: ReadonlySet<string> = new Set(['csv', SEED_SOURCE]);

/**
 * A land's boundary as the lands list shows it: its own published outline, a guessed one (its parent
 * WMA's or a clipped outline), one worked out from federal maps (a Corps lake's land), staff's shapes,
 * or none (a pin only, also when staff hid the outline).
 */
export const OUTLINE_STATES = ['published', 'guessed', 'derived', 'staff', 'none'] as const;
export type OutlineState = (typeof OUTLINE_STATES)[number];

export const OUTLINE_STATE_LABELS: Readonly<Record<OutlineState, string>> = {
  published: 'Published',
  guessed: 'Guessed',
  derived: 'Worked out',
  staff: 'Staff',
  none: 'None',
};

export function outlineState(land: PublicLandDetail): OutlineState {
  if (land.geometries.some((g) => !SYSTEM_SOURCES.has(g.source))) return 'staff';
  if (!land.outline?.shown) return 'none';
  if (land.outline.basis === 'own') return 'published';
  return land.outline.basis === 'corps' ? 'derived' : 'guessed';
}

/** The `seed` row's name on the edit page: "Published outline (Georgia DNR)". */
export function seedSourceLabel(outline: StoredLandOutline | null): string {
  return outline ? `Published outline (${OUTLINE_SOURCE_LABELS[outline.source]})` : 'Published outline';
}

/** What a guessed outline really shows; null for a land's own. */
export function guessCaption(outline: StoredLandOutline | null): string | null {
  if (!outline || outline.basis === 'own') return null;
  if (outline.basis === 'corps') {
    return 'It is the Corps land around the lake, worked out from federal maps: the project’s land minus the water, its recreation areas and other public lands. Upload the project’s hunting areas if you have them.';
  }
  const of = outline.parent ?? 'a larger area';
  return outline.basis === 'parent'
    ? `It shows all of ${of}: this area's own boundary isn't published. Upload its boundary if you have one.`
    : `It is part of the ${of} outline, cut at a dividing line. Upload a better boundary if you have one.`;
}

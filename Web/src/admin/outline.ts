import type { OutlineSource, StoredLandOutline } from '../api/client';
import type { PublicLandDetail } from './api';

/** Who published an outline, as the admin pages name it. */
export const OUTLINE_SOURCE_LABELS: Readonly<Record<OutlineSource, string>> = {
  'ga-dnr-wma': 'Georgia DNR hunting map',
  'ga-dnr': 'Georgia DNR (2018)',
  'pad-us': 'USGS PAD-US',
};

/** Geometry sources only the system writes: the locations-file point and the published outline. */
export const SEED_SOURCE = 'seed';
const SYSTEM_SOURCES: ReadonlySet<string> = new Set(['csv', SEED_SOURCE]);

/**
 * A land's boundary as the lands list shows it: its own published outline, a guessed one (its parent
 * WMA's or a clipped outline), staff's shapes, or none (a pin only, also when staff hid the outline).
 */
export const OUTLINE_STATES = ['published', 'guessed', 'staff', 'none'] as const;
export type OutlineState = (typeof OUTLINE_STATES)[number];

export const OUTLINE_STATE_LABELS: Readonly<Record<OutlineState, string>> = {
  published: 'Published',
  guessed: 'Guessed',
  staff: 'Staff',
  none: 'None',
};

export function outlineState(land: PublicLandDetail): OutlineState {
  if (land.geometries.some((g) => !SYSTEM_SOURCES.has(g.source))) return 'staff';
  if (!land.outline?.shown) return 'none';
  return land.outline.basis === 'own' ? 'published' : 'guessed';
}

/** The `seed` row's name on the edit page: "Published outline (Georgia DNR)". */
export function seedSourceLabel(outline: StoredLandOutline | null): string {
  return outline ? `Published outline (${OUTLINE_SOURCE_LABELS[outline.source]})` : 'Published outline';
}

/** What a guessed outline really shows; null for a land's own. */
export function guessCaption(outline: StoredLandOutline | null): string | null {
  if (!outline || outline.basis === 'own') return null;
  const of = outline.parent ?? 'a larger area';
  return outline.basis === 'parent'
    ? `It shows all of ${of}: this area's own boundary isn't published. Upload its boundary if you have one.`
    : `It is part of the ${of} outline, cut at a dividing line. Upload a better boundary if you have one.`;
}

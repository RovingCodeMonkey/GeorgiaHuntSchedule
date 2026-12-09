/**
 * A signed-in user's own marks on hunts ("Interested", "Going") and which hunts they want to see.
 * Personal data: never audited, never in a shared link, always keyed by the session's user.
 */
import { z } from 'zod';
import { DayRangesSchema } from './mark-days.js';

/** A hunt is one or the other: Going replaces Interested. */
export const HUNT_MARKS = ['interested', 'going'] as const;
export type HuntMark = (typeof HUNT_MARKS)[number];

/** The "Show hunts" choice saved on the account: everything, or only marked hunts. */
export const HUNT_FILTERS = ['all', 'interested', 'going', 'both'] as const;
export type HuntFilterChoice = (typeof HUNT_FILTERS)[number];

/** The search parameter `marked` (absent = every hunt). */
export const MARKED_FILTERS = ['interested', 'going', 'both'] as const;
export type MarkedFilter = (typeof MARKED_FILTERS)[number];

/** Marks one user may keep: far more than anyone plans, small enough to list in one response. */
export const MAX_MARKS_PER_USER = 5000;

/** The marks a `marked` filter keeps. */
export function markStatuses(filter: MarkedFilter): HuntMark[] {
  return filter === 'both' ? [...HUNT_MARKS] : [filter];
}

/**
 * `{ status }` keeps the mark's days; `days` sets them (ranges inside the hunt's dates, merged before they are
 * stored); `null` clears them (the whole hunt).
 */
export const HuntMarkBodySchema = z.object({
  status: z.enum(HUNT_MARKS),
  days: DayRangesSchema.nullable().optional(),
});

export const HuntFilterBodySchema = z.object({ hunt_filter: z.enum(HUNT_FILTERS) });
export const HuntIdParamSchema = z.object({ huntId: z.coerce.number().int().positive() });

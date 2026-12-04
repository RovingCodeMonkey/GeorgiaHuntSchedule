/**
 * A signed-in user's own marks on hunts ("Interested", "Going") and which hunts they want to see.
 * Personal data: never audited, never in a shared link, always keyed by the session's user.
 */
import { z } from 'zod';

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

/** The days of a hunt a mark covers (inclusive, ISO dates); a mark without them covers the whole hunt. */
export interface MarkDates {
  readonly from: string;
  readonly to: string;
}

/** True when the days lie inside the hunt's own dates (an undated hunt takes none). */
export function datesWithin(dates: MarkDates, start: string | null, end: string | null): boolean {
  return start !== null && end !== null && dates.from >= start && dates.to <= end && dates.from <= dates.to;
}

/**
 * `{ status }` keeps the mark's days; `from`/`to` set them (both or neither); `null` for both
 * clears them (the whole hunt).
 */
export const HuntMarkBodySchema = z
  .object({
    status: z.enum(HUNT_MARKS),
    from: z.iso.date().nullable().optional(),
    to: z.iso.date().nullable().optional(),
  })
  .refine((b) => (b.from == null) === (b.to == null) && (b.from === undefined) === (b.to === undefined), {
    error: 'Give both "from" and "to", or neither',
  })
  .refine((b) => b.from == null || b.to == null || b.from <= b.to, { error: '"from" must not be after "to"' });

/** The days a mark body asks for: undefined keeps the stored ones, null means the whole hunt. */
export function bodyDates(body: z.output<typeof HuntMarkBodySchema>): MarkDates | null | undefined {
  if (body.from === undefined || body.to === undefined) return undefined;
  if (body.from === null || body.to === null) return null;
  return { from: body.from, to: body.to };
}

export const HuntFilterBodySchema = z.object({ hunt_filter: z.enum(HUNT_FILTERS) });
export const HuntIdParamSchema = z.object({ huntId: z.coerce.number().int().positive() });

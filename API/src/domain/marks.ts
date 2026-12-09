/**
 * A signed-in user's own marks on hunts ("Interested", "Going", "Ignored") and which hunts they want
 * to see. Personal data: never audited, never in a shared link, always keyed by the session's user.
 */
import { z } from 'zod';

/** A hunt has one mark at most: a new one replaces the old. Ignored always covers the whole hunt. */
export const HUNT_MARKS = ['interested', 'going', 'ignored'] as const;
export type HuntMark = (typeof HUNT_MARKS)[number];

/** The marks that say the user may hunt it (Ignored says the opposite). */
export const PLAN_MARKS = ['interested', 'going'] as const satisfies readonly HuntMark[];
export type PlanMark = (typeof PLAN_MARKS)[number];

/** What the "My marks" choice can show: hunts without a mark (`none`) and each mark. */
export const MARK_VIEWS = ['none', ...HUNT_MARKS] as const;
export type MarkView = (typeof MARK_VIEWS)[number];

/** The choice of a new account: everything except Ignored hunts. */
export const DEFAULT_SHOW_MARKS: readonly MarkView[] = ['none', 'interested', 'going'];

/** Puts a choice in `MARK_VIEWS` order, once each. */
export function sortShowMarks(views: Iterable<MarkView>): MarkView[] {
  const set = new Set(views);
  return MARK_VIEWS.filter((v) => set.has(v));
}

/** One to four distinct views, kept in `MARK_VIEWS` order. */
export const ShowMarksSchema = z
  .array(z.enum(MARK_VIEWS))
  .min(1, { error: 'Pick at least one kind of hunt to show' })
  .max(MARK_VIEWS.length)
  .refine((v) => new Set(v).size === v.length, { error: 'Each kind once' })
  .transform(sortShowMarks);

/** The retired search parameter `marked`, still read so a tab open across a release keeps working. */
export const LEGACY_MARKED = ['interested', 'going', 'both'] as const;
export function legacyMarked(old: (typeof LEGACY_MARKED)[number]): MarkView[] {
  return old === 'both' ? ['interested', 'going'] : [old];
}

/** Marks one user may keep: far more than anyone plans, small enough to list in one response. */
export const MAX_MARKS_PER_USER = 5000;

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
  .refine((b) => b.from == null || b.to == null || b.from <= b.to, { error: '"from" must not be after "to"' })
  .refine((b) => b.status !== 'ignored' || b.from == null, { error: 'An ignored hunt takes no days' });

/** The days a mark body asks for: undefined keeps the stored ones, null means the whole hunt. */
export function bodyDates(body: z.output<typeof HuntMarkBodySchema>): MarkDates | null | undefined {
  if (body.from === undefined || body.to === undefined) return undefined;
  if (body.from === null || body.to === null) return null;
  return { from: body.from, to: body.to };
}

/** `PUT /api/me/settings`: every field optional, at least one given. */
export const MySettingsBodySchema = z
  .object({ show_marks: ShowMarksSchema.optional() })
  .refine((b) => (Object.values(b) as unknown[]).some((v) => v !== undefined), { error: 'Nothing to change' });

export const HuntIdParamSchema = z.object({ huntId: z.coerce.number().int().positive() });

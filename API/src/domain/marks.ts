/**
 * A signed-in user's own marks on hunts ("Interested", "Going", "Ignored") and which hunts they want
 * to see. Personal data: never audited, never in a shared link, always keyed by the session's user.
 */
import { z } from 'zod';
import { DayRangesSchema } from './mark-days.js';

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

/** Marks one user may keep: far more than anyone plans, small enough to list in one response. */
export const MAX_MARKS_PER_USER = 5000;

/**
 * `{ status }` keeps the mark's days; `days` sets them (ranges inside the hunt's dates, merged before they are
 * stored); `null` clears them (the whole hunt).
 */
export const HuntMarkBodySchema = z
  .object({
    status: z.enum(HUNT_MARKS),
    days: DayRangesSchema.nullable().optional(),
  })
  .refine((b) => b.status !== 'ignored' || b.days == null, { error: 'An ignored hunt takes no days' });

/** `PUT /api/me/settings`: every field optional, at least one given. */
export const MySettingsBodySchema = z
  .object({ show_marks: ShowMarksSchema.optional(), remember_search: z.boolean().optional() })
  .refine((b) => (Object.values(b) as unknown[]).some((v) => v !== undefined), { error: 'Nothing to change' });

export const HuntIdParamSchema = z.object({ huntId: z.coerce.number().int().positive() });

/** Max marks saved or undone in one atomic `PUT /api/me/marks` request. */
export const MAX_BULK_MARKS = 60;

export const BULK_MARK_MODES = ['replace', 'skip', 'add_days'] as const;
export type BulkMarkMode = (typeof BULK_MARK_MODES)[number];

export const BulkMarkItemSchema = z
  .object({
    hunt_id: z.number().int().positive(),
    /** `null` removes the mark (used by atomic Undo when a hunt was previously unmarked). */
    status: z.enum(HUNT_MARKS).nullable(),
    days: DayRangesSchema.nullable().optional(),
    mode: z.enum(BULK_MARK_MODES).default('replace'),
  })
  .refine((b) => b.status !== 'ignored' || b.days == null, { error: 'An ignored hunt takes no days' })
  .refine((b) => b.status !== null || b.days == null, { error: 'Clearing a mark takes no days' });
export type BulkMarkItemInput = z.infer<typeof BulkMarkItemSchema>;

/** `PUT /api/me/marks`: up to 60 distinct hunts saved atomically (all or none). */
export const BulkMarksBodySchema = z.object({
  marks: z
    .array(BulkMarkItemSchema)
    .min(1, { error: 'Provide at least one hunt' })
    .max(MAX_BULK_MARKS, { error: `Save at most ${String(MAX_BULK_MARKS)} hunts at once` })
    .refine((list) => new Set(list.map((i) => i.hunt_id)).size === list.length, { error: 'Each hunt once' }),
});
export type BulkMarksBody = z.infer<typeof BulkMarksBodySchema>;

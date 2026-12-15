import { LAND_CHANGE_KINDS } from '@ga-hunts/api/land-changes';
import { z } from 'zod';
import type { AdminLandChangeDto, LandChangeAddBody } from './api';
import { seasonLabelShort } from '../search/format';

/** Wording and the add form for the staff page "New and expanded land" (pure). */

export const LAND_CHANGE_KIND_LABELS = { new: 'New', expanded: 'Expanded' } as const;

export const LAND_CHANGE_ORIGIN_LABELS = {
  import: 'Found by the import',
  staff: 'Added by staff',
} as const;

/** Where a flag stands: on the site, removed by staff, or an import flag nobody has looked at yet. */
export type LandChangeStatus = 'removed' | 'to-review' | 'shown';

export function landChangeStatus(change: AdminLandChangeDto): LandChangeStatus {
  if (change.dismissed_at !== null) return 'removed';
  if (change.origin === 'import' && change.reviewed_at === null) return 'to-review';
  return 'shown';
}

export const LAND_CHANGE_STATUS_BADGES: Readonly<Record<LandChangeStatus, { label: string; color: string }>> = {
  removed: { label: 'Removed', color: 'gray' },
  'to-review': { label: 'To review', color: 'yellow' },
  shown: { label: 'Shown', color: 'green' },
};

/** "6,818 → 7,589 ac", "→ 41 ac", or "—". */
export function acresChangeLabel(change: Pick<AdminLandChangeDto, 'acres_before' | 'acres_after'>): string {
  const n = (acres: number): string => acres.toLocaleString('en-US');
  const { acres_before: before, acres_after: after } = change;
  if (before !== null && after !== null) return `${n(before)} → ${n(after)} ac`;
  if (after !== null) return `→ ${n(after)} ac`;
  if (before !== null) return `${n(before)} ac before`;
  return '—';
}

/** The yearly review: the latest hunt year's flags found by the import. */
export function reviewRows(changes: readonly AdminLandChangeDto[], latestSeason: number | null): AdminLandChangeDto[] {
  return changes.filter((c) => c.origin === 'import' && c.season === latestSeason);
}

/** The hunt years a staff flag can start in: those held and the next one. */
export function flagSeasons(seasons: readonly number[], latestSeason: number | null): { value: string; label: string }[] {
  const years = new Set(seasons);
  if (latestSeason !== null) years.add(latestSeason + 1);
  return [...years].sort((a, b) => b - a).map((y) => ({ value: String(y), label: seasonLabelShort(y) }));
}

const acres = z.union([z.number().int().positive().max(10_000_000), z.literal('')]);

export const landChangeFormSchema = z
  .object({
    landId: z.string().min(1, 'Pick a public land'),
    kind: z.enum(LAND_CHANGE_KINDS),
    season: z.string().min(1, 'Pick a hunt year'),
    acresBefore: acres,
    acresAfter: acres,
    note: z.string().trim().max(300),
    sourceUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'A web address starting http(s)://' })]),
  })
  .refine((v) => v.acresBefore === '' || v.acresAfter === '' || v.acresAfter > v.acresBefore, {
    path: ['acresAfter'],
    error: 'More than the acres before',
  });

export type LandChangeFormValues = z.input<typeof landChangeFormSchema>;

export const BLANK_LAND_CHANGE: LandChangeFormValues = {
  landId: '',
  kind: 'new',
  season: '',
  acresBefore: '',
  acresAfter: '',
  note: '',
  sourceUrl: '',
};

/** The form's values as the API takes them (blank fields left out). */
export function landChangeBody(values: LandChangeFormValues): LandChangeAddBody {
  const trimmed = values.note.trim();
  return {
    public_land_id: Number(values.landId),
    season: Number(values.season),
    kind: values.kind,
    ...(values.acresBefore === '' ? {} : { acres_before: values.acresBefore }),
    ...(values.acresAfter === '' ? {} : { acres_after: values.acresAfter }),
    ...(trimmed === '' ? {} : { note: trimmed }),
    ...(values.sourceUrl === '' ? {} : { source_url: values.sourceUrl }),
  };
}

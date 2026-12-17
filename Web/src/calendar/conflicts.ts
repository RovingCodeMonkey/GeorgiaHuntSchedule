/**
 * Days the user is already going elsewhere (pure): what the plan sheet marks on its calendar and
 * warns about before saving. Only Going marks book days; Interested and Ignored never do.
 */
import { daysOf, daysSummary, rangesOf, type DayRange } from '../marks/days';
import { markDays, type HuntMarkDto } from '../marks/marks';
import { huntTitle } from '../search/format';

/** The days a mark covers: its own days, else the whole hunt; null for a hunt without dates. */
export function markSpan(mark: Pick<HuntMarkDto, 'days' | 'start_date' | 'end_date'>): readonly DayRange[] | null {
  const own = markDays(mark);
  if (own) return own;
  return mark.start_date && mark.end_date ? [{ from: mark.start_date, to: mark.end_date }] : null;
}

/** Each day booked by a Going mark, other than on the hunts left out (the ones being planned) → those marks. */
export function goingDays(
  marks: readonly HuntMarkDto[],
  exclude: ReadonlySet<number>,
): ReadonlyMap<string, readonly HuntMarkDto[]> {
  const out = new Map<string, HuntMarkDto[]>();
  for (const mark of marks) {
    if (mark.status !== 'going' || exclude.has(mark.hunt_id)) continue;
    for (const day of daysOf(markSpan(mark) ?? [])) {
      const list = out.get(day);
      if (list) list.push(mark);
      else out.set(day, [mark]);
    }
  }
  return out;
}

/** Another Going hunt sharing some of the planned days. */
export interface Overlap {
  readonly mark: HuntMarkDto;
  /** The shared days, merged. */
  readonly days: readonly DayRange[];
}

/** The Going marks (other than the excluded hunts) that share any of `days`, soonest first. */
export function overlaps(
  marks: readonly HuntMarkDto[],
  exclude: ReadonlySet<number>,
  days: readonly string[],
): Overlap[] {
  const booked = goingDays(marks, exclude);
  const shared = new Map<number, { mark: HuntMarkDto; days: string[] }>();
  for (const day of days) {
    for (const mark of booked.get(day) ?? []) {
      const entry = shared.get(mark.hunt_id) ?? { mark, days: [] };
      entry.days.push(day);
      shared.set(mark.hunt_id, entry);
    }
  }
  return [...shared.values()]
    .map((e) => ({ mark: e.mark, days: rangesOf(e.days) }))
    .sort((a, b) => (a.days[0]?.from ?? '').localeCompare(b.days[0]?.from ?? ''));
}

/** "Allatoona WMA · Deer · Firearms": which hunt an overlap is with. */
export function overlapHunt(mark: HuntMarkDto): string {
  return `${mark.location_name} · ${huntTitle(mark)}`;
}

/**
 * "Overlaps Nov 7 with Allatoona WMA · Deer · Firearms", one sentence per hunt joined by "; ";
 * null for none.
 */
export function overlapText(list: readonly Overlap[]): string | null {
  if (list.length === 0) return null;
  const parts = list.map((o) => `${daysSummary(o.days, 3)} with ${overlapHunt(o.mark)}`);
  return `Overlaps ${parts.join('; ')}`;
}

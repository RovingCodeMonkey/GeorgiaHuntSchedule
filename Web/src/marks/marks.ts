/**
 * Interested / Going marks: pure helpers (labels, the search parameter, the harvest page's filter).
 * Marks are personal: they come from /api/me/marks, never from a shared link.
 */
import type { HuntFilterChoice, HuntMark, HuntMarkDto, MarkedFilter } from '@ga-hunts/api/rpc';
import type { HarvestStatDto, HuntDto } from '../api/client';
import { dateRangeLabel, daysLabel, huntTitle } from '../search/format';

export type { HuntFilterChoice, HuntMark, HuntMarkDto, MarkedFilter };

export const MARK_LABELS: Readonly<Record<HuntMark, string>> = { interested: 'Interested', going: 'Going' };

/** The "Show hunts" choices, in the order the toggle shows them. */
export const HUNT_FILTER_OPTIONS: readonly { readonly value: HuntFilterChoice; readonly label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'interested', label: 'Interested' },
  { value: 'going', label: 'Going' },
  { value: 'both', label: 'Both' },
];

/** "Interested hunts", "Going hunts", "Marked hunts" (chips and notes); null for All. */
export function huntFilterLabel(filter: HuntFilterChoice): string | null {
  switch (filter) {
    case 'all':
      return null;
    case 'both':
      return 'Marked hunts';
    default:
      return `${MARK_LABELS[filter]} hunts`;
  }
}

/** "Only your going hunts are shown." (empty states and the area page's note); null for All. */
export function markedOnlySentence(filter: HuntFilterChoice): string | null {
  const label = huntFilterLabel(filter);
  return label ? `Only your ${label.toLowerCase()} are shown.` : null;
}

/** What a mark button is about, for screen readers: "Allatoona WMA, Deer · Archery, Sep 12 – Oct 16". */
export function markTarget(
  hunt: Pick<HuntDto, 'location_name' | 'animal' | 'weapon_type' | 'start_date' | 'end_date'>,
): string {
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date) ?? 'dates not published';
  return `${hunt.location_name}, ${huntTitle(hunt)}, ${dates}`;
}

/** The search parameter for a choice: absent for All. */
export function markedParam(filter: HuntFilterChoice): MarkedFilter | undefined {
  return filter === 'all' ? undefined : filter;
}

/** Whether a mark passes a choice. */
export function markPasses(status: HuntMark, filter: HuntFilterChoice): boolean {
  return filter === 'all' || filter === 'both' || filter === status;
}

/** Hunt id → its mark. */
export function marksById(marks: readonly HuntMarkDto[]): ReadonlyMap<number, HuntMarkDto> {
  return new Map(marks.map((m) => [m.hunt_id, m]));
}

/** The days of a hunt a mark covers (inclusive, ISO); none = the whole hunt. */
export interface MarkDays {
  readonly from: string;
  readonly to: string;
}

/** A mark's own days, or null when it covers the whole hunt. */
export function markDays(mark: Pick<HuntMarkDto, 'from' | 'to'> | null): MarkDays | null {
  return mark?.from && mark.to ? { from: mark.from, to: mark.to } : null;
}

/** "Going · Oct 3–6" (or just "Going" for the whole hunt). */
export function markLabel(mark: Pick<HuntMarkDto, 'status' | 'from' | 'to'>): string {
  const days = markDays(mark);
  return days ? `${MARK_LABELS[mark.status]} · ${daysLabel(days.from, days.to)}` : MARK_LABELS[mark.status];
}

/**
 * The harvest page's filter while "Show hunts" isn't All: a row stays when the user marked a hunt
 * (passing the choice) at the same place (public land, else location name) for the same animal.
 */
export function harvestRowFilter(
  marks: readonly HuntMarkDto[],
  filter: HuntFilterChoice,
): ((row: Pick<HarvestStatDto, 'publicLandId' | 'locationName' | 'animal'>) => boolean) | null {
  if (filter === 'all') return null;
  const keys = new Set(
    marks
      .filter((m) => markPasses(m.status, filter))
      .map((m) => placeAnimalKey(m.public_land_id, m.location_name, m.animal)),
  );
  return (row) => keys.has(placeAnimalKey(row.publicLandId, row.locationName ?? '', row.animal));
}

function placeAnimalKey(publicLandId: number | null, locationName: string, animal: string): string {
  return publicLandId !== null
    ? `land:${String(publicLandId)}|${animal}`
    : `name:${locationName.toLowerCase()}|${animal}`;
}

/**
 * Interested / Going / Ignored marks: pure helpers (labels, the "My marks" choice, the harvest page's
 * filter). Marks are personal: they come from /api/me/marks, never from a shared link.
 */
import { DEFAULT_SHOW_MARKS, HUNT_MARKS, MARK_VIEWS, sortShowMarks } from '@ga-hunts/api/marks';
import type { HuntMark, HuntMarkDto, MarkView } from '@ga-hunts/api/rpc';
import type { HarvestStatDto, HuntDto } from '../api/client';
import { dateRangeLabel, daysLabel, huntTitle } from '../search/format';
import { dayCount, daysSummary, SUMMARY_RUNS, type DayRange } from './days';

export type { HuntMark, HuntMarkDto, MarkView };
export { DEFAULT_SHOW_MARKS, HUNT_MARKS, MARK_VIEWS, sortShowMarks };

/**
 * What marking a hunt needs to know about it: a search's hunt, or one rebuilt from a mark or a
 * friend's mark (the calendar has no search's hunt to hand).
 */
export type MarkableHunt = Pick<
  HuntDto,
  'id' | 'season_start_year' | 'public_land_id' | 'location_name' | 'animal' | 'weapon_type' | 'start_date' | 'end_date'
> & { readonly location_type: string };

/** The hunt a mark (the user's or a friend's) is on, enough to mark it or plan it. */
export function huntOfMark(
  mark: Pick<
    HuntMarkDto,
    | 'hunt_id'
    | 'public_land_id'
    | 'location_type'
    | 'location_name'
    | 'animal'
    | 'weapon_type'
    | 'start_date'
    | 'end_date'
  >,
  season: number,
): MarkableHunt {
  return {
    id: mark.hunt_id,
    season_start_year: season,
    public_land_id: mark.public_land_id,
    location_type: mark.location_type,
    location_name: mark.location_name,
    animal: mark.animal,
    weapon_type: mark.weapon_type,
    start_date: mark.start_date,
    end_date: mark.end_date,
  };
}

export const MARK_LABELS: Readonly<Record<HuntMark, string>> = {
  interested: 'Interested',
  going: 'Going',
  ignored: 'Ignored',
};

/** The "My marks" tick boxes, in order. */
export const SHOW_MARK_OPTIONS: readonly { readonly value: MarkView; readonly label: string }[] = [
  { value: 'none', label: 'Not marked' },
  { value: 'interested', label: 'Interested' },
  { value: 'going', label: 'Going' },
  { value: 'ignored', label: 'Ignored' },
];

/** The view a hunt with this mark (null: none) falls under. */
export function viewOf(status: HuntMark | null): MarkView {
  return status ?? 'none';
}

/** Whether a hunt with this mark shows under the choice. */
export function markVisible(show: readonly MarkView[], status: HuntMark | null): boolean {
  return show.includes(viewOf(status));
}

/** Whether changing a hunt's mark moves it in or out of view (searches must be read again). */
export function visibilityChanged(show: readonly MarkView[], before: HuntMark | null, after: HuntMark | null): boolean {
  return markVisible(show, before) !== markVisible(show, after);
}

/** Whether the choice is the default (everything but Ignored hunts). */
export function isDefaultShow(show: readonly MarkView[]): boolean {
  return sortShowMarks(show).join() === DEFAULT_SHOW_MARKS.join();
}

const lower = (mark: HuntMark): string => MARK_LABELS[mark].toLowerCase();
const listed = (words: readonly string[]): string =>
  words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} & ${words.at(-1) ?? ''}`;

/**
 * The chip for a choice other than the default: "Only going", "Only interested & going", "Hiding
 * interested", "Including ignored", "Hiding going, including ignored"; null for the default.
 */
export function showMarksLabel(show: readonly MarkView[]): string | null {
  if (isDefaultShow(show)) return null;
  const marks = HUNT_MARKS.filter((m) => show.includes(m));
  if (!show.includes('none')) return `Only ${listed(marks.map(lower))}`;
  const hidden = HUNT_MARKS.filter((m) => m !== 'ignored' && !show.includes(m));
  const parts = [
    ...(hidden.length > 0 ? [`hiding ${listed(hidden.map(lower))}`] : []),
    ...(show.includes('ignored') ? ['including ignored'] : []),
  ];
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Why a page may show fewer hunts than the search finds (empty states and the area page's note):
 * "Only your going hunts are shown.", "Hunts you marked interested are hidden."; null when the
 * choice hides nothing but Ignored hunts.
 */
export function markedOnlySentence(show: readonly MarkView[]): string | null {
  const marks = HUNT_MARKS.filter((m) => show.includes(m));
  if (!show.includes('none')) return `Only your ${listed(marks.map(lower))} hunts are shown.`;
  const hidden = HUNT_MARKS.filter((m) => m !== 'ignored' && !show.includes(m));
  return hidden.length > 0 ? `Hunts you marked ${listed(hidden.map(lower))} are hidden.` : null;
}

/** The choice with one view added or taken away (never empty: the last one stays). */
export function toggleShowMark(show: readonly MarkView[], view: MarkView, on: boolean): MarkView[] {
  const next = on ? [...show, view] : show.filter((v) => v !== view);
  return next.length === 0 ? [...show] : sortShowMarks(next);
}

/** What a mark button is about, for screen readers: "Allatoona WMA, Deer · Archery, Sep 12 – Oct 16". */
export function markTarget(
  hunt: Pick<HuntDto, 'location_name' | 'animal' | 'weapon_type' | 'start_date' | 'end_date'>,
): string {
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date) ?? 'dates not published';
  return `${hunt.location_name}, ${huntTitle(hunt)}, ${dates}`;
}

/** Hunt id → its mark. */
export function marksById(marks: readonly HuntMarkDto[]): ReadonlyMap<number, HuntMarkDto> {
  return new Map(marks.map((m) => [m.hunt_id, m]));
}

/** The ranges of days of a hunt a mark covers (inclusive, ISO, merged); null = the whole hunt. */
export type MarkDays = readonly DayRange[];

/** A mark's own days, or null when it covers the whole hunt. */
export function markDays(mark: Pick<HuntMarkDto, 'days'> | null): MarkDays | null {
  return mark?.days && mark.days.length > 0 ? mark.days : null;
}

/** "Going · Oct 3–6" for one range, "Going · 9 days" for several (just "Going" for the whole hunt). */
export function markLabel(mark: Pick<HuntMarkDto, 'status' | 'days'>): string {
  const days = markDays(mark);
  const [only] = days ?? [];
  if (!days || !only) return MARK_LABELS[mark.status];
  return days.length === 1
    ? `${MARK_LABELS[mark.status]} · ${daysLabel(only.from, only.to)}`
    : `${MARK_LABELS[mark.status]} · ${String(dayCount(days))} days`;
}

/** "Sep 12–16, 19–20, 26–27" (the menu and Details); null for the whole hunt. */
export function markDaysSummary(mark: Pick<HuntMarkDto, 'days'> | null): string | null {
  const days = markDays(mark);
  return days ? daysSummary(days, SUMMARY_RUNS) : null;
}

/**
 * The harvest page's filter while the choice leaves out unmarked hunts: a row stays when the user
 * marked a hunt (with a mark the choice shows) at the same place (public land, else location name)
 * for the same animal. Null while unmarked hunts show: harvest rows are places, not hunts.
 */
export function harvestRowFilter(
  marks: readonly HuntMarkDto[],
  show: readonly MarkView[],
): ((row: Pick<HarvestStatDto, 'publicLandId' | 'locationName' | 'animal'>) => boolean) | null {
  if (show.includes('none')) return null;
  const keys = new Set(
    marks
      .filter((m) => show.includes(m.status))
      .map((m) => placeAnimalKey(m.public_land_id, m.location_name, m.animal)),
  );
  return (row) => keys.has(placeAnimalKey(row.publicLandId, row.locationName ?? '', row.animal));
}

function placeAnimalKey(publicLandId: number | null, locationName: string, animal: string): string {
  return publicLandId !== null
    ? `land:${String(publicLandId)}|${animal}`
    : `name:${locationName.toLowerCase()}|${animal}`;
}

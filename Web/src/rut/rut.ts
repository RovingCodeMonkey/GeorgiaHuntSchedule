/**
 * Deer rut in search results: which stages a hunt's area is in on the days that matter, and when
 * the rut filter applies. Pure. Stage dates come from the API's own `rutStages`
 * (`@ga-hunts/api/rut`), so the browser and the search filter agree on every day.
 */
import { RUT_STAGES, rutPeak, rutStageLabel, rutStages, type RutStageKey } from '@ga-hunts/api/rut';
import type { AnimalGroup, LandRut, RutPart } from '../api/client';
import type { DayRange } from '../marks/days';
import type { MarkDays } from '../marks/marks';
import { coversAnimal } from '../search/animals';
import { scopeOf, type SearchState } from '../search/schema';
import type { DateWindow } from '../search/when';

export { RUT_STAGES, RUT_STAGE_KEYS, rutStageLabel, type RutStageKey } from '@ga-hunts/api/rut';

/**
 * Stage colours, cream to rust: pre-rut lightest, peak breeding darkest. Always shown beside the
 * stage's name (colour is never the only signal), with a border so the light ones show on white.
 */
export const RUT_COLORS: Readonly<Record<RutStageKey, string>> = {
  pre: '#f3e2bd',
  chasing: '#e2a45c',
  peak: '#9a3a17',
  post: '#c8703b',
  second: '#ecc9a2',
};

/** The tooltip on a low-sample county's dates. */
export const LESS_CERTAIN_NOTE = 'DNR had few records for this county, so its rut dates are a rough estimate.';

/**
 * The rut filter exists only on the public-land side, while Deer is among the animals searched (on
 * its own or through a group such as Big game). While a picked group isn't known yet (`groups`
 * undefined, filter options loading) it counts as available, so a link's rut stages aren't dropped
 * on first load.
 */
export function rutFilterAvailable(
  search: Pick<SearchState, 'scope' | 'animal' | 'animal_group'>,
  groups: readonly AnimalGroup[] | undefined,
): boolean {
  return scopeOf(search) === 'public' && coversAnimal(search, groups, 'Deer') !== false;
}

/** The URL without a rut filter that no longer applies (Deer removed, the Statewide side). */
export function withoutStaleRut<T extends SearchState>(search: T, groups: readonly AnimalGroup[] | undefined): T {
  if (search.rut === undefined || rutFilterAvailable(search, groups)) return search;
  const { rut: _dropped, ...rest } = search;
  return rest as T;
}

/** The days a rut line describes: inclusive ISO dates, and where they come from. */
export interface RutWindow {
  readonly from: string;
  readonly to: string;
  /** `mark`: the user's Going days; `search`: the search's dates; `hunt`: the whole hunt. */
  readonly source: 'mark' | 'search' | 'hunt';
  /** The user's batches of Going days (`mark`, from `from` to `to`); a stage counts when it overlaps one. */
  readonly ranges?: readonly DayRange[];
}

/**
 * Which days of a hunt to describe: the user's Going days when they set some, else the part of the
 * hunt inside the search's dates, else the whole hunt. Null for an undated hunt.
 */
export function rutWindow(
  hunt: { readonly start_date: string | null; readonly end_date: string | null },
  goingDays: MarkDays | null,
  search: DateWindow,
): RutWindow | null {
  const { start_date: start, end_date: end } = hunt;
  if (start === null || end === null) return null;
  const first = goingDays?.[0];
  const last = goingDays?.at(-1);
  if (goingDays && first && last) return { from: first.from, to: last.to, source: 'mark', ranges: goingDays };
  const from = search.start !== undefined && search.start > start ? search.start : start;
  const to = search.end !== undefined && search.end < end ? search.end : end;
  if (from > to) return { from: start, to: end, source: 'hunt' };
  return { from, to, source: from === start && to === end ? 'hunt' : 'search' };
}

/**
 * The days a land's rut line describes on the map, where there is no single hunt: the search's
 * dates when both ends are set ("open now", "this weekend", picked dates), else none (each part's
 * peak week is shown).
 */
export function searchRutWindow(search: DateWindow): RutWindow | null {
  return search.start !== undefined && search.end !== undefined
    ? { from: search.start, to: search.end, source: 'search' }
    : null;
}

/** One part of an area, and its stages on the days described (in order; empty = no rut activity). */
export interface RutPartLine {
  readonly part: RutPart;
  readonly stages: readonly RutStageKey[];
  /** The first day of the part's peak week in this hunt year (ISO). */
  readonly peak: string;
}

/**
 * Every part of an area with its stages during `window` (inclusive ISO dates) in the hunt year
 * `season`. Without a window (an undated hunt), `stages` is empty and `peak` says when it is.
 */
export function rutLines(
  rut: LandRut,
  season: number,
  window: Pick<RutWindow, 'from' | 'to' | 'ranges'> | null,
): RutPartLine[] {
  const ranges = window ? (window.ranges ?? [window]) : [];
  return rut.parts.map((part) => ({
    part,
    peak: rutPeak(part.peak_start, season),
    stages: rutStages(part.peak_start, season)
      .filter((s) => ranges.some((r) => s.from <= r.to && r.from <= s.to))
      .map((s) => s.key),
  }));
}

/** "Peak breeding", "Seeking & chasing → Peak breeding", or "No rut activity". */
export function stagesLabel(stages: readonly RutStageKey[]): string {
  const first = stages[0];
  const last = stages.at(-1);
  if (first === undefined || last === undefined) return 'No rut activity';
  return first === last ? rutStageLabel(first) : `${rutStageLabel(first)} → ${rutStageLabel(last)}`;
}

/** "Jones Co." / "Jasper, Putnam Co.": which part of an area a line is about. */
export function partLabel(part: Pick<RutPart, 'counties'>): string {
  return `${part.counties.join(', ')} Co.`;
}

/** A table cell's row: parts in the same stages (and certainty) shown once, their counties together. */
export interface RutCellRow {
  readonly stages: readonly RutStageKey[];
  /** The earliest peak among the merged parts (shown when there are no days to describe). */
  readonly peak: string;
  readonly lowSample: boolean;
  readonly counties: readonly string[];
}

/**
 * Merges parts that read the same: the same stages on the days described, or (without days) the same
 * peak week; certainty must match too, so "Less certain" stays on its own counties.
 */
export function rutCellRows(lines: readonly RutPartLine[], withDays: boolean): RutCellRow[] {
  const rows = new Map<string, RutCellRow>();
  for (const line of lines) {
    const key = `${withDays ? line.stages.join(',') : line.peak}:${String(line.part.low_sample)}`;
    const row = rows.get(key);
    rows.set(
      key,
      row
        ? { ...row, counties: [...row.counties, ...line.part.counties] }
        : { stages: line.stages, peak: line.peak, lowSample: line.part.low_sample, counties: line.part.counties },
    );
  }
  return [...rows.values()];
}

/** The chip's text: "Rut: Seeking & chasing, Peak breeding". */
export function rutChipLabel(stages: readonly RutStageKey[]): string {
  return `Rut: ${RUT_STAGES.filter((s) => stages.includes(s.key))
    .map((s) => s.label)
    .join(', ')}`;
}

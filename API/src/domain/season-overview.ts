/**
 * The latest hunt year at a glance, for the front page and the calendar while no season is open: when each header
 * button's animal or group is in season, at how many areas, and what opens first. It never depends on the day. Pure.
 */
import type { AnimalGroup } from './animal-groups.js';
import { parentLandName } from './antlers.js';
import { quickFilterAnimals, type QuickFilter } from './quick-filters.js';
import type { SeasonDates } from './season-phase.js';
import type { FirstOpening } from './season-words.js';
import { NOT_SPECIFIED } from './vocabulary.js';

/** What the overview reads of a hunt with dates. */
export interface DatedHunt {
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string;
  /** The first day again for a hunt without a last one. */
  readonly endDate: string;
  readonly publicLandId: number | null;
  /** The public land's own name, or the booklet's for a listing without a land. */
  readonly placeName: string;
}

/** Days in a row on which something is open, and at how many areas. */
export interface SeasonRun {
  readonly from: string;
  readonly to: string;
  readonly areas: number;
}

export interface SeasonOverviewRow {
  readonly entry: QuickFilter;
  /** Areas with a dated hunt in the year. */
  readonly areas: number;
  readonly runs: readonly SeasonRun[];
  /** The season in words: its first and last day, without the runs held at very few areas (`MIN_RUN_SHARE`). */
  readonly from: string;
  readonly to: string;
  /**
   * What opens on `from`, at most areas first: weapons for one animal, animals for a group. Only
   * names at half of those areas or more, so "Archery · 93 areas" is never said of a few; at most `MAX_NAMES`.
   */
  readonly opening: { readonly names: readonly string[]; readonly areas: number };
}

export interface SeasonOverview {
  readonly dates: SeasonDates;
  readonly first: FirstOpening;
  readonly rows: readonly SeasonOverviewRow[];
}

/**
 * A run at fewer of the button's areas than this is left out of the dates in words. Otherwise Turkey would read "Opens
 * Nov 18" for two short hunts at one WMA, when 122 areas open from April 3.
 */
const MIN_RUN_SHARE = 0.05;
const MAX_NAMES = 3;

/** Areas are public lands, as on the map; a listing without one counts by its name. */
const areaOf = (hunt: DatedHunt): string =>
  hunt.publicLandId === null ? `name:${hunt.placeName.toLowerCase()}` : `land:${String(hunt.publicLandId)}`;

const countAreas = (hunts: readonly DatedHunt[]): number => new Set(hunts.map(areaOf)).size;

/** The names `nameOf` gives at `minAreas` or more, at most areas first, then in alphabetical order. */
function namesByAreas(hunts: readonly DatedHunt[], nameOf: (hunt: DatedHunt) => string, minAreas = 0): string[] {
  return [...new Set(hunts.map(nameOf))]
    .map((name) => ({ name, areas: countAreas(hunts.filter((h) => nameOf(h) === name)) }))
    .filter(({ areas }) => areas >= minAreas)
    .sort((a, b) => b.areas - a.areas || a.name.localeCompare(b.name))
    .map(({ name }) => name);
}

const dayAfter = (iso: string): string => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

/** Hunts whose days touch or overlap make one run. */
function runsOf(hunts: readonly DatedHunt[]): SeasonRun[] {
  const runs: { readonly from: string; to: string; readonly hunts: DatedHunt[] }[] = [];
  for (const hunt of [...hunts].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const last = runs.at(-1);
    if (last && hunt.startDate <= dayAfter(last.to)) {
      last.hunts.push(hunt);
      if (hunt.endDate > last.to) last.to = hunt.endDate;
    } else {
      runs.push({ from: hunt.startDate, to: hunt.endDate, hunts: [hunt] });
    }
  }
  return runs.map((run) => ({ from: run.from, to: run.to, areas: countAreas(run.hunts) }));
}

/** null without a dated hunt. */
function overviewRow(entry: QuickFilter, hunts: readonly DatedHunt[]): SeasonOverviewRow | null {
  const areas = countAreas(hunts);
  const runs = runsOf(hunts);
  const wide = runs.filter((run) => run.areas >= areas * MIN_RUN_SHARE);
  const told = wide.length > 0 ? wide : runs;
  const [firstRun, lastRun] = [told[0], told.at(-1)];
  if (!firstRun || !lastRun) return null;
  const opening = hunts.filter((h) => h.startDate === firstRun.from);
  const openingAreas = countAreas(opening);
  const most = openingAreas / 2;
  const names =
    'animal' in entry
      ? namesByAreas(
          opening.filter((h) => h.weaponType !== NOT_SPECIFIED),
          (h) => h.weaponType,
          most,
        )
      : namesByAreas(opening, (h) => h.animal, most);
  return {
    entry,
    areas,
    runs,
    from: firstRun.from,
    to: lastRun.to,
    opening: { names: names.slice(0, MAX_NAMES), areas: openingAreas },
  };
}

/**
 * `all`: every dated public-land hunt of the year, for the first opening. `regular`: without specialty hunts, for the
 * rows, as the lists they open leave those out.
 */
export function seasonOverview(
  dates: SeasonDates,
  all: readonly DatedHunt[],
  regular: readonly DatedHunt[],
  entries: readonly QuickFilter[],
  groups: readonly AnimalGroup[],
): SeasonOverview {
  const first = all.filter((h) => h.startDate === dates.opens);
  const areas = countAreas(first);
  const place = areas === 1 ? first[0]?.placeName : undefined;
  const rows = entries.flatMap((entry): SeasonOverviewRow[] => {
    const animals = new Set((quickFilterAnimals(entry, groups) ?? []).map((a) => a.toLowerCase()));
    const row = overviewRow(
      entry,
      regular.filter((h) => animals.has(h.animal.toLowerCase())),
    );
    return row ? [row] : [];
  });
  return {
    dates,
    first: {
      date: dates.opens,
      animals: namesByAreas(first, (h) => h.animal),
      areas,
      // Without its tract: "Altamaha WMA— Waterfowl Management Area" is too much for a sentence.
      area: place === undefined ? null : (parentLandName(place) ?? place),
    },
    rows,
  };
}

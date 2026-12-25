/**
 * One animal's hunt year, for its season page: the statewide or zone dates, and every public area with its dates. Seasons
 * are never merged silently: hunts on the same days with other rules carry `varies`. Pure.
 */
import type { TextPart } from './season-summary.js';

/** An animal, or animals hunted as one, with a page of its own (`BookletProfile.seasonAnimals`). */
export interface SeasonAnimal {
  /** Its part of the address: "feral-hog". */
  readonly key: string;
  /** "Ducks". */
  readonly label: string;
  /** Before "season" in a sentence: "duck". */
  readonly word: string;
  /** The booklet's names, whose hunts the page covers. */
  readonly animals: readonly string[];
}

/** A hunt as the page needs it. */
export interface SeasonHunt {
  readonly animal: string;
  /** null when the booklet names none. */
  readonly weapon: string | null;
  /**
   * Statewide: '' for the whole state, else the zone ("Magenta") or part of it ("Private Lands"). Public land: the part of
   * the area, '' for the area itself.
   */
  readonly place: string;
  /** Statewide: whether `place` is one of the state's zones. */
  readonly zone: boolean;
  readonly from: string | null;
  readonly to: string | null;
  /** Why there are no dates. */
  readonly undated: string | null;
  readonly rules: readonly string[];
  readonly notes: string;
  /** Whether anyone may hunt, or only some people (youth, veterans…). */
  readonly forEveryone: boolean;
}

/** Days with one set of rules, or `varies`. */
export interface SeasonDays {
  readonly from: string | null;
  readonly to: string | null;
  /** Instead of days: "Dates not published". */
  readonly undated: string | null;
  /** The rules of every hunt on these days. */
  readonly rules: readonly string[];
  /** Whether the rules differ between hunts, or days, in here. */
  readonly varies: boolean;
}

/** The seasons of one animal with one weapon at one place. */
export interface SeasonLine {
  readonly animal: string;
  readonly weapon: string | null;
  readonly place: string;
  readonly days: readonly SeasonDays[];
  /** Statewide only: the booklet's own words. */
  readonly notes: readonly string[];
}

/** Zones as rows and weapons as columns. */
export interface ZoneTable {
  readonly weapons: readonly string[];
  readonly rows: readonly {
    readonly zone: string;
    /** One for each of `weapons`; empty: none listed. */
    readonly cells: readonly (readonly SeasonDays[])[];
    readonly notes: readonly string[];
  }[];
  /** What the booklet says of all of them. */
  readonly notes: readonly string[];
}

export interface SeasonArea {
  /** The public land; null for a listing without one. */
  readonly id: number | null;
  readonly name: string;
  readonly counties: readonly string[];
  readonly lines: readonly SeasonLine[];
}

export interface SeasonPage {
  readonly key: string;
  readonly season: number;
  /** The answer to "when is the season?", for a hunt year that is on or coming, and for one that is over. */
  readonly summary: { readonly current: readonly TextPart[]; readonly ended: readonly TextPart[] };
  /** null for an animal without zones. */
  readonly zones: ZoneTable | null;
  readonly statewide: readonly SeasonLine[];
  /** A to Z. */
  readonly areas: readonly SeasonArea[];
}

export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export const dayAfter = (iso: string): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const unique = (texts: readonly string[]): string[] => [...new Set(texts.filter((t) => t !== ''))];

function sharedRules(all: readonly (readonly string[])[]): string[] {
  const [first = [], ...rest] = all;
  return first.filter((rule) => rest.every((rules) => rules.includes(rule)));
}

/** The hunts' days in order, once each. */
function daysOf(hunts: readonly SeasonHunt[]): SeasonDays[] {
  return [...groupBy(hunts, (h) => JSON.stringify([h.from, h.to, h.undated])).values()]
    .flatMap((same): SeasonDays[] => {
      const [first] = same;
      if (!first) return [];
      return [
        {
          from: first.from,
          to: first.to,
          undated: first.undated,
          rules: sharedRules(same.map((h) => h.rules)),
          varies: new Set(same.map((h) => JSON.stringify([h.rules, h.notes]))).size > 1,
        },
      ];
    })
    .sort((a, b) => (a.from ?? '9').localeCompare(b.from ?? '9') || (a.to ?? '').localeCompare(b.to ?? ''));
}

/** Days one after the other as one season, which `varies` when their rules differ ("Buck Only", then "Either-Sex"). */
function joined(days: readonly SeasonDays[]): SeasonDays[] {
  const out: SeasonDays[] = [];
  for (const next of days) {
    const last = out.at(-1);
    if (!last?.to || next.from === null || next.to === null || next.from > dayAfter(last.to)) {
      out.push(next);
      continue;
    }
    const rules = sharedRules([last.rules, next.rules]);
    out[out.length - 1] = {
      ...last,
      to: next.to > last.to ? next.to : last.to,
      rules,
      varies: last.varies || next.varies || rules.length !== last.rules.length || rules.length !== next.rules.length,
    };
  }
  return out;
}

/** One line for each animal, weapon and place, in order of its first day. */
function linesOf(hunts: readonly SeasonHunt[], withNotes: boolean): SeasonLine[] {
  // Hunts for some people only stay apart from everyone's.
  return [...groupBy(hunts, (h) => JSON.stringify([h.animal, h.weapon, h.place, withNotes && h.forEveryone])).values()]
    .flatMap((of): SeasonLine[] => {
      const [first] = of;
      if (!first) return [];
      const { animal, weapon, place } = first;
      return [{ animal, weapon, place, days: daysOf(of), notes: withNotes ? unique(of.map((h) => h.notes)) : [] }];
    })
    .sort((a, b) => (a.days[0]?.from ?? '9').localeCompare(b.days[0]?.from ?? '9'));
}

/**
 * The statewide side as a table of zones and the lines beside it. With zones, the whole state's row for a weapon only sums
 * them up, so it stays out of the lines, with its notes kept.
 */
export function statewideTables(
  hunts: readonly SeasonHunt[],
  weaponOrder: readonly string[],
): { readonly zones: ZoneTable | null; readonly statewide: SeasonLine[] } {
  const inZones = hunts.filter((h) => h.zone);
  if (inZones.length === 0) return { zones: null, statewide: linesOf(hunts, true) };
  const found = unique(inZones.map((h) => h.weapon ?? ''));
  const weapons = [...weaponOrder.filter((w) => found.includes(w)), ...found.filter((w) => !weaponOrder.includes(w))];
  const summedUp = (h: SeasonHunt): boolean =>
    !h.zone && h.place === '' && h.forEveryone && h.weapon !== null && weapons.includes(h.weapon);
  const rows = [...groupBy(inZones, (h) => h.place)].map(([zone, of]) => ({
    zone,
    cells: weapons.map((weapon) => joined(daysOf(of.filter((h) => h.weapon === weapon)))),
    notes: unique(of.map((h) => h.notes)),
  }));
  const everyZone = sharedRules(rows.map((r) => r.notes));
  return {
    zones: {
      weapons,
      rows: rows.map((r) => ({ ...r, notes: r.notes.filter((n) => !everyZone.includes(n)) })),
      notes: unique([...everyZone, ...hunts.filter(summedUp).map((h) => h.notes)]),
    },
    statewide: linesOf(
      hunts.filter((h) => !h.zone && !summedUp(h)),
      true,
    ),
  };
}

export const areaLines = (hunts: readonly SeasonHunt[]): SeasonLine[] => linesOf(hunts, false);

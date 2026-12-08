/**
 * The season calendar (a week of bars): matching hunts folded into spans, one per animal, weapon
 * and the days they cover in the window. Pure; the store reads the rows, `calendarSpans` folds them.
 */
import type { CalendarWindow } from './stores.js';

/** Up to this many areas, a calendar span names them. */
export const CALENDAR_NAMED_AREAS = 5;

/** The icons the Web draws beside an animal (the profile maps each animal to one; default `paw`). */
export const ANIMAL_ICON_KEYS = ['deer', 'bear', 'turkey', 'duck', 'bird', 'squirrel', 'paw', 'hog'] as const;
export type AnimalIconKey = (typeof ANIMAL_ICON_KEYS)[number];
export const DEFAULT_ANIMAL_ICON: AnimalIconKey = 'paw';

/** Matching hunts with the same animal, weapon, dates and location name (what SQL groups down to). */
export interface CalendarHuntGroup {
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string;
  /** Null: a one-day hunt (the search treats a missing end as the start day). */
  readonly endDate: string | null;
  readonly locationName: string;
  readonly hunts: number;
}

/**
 * Hunts of one animal and weapon covering the same days of the window, as one bar. `opens`: `from` is
 * their opening day; `closes`: `to` is their closing day. Kept apart by both, so "opens Sunday" and
 * "open since September" are two bars even when both start on Sunday.
 */
export interface CalendarSpan {
  readonly animal: string;
  readonly weaponType: string;
  /** First and last day of the bar in the window (inclusive). */
  readonly from: string;
  readonly to: string;
  readonly opens: boolean;
  readonly closes: boolean;
  /** Earliest opening and latest closing of these hunts (equal to `from` / `to` when it opens / closes). */
  readonly firstOpen: string;
  readonly lastClose: string;
  /** Earliest closing (equal to `lastClose` when they all close the same day). */
  readonly firstClose: string;
  /** Distinct location names (as printed in the booklet). */
  readonly areas: number;
  readonly hunts: number;
  /** Those location names, sorted, when there are `CALENDAR_NAMED_AREAS` or fewer; otherwise null. */
  readonly names: readonly string[] | null;
}

const later = (a: string, b: string): string => (a > b ? a : b);
const earlier = (a: string, b: string): string => (a < b ? a : b);

/** Clips each group to the window and folds them into spans (unordered: see `orderSpans`). */
export function calendarSpans(groups: readonly CalendarHuntGroup[], window: CalendarWindow): CalendarSpan[] {
  const folded = new Map<string, { span: Omit<CalendarSpan, 'areas' | 'names'>; names: Set<string> }>();
  for (const g of groups) {
    const end = g.endDate ?? g.startDate;
    if (g.startDate > window.to || end < window.from) continue;
    const from = later(g.startDate, window.from);
    const to = earlier(end, window.to);
    const opens = g.startDate === from;
    const closes = end === to;
    const key = [g.animal, g.weaponType, from, to, String(opens), String(closes)].join('\u0000');
    const entry = folded.get(key);
    if (entry) {
      entry.span = {
        ...entry.span,
        firstOpen: earlier(entry.span.firstOpen, g.startDate),
        lastClose: later(entry.span.lastClose, end),
        firstClose: earlier(entry.span.firstClose, end),
        hunts: entry.span.hunts + g.hunts,
      };
      entry.names.add(g.locationName);
    } else {
      folded.set(key, {
        span: {
          animal: g.animal,
          weaponType: g.weaponType,
          from,
          to,
          opens,
          closes,
          firstOpen: g.startDate,
          lastClose: end,
          firstClose: end,
          hunts: g.hunts,
        },
        names: new Set([g.locationName]),
      });
    }
  }
  return [...folded.values()].map(({ span, names }) => {
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    return { ...span, areas: names.size, names: names.size <= CALENDAR_NAMED_AREAS ? sorted : null };
  });
}

/**
 * Animals by most hunts in the window (then by name); within an animal by first day, then last day,
 * then weapon in `weaponOrder` (others after it, by name), then most areas. Openings before
 * continuing bars and closings before running ones settle the rest, then the names.
 */
export function orderSpans(spans: readonly CalendarSpan[], weaponOrder: readonly string[]): CalendarSpan[] {
  const huntsByAnimal = new Map<string, number>();
  for (const s of spans) huntsByAnimal.set(s.animal, (huntsByAnimal.get(s.animal) ?? 0) + s.hunts);
  const weaponRank = (weapon: string): number => {
    const i = weaponOrder.indexOf(weapon);
    return i === -1 ? weaponOrder.length : i;
  };
  return [...spans].sort(
    (a, b) =>
      (huntsByAnimal.get(b.animal) ?? 0) - (huntsByAnimal.get(a.animal) ?? 0) ||
      a.animal.localeCompare(b.animal) ||
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to) ||
      weaponRank(a.weaponType) - weaponRank(b.weaponType) ||
      a.weaponType.localeCompare(b.weaponType) ||
      b.areas - a.areas ||
      Number(b.opens) - Number(a.opens) ||
      Number(b.closes) - Number(a.closes) ||
      (a.names ?? []).join('\u0000').localeCompare((b.names ?? []).join('\u0000')),
  );
}

/** The animal's icon key in the profile's map, else `paw`. */
export function animalIcon(animal: string, icons: Readonly<Record<string, AnimalIconKey>>): AnimalIconKey {
  return icons[animal] ?? DEFAULT_ANIMAL_ICON;
}

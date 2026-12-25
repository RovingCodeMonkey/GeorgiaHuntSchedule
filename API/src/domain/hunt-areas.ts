/**
 * Hunts folded into one card for each area: what the public search shows while no animal is picked. An area is a public
 * land, as on the map, so a land that the booklet lists under several names is one card. Pure.
 */
import type { AnimalGroup } from './animal-groups.js';
import { NOTICE_ANIMALS } from './notices.js';
import { quickFilterAnimals, quickFilterIconName, type QuickFilter } from './quick-filters.js';
import type { HuntArea, HuntAreaFields } from './stores.js';
import { NOT_SPECIFIED } from './vocabulary.js';

/** An animal's or a group's line on an area's card. */
export interface AreaLine {
  readonly key: string;
  readonly label: string;
  /** What its icon is looked up by (`profile.animalIcons`). */
  readonly iconName: string;
  /** Whether `names` are weapons (a line of one animal) or animals (a group's). */
  readonly named: 'weapons' | 'animals';
  /** Weapons in the booklet's order, without "Not Specified"; animals in the order the booklet lists them there. */
  readonly names: readonly string[];
  /** Of its hunts with dates: the earliest and latest opening and closing. Null when none has any. */
  readonly days: {
    readonly firstOpen: string;
    readonly lastOpen: string;
    readonly firstClose: string;
    readonly lastClose: string;
  } | null;
}

/** Which animals share a line. */
interface LineRule {
  readonly key: string;
  readonly label: string;
  readonly iconName: string;
  readonly named: AreaLine['named'];
  /** Lower case. */
  readonly animals: ReadonlySet<string>;
}

/**
 * Folds hunts, in the search's order, into areas. An area takes the place of its first hunt, so every sort still works:
 * with a location, the nearest area comes first. A listing without a public land is an area by its name.
 */
export function foldAreas<H extends HuntAreaFields>(hunts: Iterable<H>): HuntArea<H>[] {
  const byKey = new Map<string | number, H[]>();
  const areas: HuntArea<H>[] = [];
  for (const hunt of hunts) {
    const key = hunt.publicLandId ?? hunt.locationName.toLowerCase();
    const there = byKey.get(key);
    if (there) there.push(hunt);
    else {
      const first = [hunt];
      byKey.set(key, first);
      areas.push({ publicLandId: hunt.publicLandId, hunts: first });
    }
  }
  return areas;
}

const lowerSet = (names: readonly string[]): ReadonlySet<string> => new Set(names.map((n) => n.toLowerCase()));

/** The header buttons' lines, then the other groups'. An animal in two of them goes in the first. */
export function areaLineRules(buttons: readonly QuickFilter[], groups: readonly AnimalGroup[]): LineRule[] {
  const shown = new Set(buttons.flatMap((b) => ('group' in b ? [b.group] : [])));
  return [
    ...buttons.map((button): LineRule => ({
      key: button.key,
      label: button.label,
      iconName: quickFilterIconName(button, groups),
      named: 'animal' in button ? 'weapons' : 'animals',
      animals: lowerSet(quickFilterAnimals(button, groups) ?? []),
    })),
    ...groups
      .filter((g) => !shown.has(g.key))
      .map((g): LineRule => ({
        key: g.key,
        label: g.label,
        iconName: g.label,
        named: 'animals',
        animals: lowerSet(g.animals),
      })),
  ];
}

/** An area's lines: by `rules`, then the animals in none of them (alligator), by name. */
export function areaLines(
  hunts: readonly HuntAreaFields[],
  rules: readonly LineRule[],
  weaponOrder: readonly string[],
): AreaLine[] {
  const byRule = new Map<LineRule, HuntAreaFields[]>();
  const loose = new Map<string, HuntAreaFields[]>();
  // By id, which is the booklet's order: the names stay the same whatever the search is sorted by.
  for (const hunt of [...hunts].sort((a, b) => a.id - b.id)) {
    const rule = rules.find((r) => r.animals.has(hunt.animal.toLowerCase()));
    if (rule) byRule.set(rule, [...(byRule.get(rule) ?? []), hunt]);
    else loose.set(hunt.animal, [...(loose.get(hunt.animal) ?? []), hunt]);
  }
  const line = (rule: Omit<LineRule, 'animals'>, there: readonly HuntAreaFields[]): AreaLine => ({
    key: rule.key,
    label: rule.label,
    iconName: rule.iconName,
    named: rule.named,
    names: rule.named === 'weapons' ? weaponsOf(there, weaponOrder) : [...new Set(there.map((h) => h.animal))],
    days: daysOf(there),
  });
  return [
    ...rules.flatMap((rule) => {
      const there = byRule.get(rule);
      return there ? [line(rule, there)] : [];
    }),
    ...[...loose]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([animal, there]) =>
        line({ key: `animal:${animal.toLowerCase()}`, label: animal, iconName: animal, named: 'weapons' }, there),
      ),
  ];
}

function weaponsOf(hunts: readonly HuntAreaFields[], weaponOrder: readonly string[]): string[] {
  const rank = (weapon: string): number => {
    const i = weaponOrder.indexOf(weapon);
    return i === -1 ? weaponOrder.length : i;
  };
  return [...new Set(hunts.map((h) => h.weaponType))]
    .filter((w) => w !== NOT_SPECIFIED)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function daysOf(hunts: readonly HuntAreaFields[]): AreaLine['days'] {
  // A hunt without a last day is one day long.
  const dated = hunts.flatMap(({ startDate, endDate }) =>
    startDate === null ? [] : [{ open: startDate, close: endDate ?? startDate }],
  );
  const opens = dated.map((d) => d.open).sort();
  const closes = dated.map((d) => d.close).sort();
  const [firstOpen, lastOpen, firstClose, lastClose] = [opens[0], opens.at(-1), closes[0], closes.at(-1)];
  if (!firstOpen || !lastOpen || !firstClose || !lastClose) return null;
  return { firstOpen, lastOpen, firstClose, lastClose };
}

const NOTICED: ReadonlySet<string> = new Set(Object.values(NOTICE_ANIMALS));

/**
 * The hunts that tell what a card needs besides its lines: the area's first in the booklet's order (`card`: its name,
 * type and hunt year), and one whose animal a rule notice can apply to (`notice`: CWD goes with deer), else null.
 */
export function areaSamples(hunts: readonly HuntAreaFields[]): {
  readonly card: number;
  readonly notice: number | null;
} {
  const lowest = (ids: readonly number[]): number => ids.reduce((a, b) => Math.min(a, b), Infinity);
  const noticed = hunts.filter((h) => NOTICED.has(h.animal.toLowerCase())).map((h) => h.id);
  return { card: lowest(hunts.map((h) => h.id)), notice: noticed.length > 0 ? lowest(noticed) : null };
}

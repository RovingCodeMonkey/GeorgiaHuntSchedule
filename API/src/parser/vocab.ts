import type { BookletProfile } from '../config/profile.js';
import type { Weekday } from '../domain/hunt.js';
import { normalizeHeader } from './text.js';

type Listings = BookletProfile['listings'];

const SPECIES_SEPARATOR = /\s*(?:&|\/|,|\bAND\b)\s*/;

/**
 * Resolves a species header ("DEER & BEAR", "SMALL GAME SEASONS", "RABBIT/FOX:")
 * to canonical animals. Returns null unless every part is a known species.
 */
export function speciesOf(text: string, vocab: Listings): string[] | null {
  const cleaned = normalizeHeader(text)
    .replace(/^[^A-Z]+/, '') // stray glyphs/digits before a box label ("0DOVE")
    .replace(vocab.headerNoise, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return null;
  const parts = cleaned.split(SPECIES_SEPARATOR).filter(Boolean);
  const animals: string[] = [];
  for (const part of parts) {
    const animal = vocab.speciesAliases[part] ?? vocab.speciesAliases[part.replace(/S$/, '')];
    if (!animal) return null;
    if (!animals.includes(animal)) animals.push(animal);
  }
  return animals.length > 0 ? animals : null;
}

/**
 * The animals a note closes in sentences of their own ("No fox squirrel, quail, bobcat, or fox hunting."), a group as
 * each of its animals ("No furbearer season."). Words that aren't an animal of ours (fox squirrel) close nothing, and
 * neither does a sentence that says more than a list of names: a part of the area ("No furbearer hunting … in archery
 * only areas."), or another rule ("No firearms deer hunting but legal firearms permitted for … small game hunting.").
 */
export function closedAnimals(text: string, profile: BookletProfile): string[] {
  const { listings, stateSeasons } = profile;
  const groups = Object.entries(stateSeasons.expansion).map(([name, animals]) => [singular(name), animals] as const);
  const closed = new Set<string>();
  // Notes are joined by "; ", and a word may be broken over two lines ("hunt- ing").
  for (const sentence of text.replace(/([a-z])- (?=[a-z])/g, '$1').split(/(?<=[.;])\s+/)) {
    const list = listings.closedAnimalsText.exec(sentence.trim())?.[1];
    const names = (list?.split(/[,/&]|\band\b|\bor\b/i) ?? []).map((name) => name.trim()).filter(Boolean);
    if (names.some((name) => name.split(' ').length > LONGEST_NAME)) continue;
    for (const word of names) {
      const group = groups.find(([name]) => name === singular(word))?.[1];
      for (const animal of group ?? speciesOf(word, listings) ?? []) closed.add(animal);
    }
  }
  return [...closed];
}

/** Words in the longest animal name a note closes ("fox squirrel", "small game"). */
const LONGEST_NAME = 2;

const singular = (word: string): string => normalizeHeader(word).replace(/S$/, '');

/**
 * Resolves a weapon sub-header to canonical weapon types: one for "ARCHERY" or "SHOTGUN ONLY", each of them for a
 * label naming several ("ARCHERY & PRIMITIVE").
 */
export function weaponsOf(text: string, vocab: Listings): readonly string[] | null {
  const weapons = vocab.weaponHeaders[normalizeHeader(text).replace(/:$/, '')];
  return weapons === undefined ? null : asList(weapons);
}

/** "RABBIT ARCHERY" → { animals: ['Rabbit'], weapons: ['Archery'] } */
export function speciesWithWeapon(
  text: string,
  vocab: Listings,
): { animals: string[]; weapons: readonly string[] } | null {
  const header = normalizeHeader(text).replace(/:$/, '');
  for (const [weaponHeader, weapons] of Object.entries(vocab.weaponHeaders)) {
    if (!header.endsWith(` ${weaponHeader}`)) continue;
    const animals = speciesOf(header.slice(0, -weaponHeader.length), vocab);
    if (animals) return { animals, weapons: asList(weapons) };
  }
  return null;
}

function asList(value: string | readonly string[]): readonly string[] {
  return typeof value === 'string' ? [value] : value;
}

/** Full or abbreviated weekday names: "Saturdays", "Sat.", "Thurs.", "Wed". */
const WEEKDAY_RE = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:days?)?\b\.?/gi;
const WEEK_ORDER: readonly Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Extracts weekday restrictions: "Wednesdays, Saturdays", "Saturdays-Sundays",
 * abbreviations ("Sun., Mon., & Thurs.") and ranges ("Wed.-Sun." → Wed…Sun).
 */
export function weekdaysOf(text: string, vocab: Listings): Weekday[] {
  const days: Weekday[] = [];
  const add = (d: Weekday): void => {
    if (!days.includes(d)) days.push(d);
  };
  let previous: { day: Weekday; end: number } | null = null;
  for (const m of text.matchAll(WEEKDAY_RE)) {
    const stem = (m[1] ?? '').toUpperCase().slice(0, 3);
    const day = Object.entries(vocab.weekdayWords).find(([word]) => word.startsWith(stem))?.[1];
    if (!day) continue;
    // A dash between two weekdays is a range ("Wed.-Sun.").
    if (previous && /^\s*[-–]\s*$/.test(text.slice(previous.end, m.index))) {
      const from = WEEK_ORDER.indexOf(previous.day);
      const to = WEEK_ORDER.indexOf(day);
      for (let k = 1; k <= (to - from + 7) % 7; k++) add(WEEK_ORDER[(from + k) % 7] ?? day);
    }
    add(day);
    previous = { day, end: m.index + m[0].length };
  }
  return days;
}

/** True when a label consists only of weekday words (plus separators/"and"). */
export function isWeekdayLabel(text: string, vocab: Listings): boolean {
  if (weekdaysOf(text, vocab).length === 0) return false;
  const rest = text.replace(WEEKDAY_RE, '').replace(/\b(and|only|during|state|seasons?|holidays?)\b/gi, '');
  return /^[\s,:;&/-]*$/.test(rest);
}

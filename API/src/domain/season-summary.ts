/** The first sentence of a season page, "when is the season?", from the statewide rows of the data. Pure. */
import { monthDay } from './day-words.js';
import { dayAfter, groupBy, type SeasonHunt } from './season-pages.js';

/** A piece of a sentence; `strong` for the dates. */
export interface TextPart {
  readonly text: string;
  readonly strong: boolean;
}

export interface SeasonSummary {
  /** For a hunt year that is on or coming, and for one that is over. */
  readonly current: readonly TextPart[];
  readonly ended: readonly TextPart[];
  /** Two lines at most, for the picture of a shared link. */
  readonly short: readonly string[];
}

/** The public land's side, for an animal without statewide dates. */
export interface PublicLandDays {
  readonly areas: number;
  readonly days: readonly Days[];
  /** Whether most of its hunts are other animals' seasons (feral hogs). */
  readonly duringOthers: boolean;
}

export interface Days {
  readonly from: string;
  readonly to: string;
}

interface Place {
  /** '' for the whole state. */
  readonly place: string;
  readonly days: readonly Days[];
}

export const plainText = (parts: readonly TextPart[]): string => parts.map((p) => p.text).join('');

/** More runs of days than this are given as their first and last day. */
const MAX_RUNS = 4;
const MAX_SHORT_RUNS = 3;
const FALCONRY = 'Falconry';

const longDay = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).format(
    Date.parse(`${iso}T00:00:00Z`),
  );

/** Writes days in full, with the year only where it isn't the one last written. Dates stand between `**`. */
class DayWriter {
  private year = '';

  private yearOf(iso: string): string {
    const year = iso.slice(0, 4);
    if (year === this.year) return '';
    this.year = year;
    return `, ${year}`;
  }

  day(iso: string): string {
    return `**${longDay(iso)}${this.yearOf(iso)}**`;
  }

  /** "November 21 to 29, 2026", "March 27 to May 15, 2027", "December 12, 2026 to January 31, 2027". */
  run({ from, to }: Days): string {
    if (from === to) return this.day(from);
    const startYear = from.slice(0, 4) === to.slice(0, 4) ? '' : this.yearOf(from);
    const end = from.slice(0, 7) === to.slice(0, 7) ? String(Number(to.slice(8, 10))) : longDay(to);
    return `**${longDay(from)}${startYear} to ${end}${this.yearOf(to)}**`;
  }

  runs(runs: readonly Days[]): string {
    const [first, last] = [runs[0], runs.at(-1)];
    if (!first || !last) return '';
    if (runs.length > MAX_RUNS) return `on set days from ${this.run({ from: first.from, to: last.to })}`;
    return listOf(runs.map((r) => this.run(r)));
  }
}

const partsOf = (marked: string): TextPart[] =>
  marked.split('**').flatMap((text, i) => (text === '' ? [] : [{ text, strong: i % 2 === 1 }]));

/** "a", "a and b", "a, b and c". */
function listOf(items: readonly string[]): string {
  const last = items.at(-1) ?? '';
  return items.length < 2 ? last : `${items.slice(0, -1).join(', ')} and ${last}`;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A name inside a sentence: "Private Lands" → "private lands"; one with initials (WMAs) stays as it is. */
const inText = (name: string): string => (/[A-Z]{2}/.test(name) ? name : name.toLowerCase()).replaceAll(' & ', ' and ');

/** Days that touch or overlap, as one. */
function joinDays(days: readonly Days[]): Days[] {
  const out: { from: string; to: string }[] = [];
  for (const { from, to } of [...days].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = out.at(-1);
    if (last && from <= dayAfter(last.to)) {
      if (to > last.to) last.to = to;
    } else out.push({ from, to });
  }
  return out;
}

function shortRuns(runs: readonly Days[]): string {
  const [first, last] = [runs[0], runs.at(-1)];
  if (!first || !last) return '';
  const told = runs.length > MAX_SHORT_RUNS ? [{ from: first.from, to: last.to }] : runs;
  return told.map(({ from, to }) => (from === to ? monthDay(from) : `${monthDay(from)} – ${monthDay(to)}`)).join(', ');
}

type DatedHunt = SeasonHunt & Days;

const placesOf = (hunts: readonly DatedHunt[]): Place[] =>
  [...groupBy(hunts, (h) => h.place)].map(([place, of]) => ({ place, days: joinDays(of) }));

const NOW = { runs: 'runs', opens: 'opens', closes: 'closes', has: 'has', have: 'have', depend: 'depend' };
const PAST: typeof NOW = {
  runs: 'ran',
  opens: 'opened',
  closes: 'closed',
  has: 'had',
  have: 'had',
  depend: 'depended',
};
type Words = typeof NOW;

/**
 * `word`: "deer" as in "deer season". Only seasons for everyone count, so a youth weekend never reads as the opening, and
 * falconry's longer dates only when there are no others.
 */
export function seasonSummary(
  word: string,
  statewide: readonly SeasonHunt[],
  publicLand: PublicLandDays,
): SeasonSummary {
  const dated = statewide.filter((h): h is DatedHunt => h.from !== null && h.to !== null && h.forEveryone);
  const ordinary = dated.filter((h) => h.weapon !== FALCONRY);
  const hunts = ordinary.length > 0 ? ordinary : dated;
  const zones = hunts.filter((h) => h.zone);
  const elsewhere = hunts.filter((h) => !h.zone);
  const weapons = [
    ...groupBy(
      elsewhere.filter((h) => h.place === '' && h.weapon !== null),
      (h) => h.weapon ?? '',
    ),
  ]
    .map(([weapon, of]) => ({ weapon, days: joinDays(of) }))
    .sort((a, b) => (a.days[0]?.from ?? '').localeCompare(b.days[0]?.from ?? ''));

  if (weapons.length > 1) return byWeapon(word, weapons, zones);
  if (elsewhere.length > 0) return byPlace(word, elsewhere);
  if (zones.length > 0) return byZone(word, placesOf(zones));
  return onPublicLand(word, publicLand);
}

const summaryOf = (sentence: (words: Words) => string, short: readonly string[]): SeasonSummary => ({
  current: partsOf(sentence(NOW)),
  ended: partsOf(sentence(PAST)),
  short: short.slice(0, 2),
});

/** "Turkey season runs … on private lands and … on WMAs, VPAs and National Forest." */
function byPlace(word: string, hunts: readonly DatedHunt[]): SeasonSummary {
  // Animals with the same dates in the same places share a sentence; others each get theirs.
  const alike = [...groupBy([...groupBy(hunts, (h) => h.animal)], ([, of]) => JSON.stringify(placesOf(of))).values()];
  const groups = alike.map((same) => ({
    name: same.length === 1 && alike.length === 1 ? word : listOf(same.map(([animal]) => animal.toLowerCase())),
    places: placesOf(same[0]?.[1] ?? []),
  }));
  return summaryOf(
    (words) => {
      const days = new DayWriter();
      return groups
        .map(({ name, places }) => {
          const when = places.map(
            (p) => `${days.runs(p.days)}${p.place === '' ? ' statewide' : ` on ${inText(p.place)}`}`,
          );
          return `${capital(name)} season ${words.runs} ${listOf(when)}.`;
        })
        .join(' ');
    },
    groups.flatMap(({ name, places }) =>
      places.map((p) => {
        const what = p.place !== '' ? p.place : groups.length > 1 ? capital(name) : 'Statewide';
        return `${what}: ${shortRuns(p.days)}`;
      }),
    ),
  );
}

/** "Bear season dates depend on the zone: … in the Northern Zone; … in the Central Zone." */
function byZone(word: string, places: readonly Place[]): SeasonSummary {
  return summaryOf(
    (words) => {
      const days = new DayWriter();
      const when = places.map((p) => `${days.runs(p.days)} in the ${p.place} Zone`).join('; ');
      return `${capital(word)} season dates ${words.depend} on the zone: ${when}.`;
    },
    places.map((p) => `${p.place} Zone: ${shortRuns(p.days)}`),
  );
}

function onPublicLand(word: string, { areas, days, duringOthers }: PublicLandDays): SeasonSummary {
  const all = joinDays(days);
  const [first, last] = [all[0], all.at(-1)];
  const where = `${String(areas)} public ${areas === 1 ? 'area' : 'areas'}`;
  return summaryOf(
    (words) => {
      const writer = new DayWriter();
      const when = first && last ? ` between ${writer.day(first.from)} and ${writer.day(last.to)}` : '';
      const why = duringOthers ? ', mostly during the areas’ other seasons' : '';
      return (
        `We have no statewide dates for ${word} hunting. ` +
        `${capital(where)} ${areas === 1 ? words.has : words.have} it${when}${why}.`
      );
    },
    [where, ...(first && last ? [shortRuns([{ from: first.from, to: last.to }])] : [])],
  );
}

interface WeaponSeason {
  readonly weapon: string;
  readonly days: readonly Days[];
}

/** "Deer season opens with archery on …, then primitive weapons on … and firearms on …", and when the last one closes. */
function byWeapon(word: string, seasons: readonly WeaponSeason[], zones: readonly DatedHunt[]): SeasonSummary {
  const [first, ...rest] = seasons;
  const last = seasons.at(-1);
  if (!first || !last) return summaryOf(() => '', []);
  const inZones = [
    ...groupBy(
      zones.filter((h) => h.weapon === last.weapon),
      (h) => h.place,
    ),
  ];
  return summaryOf(
    (words) => {
      const days = new DayWriter();
      const on = (s: WeaponSeason): string => `${inText(s.weapon)} on ${days.day(s.days[0]?.from ?? '')}`;
      return [
        `${capital(word)} season ${words.opens} with ${on(first)}, then ${listOf(rest.map(on))}.`,
        ...earlyDays(last, inZones, days, words),
        closingDays(last, inZones, days, words),
      ].join(' ');
    },
    [first, last].map((s) => `${s.weapon} ${NOW.opens} ${monthDay(s.days[0]?.from ?? '')}`),
  );
}

type HuntsByZone = readonly (readonly [zone: string, hunts: readonly DatedHunt[]])[];

const zoneNames = (names: readonly string[]): string => `the ${listOf(names)} ${names.length === 1 ? 'Zone' : 'zones'}`;

/** Days before the weapon's main opening, which only some zones have. */
function earlyDays({ weapon, days: main }: WeaponSeason, zones: HuntsByZone, days: DayWriter, words: Words): string[] {
  const opening = main[0]?.from ?? '';
  const early = zones.flatMap(([zone, of]) => of.filter((h) => h.to < opening).map((hunt) => ({ zone, hunt })));
  return [...groupBy(early, ({ hunt }) => JSON.stringify([hunt.from, hunt.to, hunt.rules])).values()].flatMap(
    (same) => {
      const hunt = same[0]?.hunt;
      if (!hunt) return [];
      const rules = hunt.rules.length === 0 ? '' : ` (${hunt.rules.join(', ').toLowerCase()})`;
      const has = same.length === 1 ? words.has : words.have;
      const where = capital(zoneNames(same.map((s) => s.zone)));
      return [`${where} also ${has} ${inText(weapon)} hunting ${days.run(hunt)}${rules}.`];
    },
  );
}

/** "Firearms season closes January 10, 2027 in most zones and January 15 in the Magenta Zone." */
function closingDays({ weapon, days: main }: WeaponSeason, zones: HuntsByZone, days: DayWriter, words: Words): string {
  const closes = `${capital(inText(weapon))} season ${words.closes}`;
  const last = zones.map(([zone, of]) => ({ zone, to: joinDays(of).at(-1)?.to ?? '' }));
  const byDay = [...groupBy(last, ({ to }) => to)].sort(([, a], [, b]) => b.length - a.length);
  if (byDay.length < 2) return `${closes} ${days.day(byDay[0]?.[0] ?? main.at(-1)?.to ?? '')}.`;
  const told = byDay.map(([to, of], i) => {
    const most = i === 0 && of.length > zones.length / 2;
    return `${days.day(to)} in ${most ? 'most zones' : zoneNames(of.map((z) => z.zone))}`;
  });
  return `${closes} ${listOf(told)}.`;
}

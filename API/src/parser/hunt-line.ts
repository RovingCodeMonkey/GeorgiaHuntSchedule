import type { BookletProfile } from '../config/profile.js';
import type { RawDateRange, SeasonLimit, SpecificationTag, Weekday } from '../domain/hunt.js';
import type { IconLegend } from '../domain/legend.js';
import type { TextItem } from '../domain/text.js';
import { parseDateList, parseMonthSpan } from './dates.js';
import { isBullet, type FontRoles } from './font-roles.js';
import { joinItems } from './layout.js';
import { resolveIcon } from './legend.js';
import { readSeasonLimit } from './season-limit.js';
import { cleanNote } from './text.js';
import { isWeekdayLabel, speciesOf, weekdaysOf } from './vocab.js';

export interface DecodedHunt {
  readonly kind: 'hunt';
  /** Set when the line overrides the box species ("Bear Only:", "Squirrel/Rabbit/Quail:"). */
  readonly animals: readonly string[] | null;
  readonly weapon: string | null;
  /** The animals the line limits to archery ("Archery only for deer"): the box's others keep their own weapon. */
  readonly archeryFor?: readonly string[];
  /** Set when the line names its own sub-area ("Islands Unit — Nov. 8-11"). */
  readonly subArea: string | null;
  readonly ranges: readonly RawDateRange[];
  readonly stateSeason: boolean;
  /** The line prints the state season beside its dates ("State season & Dec. 1-Jan. 14"): a hunt for each. */
  readonly alsoStateSeason?: boolean;
  /** What the line takes off its state season ("during State Season after Nov. 11"). */
  readonly seasonLimit?: SeasonLimit;
  /** Animals of the box that its state season leaves to hunts of their own. */
  readonly exceptAnimals?: readonly string[];
  readonly datesNotPublished: boolean;
  /** The line is a hunt whose dates the booklet left out (reported as a notice, not a gap). */
  readonly missingDates?: boolean;
  readonly weekdays: readonly Weekday[];
  readonly tags: readonly SpecificationTag[];
  readonly quotaSlots: number | null;
  readonly notes: string;
  readonly source: string;
}

export type HuntLineResult =
  | DecodedHunt
  /** Explicit "no season" statement — not a hunt and not a parsing gap. */
  | { readonly kind: 'no-season'; readonly source: string }
  /** Dated logistics line ("Pre-hunt meeting: Nov. 10") — kept as a note, not a hunt. */
  | { readonly kind: 'info'; readonly source: string }
  /** Could not find dates or a state-season reference — a gap for the LLM. */
  | {
      readonly kind: 'unparsed';
      readonly source: string;
      readonly reason: string;
      /** Icon tags decoded from the line, so gap filling can keep them. */
      readonly tags: readonly SpecificationTag[];
      readonly quotaSlots: number | null;
    };

export interface HuntLineDeps {
  readonly roles: FontRoles;
  readonly legend: IconLegend;
  readonly profile: BookletProfile;
}

/** Text before the first date, ending in ":" or a spaced dash. */
const LEADING_LABEL = /^\s*([A-Za-z][A-Za-z0-9 &/,'()-]{0,40}?)\s*(?::|\s[—–])/;
/** "Islands Unit —" (a spaced em/en dash, so "Nov. 8-11" ranges never match). */
const DASH_LABEL = /^\s*([A-Za-z][A-Za-z0-9 &/,'()-]{0,40}?)\s+[—–]\s*/;

/** "Saturdays only during statewide season": one weekday, clearly a restriction. */
const DAYS_ONLY_DURING = /\b\w+days only during\b/i;

const ARCHERY = 'Archery';

/** Decodes one "»" hunt line (plus any wrapped continuation items). */
export function decodeHuntLine(items: readonly TextItem[], deps: HuntLineDeps): HuntLineResult {
  const { roles, legend, profile } = deps;
  const vocab = profile.listings;
  const tags: SpecificationTag[] = [];
  const addTag = (tag: SpecificationTag): void => {
    if (!tags.includes(tag)) tags.push(tag);
  };

  let quotaSlots: number | null = null;
  const textItems: TextItem[] = [];
  const labelItems: TextItem[] = [];
  /** Text before the first icon on an unbulleted line ("Field 1, Q100 s Sept. 2"). */
  const prefixItems: TextItem[] = [];
  let seenGlyph = false;
  const bulleted = isBullet(items[0]?.str.trim() ?? '');

  for (const item of items) {
    const str = item.str.trim();
    if (str === '' || isBullet(str)) continue;
    const glyph = roles.quota.has(item.font) || roles.icon.has(item.font);
    if (glyph) seenGlyph = true;
    else if (!seenGlyph && !bulleted) prefixItems.push(item);

    if (roles.quota.has(item.font)) {
      for (const m of str.matchAll(/Q(\d+)?/g)) {
        addTag('Quota');
        if (m[1]) quotaSlots = Number(m[1]);
      }
      continue;
    }
    if (roles.icon.has(item.font)) {
      for (const glyph of str.split(/\s+/)) {
        const effect = resolveIcon(legend, item.font, glyph);
        if (effect?.kind === 'tag') addTag(effect.tag);
        else if (effect?.kind === 'quota') addTag('Quota');
      }
      continue;
    }
    textItems.push(item);
    if (item.font !== roles.body) labelItems.push(item);
  }

  const fullText = joinItems(textItems);
  const labelText = joinItems(labelItems);
  const source = joinItems(items.filter((i) => !isBullet(i.str)));

  // "No furbearer hunting." after real dates is a note; "No May 16-31 coyote season." is a statement.
  const cleanText = cleanNote(fullText);
  if (
    vocab.noSeasonText.test(cleanText) &&
    (/^(no|closed)\b/i.test(cleanText) || parseDateList(fullText).ranges.length === 0)
  ) {
    return { kind: 'no-season', source };
  }

  // A leading "Label:" / "Label —" before the dates.
  const leadMatch = LEADING_LABEL.exec(fullText);
  if (leadMatch && vocab.infoLineLabel.test(leadMatch[1] ?? '')) return { kind: 'info', source };

  // Inline qualifiers ("Buck Only:", "Dog/Bear:", "Youth or Veteran:").
  let animals: string[] | null = null;
  let weapon: string | null = null;
  let subArea: string | null = null;
  let remaining = fullText;

  // "Islands Unit — Nov. 8-11": a dash label names the sub-area the dates apply to.
  const dashLabel = DASH_LABEL.exec(remaining);
  const prefix = joinItems(prefixItems);
  if (dashLabel?.[1] && !speciesOf(dashLabel[1], vocab)) {
    subArea = cleanNote(dashLabel[1]);
    remaining = remaining.slice(dashLabel[0].length);
  } else if (
    seenGlyph &&
    prefix !== '' &&
    prefix.length <= 24 &&
    !prefix.includes(':') &&
    remaining.startsWith(prefix) &&
    parseDateList(prefix).ranges.length === 0 &&
    !speciesOf(prefix, vocab) &&
    !isWeekdayLabel(prefix, vocab)
  ) {
    // "Field 1, Q100 s Sept. 2": the short name before the icons is the sub-area.
    subArea = cleanNote(prefix);
    remaining = remaining.slice(prefix.length);
  }
  // "Archery only for deer" names its animals; "archery only" alone is the line's weapon (a qualifier).
  const archers = vocab.archeryOnlyText.exec(remaining)?.[1];
  const archeryFor = archers === undefined ? null : speciesOf(archers, vocab);
  for (const { pattern, effect } of vocab.qualifiers) {
    const match = pattern.exec(remaining);
    if (!match || (archeryFor && effect.weapon === ARCHERY)) continue;
    for (const tag of effect.tags ?? []) addTag(tag);
    if (effect.animals) animals = [...effect.animals];
    if (effect.weapon) weapon = effect.weapon;
    remaining = remaining.replace(match[0], ' ');
  }

  // Species override from a label segment ("Squirrel/Rabbit/Quail:").
  for (const segment of labelText.split(/:\s*/)) {
    const override = speciesOf(segment, vocab);
    if (override) {
      animals = override;
      remaining = remaining.replace(segment, ' ');
    }
  }

  // Weekdays from a bold label ("Saturdays, Tuesdays:") or, in body text, only when
  // clearly a restriction (two or more days / a range, or "Saturdays only during statewide season") —
  // "last saturday of …" is not one.
  const labelDays =
    isWeekdayLabel(labelText, vocab) || /^\W*\w+days?\b/i.test(labelText) ? weekdaysOf(labelText, vocab) : [];
  const textDays = weekdaysOf(fullText, vocab);
  const weekdays =
    labelDays.length > 0 ? labelDays : textDays.length >= 2 || DAYS_ONLY_DURING.test(fullText) ? textDays : [];

  // Dates inside parentheses are side information ("(pre-hunt meeting Nov. 11)"), not hunt days.
  const asides: string[] = [];
  remaining = remaining.replace(/\([^()]*\)/g, (aside) => {
    if (parseDateList(aside).ranges.length === 0) return aside;
    asides.push(aside);
    return ' ';
  });

  // "during State Season after Nov. 11": a limit on the state season, not a hunt day.
  const { limit: seasonLimit, rest } = readSeasonLimit(remaining, vocab);
  const parsed = parseDateList(rest);
  if (parsed.invalid.length > 0)
    return { kind: 'unparsed', source, reason: 'impossible date range (end before start)', tags, quotaSlots };
  // "during Dec., Jan., & Feb." → whole-month span when no day-level dates are given.
  const monthSpan = parsed.ranges.length === 0 ? parseMonthSpan(remaining) : null;
  const ranges = monthSpan ? [monthSpan] : parsed.ranges;
  const remainder = parsed.remainder;
  const stateSeason = ranges.length === 0 && vocab.stateSeasonText.test(fullText);
  // Beside dates only when nothing else is said of it; any other wording may limit the season, so it isn't guessed.
  const besideDates = ranges.length > 0 && vocab.stateSeasonText.test(remainder);
  const alsoStateSeason =
    besideDates && cleanNote(remainder.replace(vocab.stateSeasonText, ' ').replace(/\band\b|&/gi, ' ')) === '';
  if (besideDates && !alsoStateSeason) {
    return { kind: 'unparsed', source, reason: 'state season beside dates, in words not known', tags, quotaSlots };
  }
  const datesNotPublished = ranges.length === 0 && !stateSeason && vocab.datesNotPublishedText.test(fullText);

  // Drop boilerplate ("State Seasons", weekday labels); keep any real sentence intact.
  let stripped = remainder;
  if (stateSeason) stripped = stripped.replace(vocab.stateSeasonText, ' ');
  if (alsoStateSeason) stripped = '';
  if (weekdays.length > 0) stripped = stripped.replace(/\b(sun|mon|tues?|wednes|thurs?|fri|satur)days?\b,?/gi, ' ');
  stripped = cleanNote(stripped.replace(/\b(during|only)\b/gi, ' '));
  const notes = cleanNote([stripped === '' ? '' : stateSeason ? remainder : stripped, ...asides].join(' '));

  // A label waiting for dates ("Buck Only (…):") or a line of icons only ("W C Q30"): the
  // booklet printed no dates. Keep the hunt, flagged, instead of guessing.
  const missingDates = /:\s*$/.test(fullText) || cleanNote(fullText) === '';
  if (ranges.length === 0 && !stateSeason && !datesNotPublished && !missingDates) {
    return { kind: 'unparsed', source, reason: 'no dates or state-season reference found', tags, quotaSlots };
  }

  return {
    kind: 'hunt',
    animals,
    weapon,
    ...(archeryFor ? { archeryFor } : {}),
    subArea,
    ranges,
    stateSeason,
    ...(alsoStateSeason ? { alsoStateSeason } : {}),
    ...(seasonLimit ? { seasonLimit } : {}),
    datesNotPublished: datesNotPublished || (ranges.length === 0 && !stateSeason),
    missingDates: ranges.length === 0 && !stateSeason && !datesNotPublished,
    weekdays,
    tags: ranges.length === 0 && !stateSeason && !datesNotPublished ? [...tags, 'Dates Not Published'] : tags,
    quotaSlots,
    notes,
    source,
  };
}

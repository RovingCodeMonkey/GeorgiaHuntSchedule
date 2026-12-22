import dayjs from 'dayjs';
import type { AnimalIconKey, CalendarMonthsSearchBody, CalendarSearchBody, CalendarSpanDto } from '../api/client';
import type { ApiSearchBody } from '../search/request';
import type { CalendarEventFilter, SearchState } from '../search/schema';
import { countLabel, isUnspecifiedWeapon } from '../search/format';
import type { CalendarRange } from './window';

/**
 * The calendar request: the search's filters (side, hunt year, location, animals…) for the week
 * shown. The search's own dates, sort and paging don't apply; the API ignores them anyway.
 */
export function toCalendarBody(body: ApiSearchBody, range: Pick<CalendarRange, 'from' | 'to'>): CalendarSearchBody {
  return { ...toMonthsBody(body), from: range.from, to: range.to };
}

/**
 * The month rail's request: the search's filters for the whole hunt year (the API counts August to
 * May). The month grid's request is `toCalendarBody` with the grid's days (up to six weeks).
 */
export function toMonthsBody(body: ApiSearchBody): CalendarMonthsSearchBody {
  const {
    start_date: _start,
    end_date: _end,
    include_undated: _undated,
    sort: _sort,
    limit: _limit,
    offset: _offset,
    ...filters
  } = body;
  return filters;
}

/** One animal's bars, under its heading. */
export interface AnimalSection {
  readonly animal: string;
  readonly icon: AnimalIconKey;
  readonly spans: readonly CalendarSpanDto[];
}

/**
 * Bars grouped by animal, in the API's order (most hunts first), keeping those that open (`open`)
 * or close (`close`) this week; absent = every bar.
 */
export function spansByAnimal(
  spans: readonly CalendarSpanDto[],
  events: CalendarEventFilter | undefined,
): AnimalSection[] {
  const sections = new Map<string, { icon: AnimalIconKey; spans: CalendarSpanDto[] }>();
  for (const span of spans) {
    if (events === 'open' && !span.opens) continue;
    if (events === 'close' && !span.closes) continue;
    const section = sections.get(span.animal) ?? { icon: span.icon, spans: [] };
    section.spans.push(span);
    sections.set(span.animal, section);
  }
  return [...sections].map(([animal, s]) => ({ animal, icon: s.icon, spans: s.spans }));
}

/**
 * A bar's identity in its week: its animal (or picked group), weapon, days and ends. The animal is in it,
 * so Deer's and Bear's bars with the same weapon and days stay apart (the open bars, the drawer's groups).
 */
export function spanKey(
  span: Pick<CalendarSpanDto, 'animal' | 'weapon_type' | 'from' | 'to' | 'opens' | 'closes'>,
): string {
  return [span.animal, span.weapon_type, span.from, span.to, String(span.opens), String(span.closes)].join('|');
}

/** The bar's first and last day columns, 1–7 (Monday = 1). */
export function spanColumns(
  span: Pick<CalendarSpanDto, 'from' | 'to'>,
  week: Pick<CalendarRange, 'days'>,
): { readonly start: number; readonly end: number } {
  const start = week.days.indexOf(span.from);
  const end = week.days.indexOf(span.to);
  return { start: start === -1 ? 1 : start + 1, end: end === -1 ? week.days.length : end + 1 };
}

/** Whether the booklet names the bar's weapon (dove, alligator, waterfowl… say "Not Specified"). */
const namesWeapon = (span: Pick<CalendarSpanDto, 'weapon_type'>): boolean => !isUnspecifiedWeapon(span.weapon_type);

/** "Deer · Archery"; just "Dove" when the booklet names no weapon. */
export function spanTitle(span: Pick<CalendarSpanDto, 'animal' | 'weapon_type'>): string {
  return namesWeapon(span) ? `${span.animal} · ${span.weapon_type}` : span.animal;
}

/** How many of a bar's area names its List link carries; past that the animal, weapon and days pick the hunts. */
export const LINK_NAMES = 5;

/**
 * Where, in the bar's title: the area's name when it has one ("Allatoona WMA"), else "138 areas"
 * (the bar's drawer lists them). A picked group's bar ("Small game") first says which
 * animals: "Rabbit, Squirrel · 3 areas".
 */
export function spanPlace(span: Pick<CalendarSpanDto, 'areas' | 'names' | 'group' | 'animals'>): string {
  const where = span.areas === 1 && span.names[0] !== undefined ? span.names[0] : countLabel(span.areas, 'area');
  return span.group === null ? where : `${span.animals.join(', ')} · ${where}`;
}

const shortDate = (day: string): string => dayjs(day).format('MMM D');
const weekday = (day: string): string => dayjs(day).format('ddd');

/** What happens on screen: "Opens Wed", "Closes Sat" (either, both or neither). */
export function spanEdges(span: Pick<CalendarSpanDto, 'from' | 'to' | 'opens' | 'closes'>): string[] {
  return [
    ...(span.opens ? [`Opens ${weekday(span.from)}`] : []),
    ...(span.closes ? [`Closes ${weekday(span.to)}`] : []),
  ];
}

/**
 * The real ends of a bar that runs off the week: "since Sep 12" (the earliest opening), "until Oct 10"
 * or, when the hunts merged into it close on different days, "until Oct 10 – Jan 15".
 */
export function spanEnds(
  span: Pick<CalendarSpanDto, 'opens' | 'closes' | 'first_open' | 'first_close' | 'last_close'>,
): string[] {
  const until =
    span.first_close === span.last_close
      ? shortDate(span.last_close)
      : `${shortDate(span.first_close)} – ${shortDate(span.last_close)}`;
  return [...(span.opens ? [] : [`since ${shortDate(span.first_open)}`]), ...(span.closes ? [] : [`until ${until}`])];
}

/**
 * The bar's label under its animal heading, on two lines: the weapon (none when the booklet names none)
 * and where ("Archery · 138 areas"), then what happens this week and the real ends ("Opens Sat · until
 * Oct 16").
 */
export function spanLabel(span: CalendarSpanDto): { readonly main: string; readonly sub: string } {
  return {
    main: [...(namesWeapon(span) ? [span.weapon_type] : []), spanPlace(span)].join(' · '),
    sub: [...spanEdges(span), ...spanEnds(span)].join(' · '),
  };
}

/**
 * Whether "Opens" and "Closes" fit inside a bar of `days` days. Desktop: two days or more, or one day
 * with a single word. Phones (about 40 px a day at 320 px): two days for one word, three for both.
 */
export function capWordsFit(days: number, both: boolean, wide: boolean): boolean {
  if (wide) return days > 1 || !both;
  return days >= (both ? 3 : 2);
}

/**
 * Everything the bar draws, for screen readers and voice control: "Archery · 138 areas · Opens Sat · until
 * Oct 16; Deer, opens Saturday, Sep 12". It starts with the bar's own label, so a voice command naming
 * what the bar shows finds it, then gives the animal (the heading above it) and the days in full: the
 * day header is hidden from screen readers.
 */
export function spanAccessibleName(span: CalendarSpanDto, week: Pick<CalendarRange, 'from' | 'to'>): string {
  const day = (d: string): string => dayjs(d).format('dddd, MMM D');
  const days =
    span.opens && span.closes
      ? span.from === span.to
        ? `opens and closes ${day(span.from)}`
        : `opens ${day(span.from)}, closes ${day(span.to)}`
      : span.opens
        ? `opens ${day(span.from)}`
        : span.closes
          ? `closes ${day(span.to)}`
          : span.from === week.from && span.to === week.to
            ? 'open all week'
            : `open ${day(span.from)} to ${day(span.to)}`;
  const { main, sub } = spanLabel(span);
  return `${[main, sub].filter((t) => t !== '').join(' · ')}; ${span.animal}, ${days}`;
}

type SpanHunts = Pick<CalendarSpanDto, 'from' | 'to' | 'animal' | 'group' | 'weapon_type' | 'names'>;

/** What picks a bar's hunts: its animal (or its picked group), and its weapon when the booklet names one. */
function spanWhat(
  span: Pick<CalendarSpanDto, 'animal' | 'group' | 'weapon_type'>,
): Pick<SearchState, 'animal' | 'animal_group' | 'weapon'> {
  return {
    ...(span.group === null
      ? { animal: [span.animal], animal_group: undefined }
      : { animal: undefined, animal_group: [span.group] }),
    // "Not Specified" is no weapon to filter by: the animal and days pick those hunts.
    weapon: namesWeapon(span) ? [span.weapon_type] : undefined,
  };
}

/**
 * The List view of a bar's hunts: hunts open on its days, of its animal (or its picked group, when
 * the calendar grouped them: `group`) and weapon, and at its areas when there are `LINK_NAMES` or
 * fewer (more would make a long URL; the animal, weapon and days already pick them). Other filters stay.
 */
export function spanSearch(span: SpanHunts): Partial<SearchState> {
  return {
    view: 'list',
    when: 'dates',
    start_date: span.from,
    end_date: span.to,
    ...spanWhat(span),
    ...(span.names.length > 0 && span.names.length <= LINK_NAMES ? { location_name: [...span.names] } : {}),
  };
}

/**
 * The search for a bar's hunts in the calendar's drawer: the calendar's filters with the bar's days,
 * animal (or group), weapon and every one of its areas (a POST body: no URL to keep short), the
 * first `limit`.
 */
export function spanHuntsBody(body: ApiSearchBody, span: SpanHunts, limit: number): ApiSearchBody {
  const {
    include_undated: _undated,
    offset: _offset,
    animal: _animal,
    animal_group: _group,
    weapon: _weapon,
    location_name: _names,
    ...rest
  } = body;
  const what = spanWhat(span);
  return {
    ...rest,
    ...(what.animal ? { animal: [...what.animal] } : {}),
    ...(what.animal_group ? { animal_group: [...what.animal_group] } : {}),
    ...(what.weapon ? { weapon: [...what.weapon] } : {}),
    start_date: span.from,
    end_date: span.to,
    location_name: [...span.names],
    limit,
    offset: 0,
  };
}

/** How many hunts some bars hold, and at how many areas. */
export function spanCounts(spans: readonly Pick<CalendarSpanDto, 'hunts' | 'names'>[]): {
  readonly hunts: number;
  readonly areas: number;
} {
  return {
    hunts: spans.reduce((n, s) => n + s.hunts, 0),
    areas: new Set(spans.flatMap((s) => s.names)).size,
  };
}

/** A section's summary when folded: "12 bars · 340 hunts · 88 areas". */
export function sectionSummary(spans: readonly Pick<CalendarSpanDto, 'hunts' | 'names'>[]): string {
  const { hunts, areas } = spanCounts(spans);
  return [countLabel(spans.length, 'bar'), countLabel(hunts, 'hunt'), countLabel(areas, 'area')].join(' · ');
}

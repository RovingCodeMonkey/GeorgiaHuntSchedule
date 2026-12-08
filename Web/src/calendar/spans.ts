import dayjs from 'dayjs';
import type { AnimalIconKey, CalendarSearchBody, CalendarSpanDto } from '../api/client';
import type { ApiSearchBody } from '../search/request';
import type { CalendarEventFilter, SearchState } from '../search/schema';
import { countLabel } from '../search/format';
import type { CalendarRange } from './window';

/**
 * The calendar request: the search's filters (side, hunt year, location, animals…) for the week
 * shown. The search's own dates, sort and paging don't apply; the API ignores them anyway.
 */
export function toCalendarBody(body: ApiSearchBody, range: Pick<CalendarRange, 'from' | 'to'>): CalendarSearchBody {
  const {
    start_date: _start,
    end_date: _end,
    include_undated: _undated,
    sort: _sort,
    limit: _limit,
    offset: _offset,
    ...filters
  } = body;
  return { ...filters, from: range.from, to: range.to };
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

/** The bar's first and last day columns, 1–7 (Sunday = 1). */
export function spanColumns(
  span: Pick<CalendarSpanDto, 'from' | 'to'>,
  week: Pick<CalendarRange, 'days'>,
): { readonly start: number; readonly end: number } {
  const start = week.days.indexOf(span.from);
  const end = week.days.indexOf(span.to);
  return { start: start === -1 ? 1 : start + 1, end: end === -1 ? week.days.length : end + 1 };
}

/** The booklet's weapon for hunts that name none (dove, alligator, waterfowl…). */
const NO_WEAPON = 'not specified';

const namesWeapon = (span: Pick<CalendarSpanDto, 'weapon_type'>): boolean =>
  span.weapon_type.toLowerCase() !== NO_WEAPON;

/** "Deer · Archery"; just "Dove" when the booklet names no weapon. */
export function spanTitle(span: Pick<CalendarSpanDto, 'animal' | 'weapon_type'>): string {
  return namesWeapon(span) ? `${span.animal} · ${span.weapon_type}` : span.animal;
}

/**
 * Where: the area names when there are a few ("Allatoona WMA, Pine Log WMA"), else "138 areas". A
 * picked group's bar ("Small game") first says which animals: "Rabbit, Squirrel · 3 areas".
 */
export function spanPlace(span: Pick<CalendarSpanDto, 'areas' | 'names' | 'group' | 'animals'>): string {
  const where = span.names ? span.names.join(', ') : countLabel(span.areas, 'area');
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
 * The bar's label under its animal heading: weapon (none when the booklet names none), where, what
 * happens this week, and the real ends: "Archery · 138 areas · Opens Sat · until Oct 16".
 */
export function spanLabel(span: CalendarSpanDto): string {
  return [
    ...(namesWeapon(span) ? [span.weapon_type] : []),
    spanPlace(span),
    ...spanEdges(span),
    ...spanEnds(span),
  ].join(' · ');
}

/**
 * Everything the bar draws, for screen readers: "Deer · Archery at 138 areas, open all week, since
 * Sep 12, until Oct 10". The day header is hidden from them, so the days are spelled out here.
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
  return [`${spanTitle(span)} at ${spanPlace(span)}`, days, ...spanEnds(span)].join(', ');
}

/**
 * The List view of a bar's hunts: hunts open on its days, of its animal (or its picked group, when
 * the calendar grouped them: `group`) and weapon, and at its areas when it names them. Other
 * filters stay.
 */
export function spanSearch(
  span: Pick<CalendarSpanDto, 'from' | 'to' | 'animal' | 'group' | 'weapon_type' | 'names'>,
): Partial<SearchState> {
  return {
    view: 'list',
    when: 'dates',
    start_date: span.from,
    end_date: span.to,
    ...(span.group === null
      ? { animal: [span.animal], animal_group: undefined }
      : { animal: undefined, animal_group: [span.group] }),
    weapon: [span.weapon_type],
    ...(span.names ? { location_name: [...span.names] } : {}),
  };
}

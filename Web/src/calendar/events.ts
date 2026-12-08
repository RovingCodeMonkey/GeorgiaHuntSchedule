import type { CalendarEventDto, CalendarEventKind, CalendarSearchBody } from '../api/client';
import type { ApiSearchBody } from '../search/request';
import type { SearchState } from '../search/schema';
import { countLabel } from '../search/format';
import type { CalendarRange } from './window';

/** Groups a day cell shows before "+N more" (desktop month grid). */
export const CELL_EVENTS = 4;

export const EVENT_TAGS: Readonly<Record<CalendarEventKind, string>> = { open: 'Opens', close: 'Closes' };

/**
 * The calendar request: the search's filters (side, hunt year, location, animals…) for the days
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

/**
 * Events by day, in the API's order (openings first, then most areas), keeping only the kind
 * asked for (`events` absent = both).
 */
export function eventsByDay(
  events: readonly CalendarEventDto[],
  kind: CalendarEventKind | undefined,
): ReadonlyMap<string, readonly CalendarEventDto[]> {
  const days = new Map<string, CalendarEventDto[]>();
  for (const event of events) {
    if (kind !== undefined && event.kind !== kind) continue;
    const list = days.get(event.date) ?? [];
    list.push(event);
    days.set(event.date, list);
  }
  return days;
}

/** The first `max` events of a day, and how many more there are. */
export function splitShown<T>(
  events: readonly T[],
  max: number = CELL_EVENTS,
): { readonly shown: readonly T[]; readonly more: number } {
  return events.length > max
    ? { shown: events.slice(0, max - 1), more: events.length - max + 1 }
    : { shown: events, more: 0 };
}

/** The booklet's weapon for hunts that name none (dove, alligator, waterfowl…). */
const NO_WEAPON = 'not specified';

/** "Deer · Archery"; just "Dove" when the booklet names no weapon. */
export function eventTitle(event: Pick<CalendarEventDto, 'animal' | 'weapon_type'>): string {
  return event.weapon_type.toLowerCase() === NO_WEAPON ? event.animal : `${event.animal} · ${event.weapon_type}`;
}

/** Where: the area names when there are a few ("Allatoona WMA, Pine Log WMA"), else "at 138 areas". */
export function eventPlace(event: Pick<CalendarEventDto, 'areas' | 'names'>): string {
  return event.names ? event.names.join(', ') : `at ${countLabel(event.areas, 'area')}`;
}

/**
 * The List view of an event's hunts: hunts open on that day, of that animal (or that picked group,
 * when the calendar grouped them: `group`) and weapon, and at those areas when the event names them.
 * Other filters stay.
 */
export function eventSearch(
  event: Pick<CalendarEventDto, 'date' | 'animal' | 'group' | 'weapon_type' | 'names'>,
): Partial<SearchState> {
  return {
    view: 'list',
    when: 'dates',
    start_date: event.date,
    end_date: event.date,
    ...(event.group === null
      ? { animal: [event.animal], animal_group: undefined }
      : { animal: undefined, animal_group: [event.group] }),
    weapon: [event.weapon_type],
    ...(event.names ? { location_name: [...event.names] } : {}),
  };
}

/**
 * Area cards: with no animal picked, public land shows one card for each area instead of one for each hunt. What an
 * area's card says, and the search for its hunts. Pure.
 */
import type { AreaCardDto, AreaLineDto, AreaSearchResponse } from '../api/client';
import { countLabel, daysLabel } from './format';
import type { ApiSearchBody } from './request';
import { scopeOf, type SearchState } from './schema';

/** Whether the results' cards are areas: on public land, whatever else is set, until an animal or a group is picked. */
export function showsAreas(search: SearchState): boolean {
  return scopeOf(search) === 'public' && !search.animal?.length && !search.animal_group?.length;
}

/** "152 areas · 1,864 hunts". */
export function areasCountLabel({ total, hunt_total }: Pick<AreaSearchResponse, 'total' | 'hunt_total'>): string {
  return `${countLabel(total, 'area')} · ${countLabel(hunt_total, 'hunt')}`;
}

/** A group's animals named before "+5 more". */
const MAX_ANIMALS = 3;

/** "Archery, Firearms", or "Squirrel, Rabbit, Quail +5 more"; null when the booklet names no weapon. */
export function lineNames({ named, names }: Pick<AreaLineDto, 'named' | 'names'>): string | null {
  if (names.length === 0) return null;
  const more = named === 'animals' ? names.length - MAX_ANIMALS : 0;
  return more > 0 ? `${names.slice(0, MAX_ANIMALS).join(', ')} +${String(more)} more` : names.join(', ');
}

/**
 * When a line's hunts are: "until Jan 10", or "until Dec 22 – Feb 28" when they close on different days. If one isn't
 * open yet on the first day searched, or every date is searched, their first and last day: "Sep 12 – Jan 10".
 */
export function lineDays(days: AreaLineDto['days'], firstDay: string | undefined): string {
  if (days === null) return 'dates not published';
  if (firstDay === undefined || days.last_open > firstDay) return daysLabel(days.first_open, days.last_close);
  return `until ${daysLabel(days.first_close, days.last_close)}`;
}

/** An area's hunts as the search found them, the first `limit`. A listing without a land is found by its name. */
export function areaHuntsBody(
  body: ApiSearchBody,
  area: Pick<AreaCardDto, 'public_land_id' | 'name'>,
  limit: number,
): ApiSearchBody {
  return {
    ...body,
    ...(area.public_land_id === null
      ? { location_name: [area.name] }
      : { public_land: [String(area.public_land_id)] }),
    limit,
    offset: 0,
  };
}

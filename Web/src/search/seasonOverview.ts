/** The words and order of the season overview's rows, on the front page and in the calendar. Pure. */
import type { OffSeason } from '@ga-hunts/api/season-phase';
import { daysBetween, inDays, namesLine } from '@ga-hunts/api/season-words';
import dayjs from 'dayjs';
import type { SeasonOverviewRowDto } from '../api/client';
import { countLabel } from './format';
import type { SearchState } from './schema';
import { compactSearch } from './url';

/** "in 33 days" helps only while the wait is short. */
const MAX_COUNTDOWN_DAYS = 60;

/** After the season in the buttons' order; before it what opens first, then at most areas. */
export function overviewOrder(rows: readonly SeasonOverviewRowDto[], phase: OffSeason): SeasonOverviewRowDto[] {
  if (phase === 'ended') return [...rows];
  return [...rows].sort((a, b) => a.from.localeCompare(b.from) || b.opening.areas - a.opening.areas);
}

/** "Opens Sat, Sep 12"; with the year when that isn't this one: "Opens Apr 3, 2027". */
export function opensLabel(from: string, today: string): string {
  return `Opens ${dayjs(from).format(from.slice(0, 4) === today.slice(0, 4) ? 'ddd, MMM D' : 'MMM D, YYYY')}`;
}

/** "in 33 days", or null when it is too far off. */
export function countdown(from: string, today: string): string | null {
  return daysBetween(today, from) < MAX_COUNTDOWN_DAYS ? inDays(today, from) : null;
}

/** "Squirrel, raccoon, opossum · 137 areas". */
export function openingLine({ names, areas }: SeasonOverviewRowDto['opening']): string {
  const where = countLabel(areas, 'area');
  return names.length === 0 ? where : `${namesLine(names)} · ${where}`;
}

/** What only a calendar bar's stripes and length show, for a screen reader, after the row's own words. */
export function barMeaning({ to }: Pick<SeasonOverviewRowDto, 'to'>, phase: OffSeason): string {
  return phase === 'ended' ? 'last season' : `until ${dayjs(to).format('MMM D')}`;
}

/** Whether something is set that narrows the calendar: its days replace the search's, and it has no sort or pages. */
export function narrowsCalendar(search: SearchState): boolean {
  const {
    view: _view,
    season: _season,
    scope: _scope,
    on: _on,
    events: _events,
    cal: _cal,
    period: _period,
    mine: _mine,
    when: _when,
    start_date: _start,
    end_date: _end,
    include_undated: _undated,
    sort: _sort,
    page: _page,
    page_size: _size,
    near: _near,
    ...filters
  } = search;
  return Object.keys(compactSearch(filters)).length > 0;
}

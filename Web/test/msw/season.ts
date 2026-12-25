import { http, HttpResponse } from 'msw';
import type { FilterOptions, SeasonOverviewDto, SeasonOverviewRowDto } from '../../src/api/client';
import { QUICK_FILTERS } from './quickFilters';

type SeasonFacts = Pick<FilterOptions, 'latestDates' | 'regulations'>;

/** Filter options that say nothing of the season's days: the page then stays as in season, whatever the test's day. */
export const IN_SEASON: SeasonFacts = {
  latestDates: null,
  regulations: { bookletMonth: 'August', url: 'https://regulations.test/' },
};

/** The 2026–27 season's real days. */
export const SEASON_2026: SeasonFacts = {
  ...IN_SEASON,
  latestDates: { season: 2026, opens: '2026-08-14', closes: '2027-05-31' },
};

type RowFacts = Pick<SeasonOverviewRowDto, 'areas' | 'runs' | 'from' | 'to' | 'opening'>;

function row(key: string, facts: RowFacts): SeasonOverviewRowDto {
  const entry = QUICK_FILTERS.find((q) => q.key === key);
  if (!entry) throw new Error(`no ${key} button`);
  return { ...entry, ...facts };
}

/** Three of the 2026–27 rows, in the buttons' order. */
export const OVERVIEW_2026: SeasonOverviewDto = {
  dates: { season: 2026, opens: '2026-08-14', closes: '2027-05-31' },
  first: { date: '2026-08-14', animals: ['Alligator'], areas: 1, area: 'Altamaha WMA' },
  rows: [
    row('deer', {
      areas: 151,
      runs: [{ from: '2026-09-12', to: '2027-01-31', areas: 151 }],
      from: '2026-09-12',
      to: '2027-01-31',
      opening: { names: ['Archery'], areas: 142 },
    }),
    row('turkey', {
      areas: 122,
      runs: [
        { from: '2026-11-18', to: '2026-11-21', areas: 1 },
        { from: '2027-04-03', to: '2027-05-15', areas: 122 },
      ],
      from: '2027-04-03',
      to: '2027-05-15',
      opening: { names: [], areas: 93 },
    }),
    row('small-game', {
      areas: 145,
      runs: [{ from: '2026-08-15', to: '2027-02-28', areas: 145 }],
      from: '2026-08-15',
      to: '2027-02-28',
      opening: { names: ['Squirrel', 'Raccoon', 'Opossum'], areas: 137 },
    }),
  ],
};

/** GET /api/hunts/season-overview. */
export const seasonOverviewHandler = (overview: SeasonOverviewDto = OVERVIEW_2026) =>
  http.get('*/api/hunts/season-overview', () => HttpResponse.json({ overview }));

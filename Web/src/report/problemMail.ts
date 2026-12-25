import type { HuntDto } from '../api/client';
import { areaPath, areaParam } from '@ga-hunts/api/addresses';
import { STATE } from '../app/addresses';
import { dateRangeLabel, huntTitle, seasonLabelShort } from '../search/format';

/** What a report is about. Public facts only: nothing here may say who reports it, or where they are. */
export interface ProblemSubject {
  readonly area: string;
  /** null for a statewide season, which has no page of its own. */
  readonly landId: number | null;
  /** null before any booklet is imported. */
  readonly season: number | null;
  /** The hunt, when the report is about one. */
  readonly hunt?: { readonly id: number; readonly name: string; readonly dates: string };
}

export const huntSubject = (hunt: HuntDto): ProblemSubject => ({
  area: hunt.location_name,
  landId: hunt.public_land_id,
  season: hunt.season_start_year,
  hunt: {
    id: hunt.id,
    name: huntTitle(hunt),
    dates: dateRangeLabel(hunt.start_date, hunt.end_date) ?? 'Dates not published',
  },
});

/** A link that starts an email about a wrong date or area, with what it is about filled in. `origin` is the site's. */
export function problemMail(address: string, { area, landId, season, hunt }: ProblemSubject, origin: string): string {
  const year = season === null ? null : seasonLabelShort(season);
  const subject = ['Problem', hunt ? `${hunt.name} at ${area}` : area].join(': ') + (year === null ? '' : ` (${year})`);
  const lines = [
    'What is wrong?',
    '',
    '',
    '',
    `Area: ${area}`,
    ...(hunt ? [`Hunt: ${hunt.name} (number ${String(hunt.id)})`, `Dates on the site: ${hunt.dates}`] : []),
    ...(year === null ? [] : [`Hunt year: ${year}`]),
    ...(landId === null ? [] : [`Page: ${origin}${areaPath(STATE, areaParam(landId, area))}`]),
  ];
  // Line ends as mail programs expect them (RFC 6068).
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\r\n'))}`;
}

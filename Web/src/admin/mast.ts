/**
 * The acorn survey's forms (pure): a year's ratings grid, typed from DNR's PDF or pasted from a
 * spreadsheet, and our route table (which public land each route describes). The server checks both
 * again and previews them before anything changes.
 */
import type { SourceFormInput } from './api';

export type MastSurveyInput = Extract<SourceFormInput, { surveyed_on: string }>;
export type MastRoutesTable = Exclude<SourceFormInput, { kind: 'cwd' } | { format: string } | { season: number }>;
export type MastRouteRow = MastRoutesTable['routes'][number];
export type MastRatingsRow = MastSurveyInput['north_georgia'];
export type MastColumn = keyof MastRatingsRow;
export type MastRating = NonNullable<MastRatingsRow[MastColumn]>;
type Ecoregion = MastSurveyInput['ecoregions'][number]['ecoregion'];

export const MAST_COLUMNS: readonly { readonly key: MastColumn; readonly label: string }[] = [
  { key: 'white_oak', label: 'White oak' },
  { key: 'red_oak', label: 'Red oak' },
  { key: 'chestnut_oak', label: 'Chestnut oak' },
  { key: 'total_oak', label: 'Total oak' },
  { key: 'hickory', label: 'Hickory' },
];
export const MAST_RATINGS: readonly MastRating[] = ['Good', 'Fair', 'Poor'];
export const MAST_REGIONS: readonly { readonly key: Ecoregion; readonly label: string }[] = [
  { key: 'blue_ridge', label: 'Blue Ridge' },
  { key: 'ridge_valley', label: 'Ridge and Valley' },
  { key: 'upper_piedmont', label: 'Upper Piedmont' },
];

export function isMastSurvey(input: SourceFormInput): input is MastSurveyInput {
  return 'season' in input && 'surveyed_on' in input;
}

export function isMastRoutes(input: SourceFormInput): input is MastRoutesTable {
  return 'routes' in input && !('season' in input) && !('format' in input);
}

const BLANK: MastRatingsRow = { white_oak: null, red_oak: null, chestnut_oak: null, total_oak: null, hickory: null };

/** A new year's grid: the route table's routes and every region, nothing rated yet. */
export function blankSurvey(season: number, routes: readonly string[]): MastSurveyInput {
  return {
    season,
    surveyed_on: '',
    pdf: '',
    routes: routes.map((route) => ({ route, ...BLANK })),
    ecoregions: MAST_REGIONS.map((r) => ({ ecoregion: r.key, ...BLANK })),
    north_georgia: BLANK,
  };
}

/** A grid row: a route (`route:<name>`), a region (`region:<key>`) or the north Georgia total (`total`). */
export type GridRow = `route:${string}` | `region:${string}` | 'total';

export function withRating(
  survey: MastSurveyInput,
  row: GridRow,
  column: MastColumn,
  value: MastRating | null,
): MastSurveyInput {
  if (row === 'total') return { ...survey, north_georgia: { ...survey.north_georgia, [column]: value } };
  const [kind, name] = [row.slice(0, row.indexOf(':')), row.slice(row.indexOf(':') + 1)];
  if (kind === 'route') {
    return { ...survey, routes: survey.routes.map((r) => (r.route === name ? { ...r, [column]: value } : r)) };
  }
  return {
    ...survey,
    ecoregions: survey.ecoregions.map((r) => (r.ecoregion === name ? { ...r, [column]: value } : r)),
  };
}

/** "Good", "g", "FAIR", "p" → the rating; blank, "-" or "—" → null; anything else → undefined. */
function ratingOf(cell: string): MastRating | null | undefined {
  const t = cell.trim().toLowerCase();
  if (t === '' || t === '-' || t === '—' || t === 'n/a') return null;
  return MAST_RATINGS.find((r) => r.toLowerCase() === t || r[0]?.toLowerCase() === t);
}

const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Which grid row a pasted name is: a route (exactly, ignoring case and punctuation), a region, the total. */
function rowOf(survey: MastSurveyInput, name: string): GridRow | null {
  const n = norm(name);
  const route = survey.routes.find((r) => norm(r.route) === n);
  if (route) return `route:${route.route}`;
  const region = MAST_REGIONS.find((r) => n.startsWith(norm(r.label)));
  if (region) return `region:${region.key}`;
  if (n.startsWith('north georgia') || n === 'total' || n === 'overall') return 'total';
  return null;
}

/**
 * Fills the grid from rows pasted out of a spreadsheet (tabs, or commas): a name, then the five
 * ratings in DNR's order. A header row and unknown names are skipped; unknown names are returned.
 */
export function pasteRatings(
  survey: MastSurveyInput,
  text: string,
): { survey: MastSurveyInput; filled: number; unknown: string[] } {
  let next = survey;
  let filled = 0;
  const unknown: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const cells = line.includes('\t') ? line.split('\t') : line.split(',');
    const [name = '', ...values] = cells.map((c) => c.trim());
    const ratings = values.slice(0, MAST_COLUMNS.length).map(ratingOf);
    if (ratings.length === 0 || ratings.some((r) => r === undefined)) {
      if (!/oak|hickory/i.test(line)) unknown.push(name); // a header row isn't reported
      continue;
    }
    const row = rowOf(next, name);
    if (!row) {
      unknown.push(name);
      continue;
    }
    MAST_COLUMNS.forEach((c, i) => {
      next = withRating(next, row, c.key, ratings[i] ?? null);
    });
    filled++;
  }
  return { survey: next, filled, unknown };
}

/** "112 of 145 ratings typed". */
export function ratingsTyped(survey: MastSurveyInput): string {
  const rows = [...survey.routes, ...survey.ecoregions, survey.north_georgia];
  const all = rows.length * MAST_COLUMNS.length;
  const typed = rows.reduce((n, r) => n + MAST_COLUMNS.filter((c) => r[c.key] !== null).length, 0);
  return `${String(typed)} of ${String(all)} ratings typed`;
}

/** A route table row as typed: the WMA, or the counties as one comma-separated text. */
export interface RouteDraft {
  /** The row's key while editing (rows can be renamed). */
  readonly id: number;
  readonly route: string;
  readonly wma: string;
  readonly counties: string;
}

export function routeDrafts(table: MastRoutesTable | null): RouteDraft[] {
  return (table?.routes ?? []).map((r: MastRouteRow, i) => ({
    id: i + 1,
    route: r.route,
    wma: r.wma ?? '',
    counties: r.counties.join(', '),
  }));
}

/**
 * What goes to the server: counties make a region route (no WMA), else it is a WMA route; names are
 * trimmed. The server refuses a route with neither, and a route twice.
 */
export function routesBody(drafts: readonly RouteDraft[]): MastRoutesTable {
  return {
    routes: drafts.map((d) => {
      const counties = d.counties
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c !== '');
      const wma = d.wma.trim();
      return counties.length > 0
        ? { route: d.route.trim(), wma: null, counties }
        : { route: d.route.trim(), wma: wma === '' ? null : wma, counties: [] };
    }),
  };
}

/** "+ Grassy Mountain · − Allatoona · 2 changed" against the table in use. */
export function routeChanges(from: readonly RouteDraft[], to: readonly RouteDraft[]): string {
  const key = (d: RouteDraft): string => d.route.trim().toLowerCase();
  const before = new Map(from.map((d) => [key(d), d]));
  const after = new Set(to.map(key));
  const added = to.filter((d) => !before.has(key(d)) && d.route.trim() !== '').map((d) => `+ ${d.route.trim()}`);
  const removed = from.filter((d) => !after.has(key(d))).map((d) => `− ${d.route}`);
  const changed = to.filter((d) => {
    const old = before.get(key(d));
    return old !== undefined && JSON.stringify(routesBody([old])) !== JSON.stringify(routesBody([d]));
  }).length;
  const parts = [...added, ...removed, ...(changed > 0 ? [`${String(changed)} changed`] : [])];
  return parts.length === 0 ? 'No routes changed' : parts.join(' · ');
}

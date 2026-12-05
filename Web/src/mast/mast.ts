import type { HuntAcornsDto, LandMastDto, MastColumn, MastRating, MastRelation } from '../api/client';

/** Rating colours, poor to good; always shown beside the word (DESIGN.md rule 7). */
export const MAST_RATING_COLORS: Readonly<Record<MastRating, string>> = {
  Poor: '#d95f0e',
  Fair: '#fec44f',
  Good: '#31a354',
};

/** DNR's columns with its names. */
export const MAST_COLUMN_LABELS: Readonly<Record<MastColumn, string>> = {
  white_oak: 'White oak',
  red_oak: 'Red oak',
  chestnut_oak: 'Chestnut oak',
  total_oak: 'Total oak',
  hickory: 'Hickory',
};
/** The table's order: total oak first (it leads on phones, where the rest scroll), then DNR's order. */
export const MAST_COLUMNS: readonly MastColumn[] = ['total_oak', 'white_oak', 'red_oak', 'chestnut_oak', 'hickory'];

/** Why a region route shows on a WMA. */
export const NEARBY_ROUTE_NOTE =
  'A survey route over the area around this WMA (it shares a county), not on the WMA itself.';

export const MAST_SOURCE_NOTE =
  'Georgia DNR rates acorns and hickory nuts Good, Fair or Poor along survey routes each September. Bears, deer ' +
  'and turkeys feed on acorns in the fall.';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-09-08" → "Sep 2026". */
export function surveyMonth(isoDay: string): string {
  const [year, month] = isoDay.split('-');
  return `${MONTHS[Number(month) - 1] ?? ''} ${year ?? ''}`.trim();
}

/** A route's name, with "(nearby route)" for a region route. */
export const routeName = (route: { readonly route: string; readonly relation: MastRelation }): string =>
  route.relation === 'nearby' ? `${route.route} (nearby route)` : route.route;

/**
 * The card's value: the land's own routes' total oak ratings, each once, in route order ("Poor · Good");
 * a land with only region routes uses theirs (`nearby`). Null when no route has a total.
 */
export function acornsValue(acorns: HuntAcornsDto): { ratings: MastRating[]; nearby: boolean } | null {
  const own = acorns.routes.filter((r) => r.relation === 'own');
  const routes = own.length > 0 ? own : acorns.routes;
  const ratings = [...new Set(routes.flatMap((r) => (r.total_oak ? [r.total_oak] : [])))];
  return ratings.length === 0 ? null : { ratings, nearby: own.length === 0 };
}

/** The area page shows the survey only in the hunt year it belongs to. */
export const showsMast = (mast: LandMastDto | null, season: number): mast is LandMastDto =>
  mast !== null && mast.season === season;

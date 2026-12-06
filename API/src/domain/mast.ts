/**
 * Georgia DNR's North Georgia Oak Acorn and Hickory Nut Survey: each September, DNR rates acorns
 * (white, red and chestnut oak, and all oaks together) and hickory nuts Good, Fair or Poor along
 * survey routes, most of them on a WMA, plus three ecoregions and a north Georgia total. Bears feed on
 * acorns in the fall; the app shows the ratings as DNR words them and claims no rule.
 *
 * Committed as `seed/mast-ga.json`, transcribed by hand from DNR's yearly PDF (one survey added each
 * year; DNR's page keeps only the latest). A route either lies on a WMA (`wma`, matched to a public
 * land like the bear table) or covers a region that holds WMAs without being one (`counties`: it is
 * linked, as a nearby route, to every land in those counties).
 */
import { z } from 'zod';

export const MAST_FORMAT = 'ga-hunts/mast/v1';
/** The source's key in `harvest_sources` (it keeps the stored copy of the seed). */
export const MAST_SOURCE_KEY = 'ga-dnr-mast';

/** DNR's ratings, worst first (DNR's PDF uses only these). */
export const MAST_RATINGS = ['Poor', 'Fair', 'Good'] as const;
export type MastRating = (typeof MAST_RATINGS)[number];

/** DNR's columns, in its order. */
export const MAST_COLUMNS = ['white_oak', 'red_oak', 'chestnut_oak', 'total_oak', 'hickory'] as const;
export type MastColumn = (typeof MAST_COLUMNS)[number];

/** DNR's ecoregions (EPA level III), keyed, with DNR's names. */
export const MAST_ECOREGIONS = {
  blue_ridge: 'Blue Ridge ("Mountain Region")',
  ridge_valley: 'Ridge and Valley',
  upper_piedmont: 'Upper Piedmont',
} as const;
export type MastEcoregion = keyof typeof MAST_ECOREGIONS;

/** A land's EPA ecoregions at its map point (Level III "66", Level IV "66d"; `seed/ga-ecoregions.geojson`). */
export interface LandEcoregion {
  readonly l3: string;
  readonly l4: string;
}

/**
 * The DNR survey row standing for a land's EPA ecoregion, or null outside the surveyed part of north
 * Georgia (owner's choices, Dec 5, 2026): Blue Ridge (66) and Ridge and Valley (67) as DNR names them;
 * the Southwestern Appalachians (68, Lookout and Pigeon Mountain), which DNR doesn't list, take Ridge
 * and Valley; the Piedmont (45) counts as DNR's "Upper Piedmont" only in the Southern Inner Piedmont (45a).
 */
export function surveyEcoregionOf(eco: LandEcoregion): MastEcoregion | null {
  if (eco.l3 === '66') return 'blue_ridge';
  if (eco.l3 === '67' || eco.l3 === '68') return 'ridge_valley';
  if (eco.l4 === '45a') return 'upper_piedmont';
  return null;
}

/** One row's ratings; null where DNR left the cell blank (the species wasn't counted there). */
export type MastRatings = Readonly<Record<MastColumn, MastRating | null>>;

const rating = z.enum(MAST_RATINGS).nullable();
const ratings = {
  white_oak: rating,
  red_oak: rating,
  chestnut_oak: rating,
  total_oak: rating,
  hickory: rating,
};
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');

export const MastRouteSchema = z
  .object({
    /** DNR's route name as printed ("Chestatee, Neels Gap"). */
    route: z.string().trim().min(1),
    /** The WMA the route lies on (booklet spelling), or null for a region route. */
    wma: z.string().trim().min(1).nullable(),
    /** A region route's counties: it is linked, as a nearby route, to every land in them. */
    counties: z.array(z.string().trim().min(1)),
  })
  .refine((r) => (r.wma === null) !== (r.counties.length === 0), {
    error: 'a route has either a WMA or counties, not both',
  });
export type MastRoute = z.infer<typeof MastRouteSchema>;

export const MastSurveySchema = z.object({
  /** The hunt year the survey belongs to (September 2026 → 2026). */
  season: z.number().int().min(2000),
  /** The date printed on DNR's PDF. */
  surveyed_on: isoDay,
  /** DNR's PDF. */
  pdf: z.url(),
  routes: z.array(z.object({ route: z.string().trim().min(1), ...ratings })).min(1),
  ecoregions: z.array(z.object({ ecoregion: z.enum(Object.keys(MAST_ECOREGIONS) as [MastEcoregion]), ...ratings })),
  north_georgia: z.object(ratings),
});
export type MastSurvey = z.infer<typeof MastSurveySchema>;

/** The source named in the committed file (and in `harvest_sources`, which keeps the stored copy). */
export const MAST_SOURCE = {
  key: MAST_SOURCE_KEY,
  name: 'Georgia DNR North Georgia Oak Acorn and Hickory Nut Survey',
  url: 'https://georgiawildlife.com/bear-info',
} as const;

/** The route table as one load of the `mast-routes` data source (ours: which land each route describes). */
export const MastRoutesInputSchema = z
  .object({ routes: z.array(MastRouteSchema).min(1) })
  .refine((t) => new Set(t.routes.map((r) => r.route.toLowerCase())).size === t.routes.length, {
    error: 'a route is listed twice',
  });
export type MastRoutesInput = z.infer<typeof MastRoutesInputSchema>;

export const MastSeedSchema = z
  .object({
    format: z.literal(MAST_FORMAT),
    source: z.object({ key: z.literal(MAST_SOURCE_KEY), name: z.string().min(1), url: z.url() }),
    routes: z.array(MastRouteSchema),
    surveys: z.array(MastSurveySchema),
  })
  .superRefine((seed, ctx) => {
    const known = new Set(seed.routes.map((r) => r.route));
    if (known.size !== seed.routes.length) ctx.addIssue({ code: 'custom', message: 'a route is listed twice' });
    const seasons = new Set<number>();
    for (const survey of seed.surveys) {
      if (seasons.has(survey.season)) {
        ctx.addIssue({ code: 'custom', message: `survey ${String(survey.season)} is listed twice` });
      }
      seasons.add(survey.season);
      const names = survey.routes.map((r) => r.route);
      if (new Set(names).size !== names.length) {
        ctx.addIssue({ code: 'custom', message: `survey ${String(survey.season)} lists a route twice` });
      }
      for (const name of names.filter((n) => !known.has(n))) {
        ctx.addIssue({ code: 'custom', message: `survey ${String(survey.season)}: route "${name}" is not in routes` });
      }
    }
  });
export type MastSeed = z.infer<typeof MastSeedSchema>;

export const ratingsOf = (row: MastRatings): MastRatings => ({
  white_oak: row.white_oak,
  red_oak: row.red_oak,
  chestnut_oak: row.chestnut_oak,
  total_oak: row.total_oak,
  hickory: row.hickory,
});

/** How a route relates to a land: on it, or a region route over its counties. */
export type MastRelation = 'own' | 'nearby';

/** One survey as stored: its routes, ecoregions and total. */
export interface StoredMastSurvey {
  readonly season: number;
  readonly surveyedOn: string;
  readonly pdf: string;
  readonly routes: ReadonlyMap<string, MastRatings>;
  readonly ecoregions: ReadonlyMap<MastEcoregion, MastRatings>;
  readonly northGeorgia: MastRatings;
}

/** A land's routes (`own` first, then by name). */
export interface MastRouteLink {
  readonly route: string;
  readonly relation: MastRelation;
}

/** One route's ratings on a land. */
export interface MastRouteDto {
  readonly route: string;
  readonly relation: MastRelation;
  readonly ratings: MastRatings;
}

/** A survey ecoregion row and its DNR name. */
export interface MastRegionDto {
  readonly ecoregion: MastEcoregion;
  readonly name: string;
  readonly ratings: MastRatings;
}

/**
 * The acorn survey around a land (`PublicLandDto.mast`): its routes in the latest survey (none when only
 * its ecoregion is rated), its own ecoregion's row (`region`), every ecoregion and the north Georgia
 * total for context, and the same routes' previous survey when there is one.
 */
export interface LandMastDto {
  readonly season: number;
  readonly surveyed_on: string;
  readonly pdf: string;
  readonly routes: readonly MastRouteDto[];
  /** The land's own survey ecoregion (`surveyEcoregionOf`), or null outside the surveyed region. */
  readonly region: MastRegionDto | null;
  readonly previous: { readonly season: number; readonly routes: readonly MastRouteDto[] } | null;
  readonly ecoregions: readonly MastRegionDto[];
  readonly north_georgia: MastRatings;
  readonly source: { readonly name: string; readonly url: string };
}

/**
 * The survey on a Bear hunt's land in the hunt's own year (`HuntDto.acorns`): total oak per route,
 * and the land's ecoregion's (the only figure when no route covers the land).
 */
export interface HuntAcornsDto {
  readonly season: number;
  readonly surveyed_on: string;
  readonly pdf: string;
  readonly routes: readonly {
    readonly route: string;
    readonly relation: MastRelation;
    readonly total_oak: MastRating | null;
  }[];
  readonly region: {
    readonly ecoregion: MastEcoregion;
    readonly name: string;
    readonly total_oak: MastRating | null;
  } | null;
  readonly north_georgia: MastRating | null;
}

/** A survey's row for an ecoregion, or null (no ecoregion, or the survey didn't rate it). */
function regionRow(ecoregion: MastEcoregion | null, survey: StoredMastSurvey): MastRegionDto | null {
  if (ecoregion === null) return null;
  const ratings = survey.ecoregions.get(ecoregion);
  return ratings ? { ecoregion, name: MAST_ECOREGIONS[ecoregion], ratings } : null;
}

/** The routes' rows of one survey (routes the survey lacks are left out). */
export function routeRows(links: readonly MastRouteLink[], survey: StoredMastSurvey): MastRouteDto[] {
  return links.flatMap((l) => {
    const ratings = survey.routes.get(l.route);
    return ratings ? [{ route: l.route, relation: l.relation, ratings }] : [];
  });
}

/**
 * A land's acorn survey, or null when the latest survey has none of its routes and doesn't rate its
 * ecoregion (south Georgia, the Outer Piedmont).
 */
export function toLandMast(
  links: readonly MastRouteLink[],
  ecoregion: MastEcoregion | null,
  latest: StoredMastSurvey,
  previous: StoredMastSurvey | null,
  source: { readonly name: string; readonly url: string },
): LandMastDto | null {
  const routes = routeRows(links, latest);
  const region = regionRow(ecoregion, latest);
  if (routes.length === 0 && !region) return null;
  const before = previous ? routeRows(links, previous) : [];
  return {
    season: latest.season,
    surveyed_on: latest.surveyedOn,
    pdf: latest.pdf,
    routes,
    region,
    previous: previous && before.length > 0 ? { season: previous.season, routes: before } : null,
    ecoregions: [...latest.ecoregions].map(([key, r]) => ({ ecoregion: key, name: MAST_ECOREGIONS[key], ratings: r })),
    north_georgia: latest.northGeorgia,
    source,
  };
}

/** A Bear hunt's acorn line, or null when its year's survey has none of its land's routes nor its ecoregion. */
export function toHuntAcorns(
  links: readonly MastRouteLink[],
  ecoregion: MastEcoregion | null,
  survey: StoredMastSurvey,
): HuntAcornsDto | null {
  const routes = routeRows(links, survey);
  const region = regionRow(ecoregion, survey);
  if (routes.length === 0 && !region) return null;
  return {
    season: survey.season,
    surveyed_on: survey.surveyedOn,
    pdf: survey.pdf,
    routes: routes.map((r) => ({ route: r.route, relation: r.relation, total_oak: r.ratings.total_oak })),
    region: region && { ecoregion: region.ecoregion, name: region.name, total_oak: region.ratings.total_oak },
    north_georgia: survey.northGeorgia.total_oak,
  };
}

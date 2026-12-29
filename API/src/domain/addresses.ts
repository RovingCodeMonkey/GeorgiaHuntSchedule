/**
 * The public pages' addresses: `/hunt/<state>`, and under it `/harvest`, `/seasons`, `/seasons/<animal>` and
 * `/area/<id>-<name>`.
 * Their titles, and the list of every page the app has. Pure and dependency-free: the server's redirects and pages and
 * the Web's links and router (`@ga-hunts/api/addresses`) share it, so both always agree. `state` is the profile's
 * `webName`.
 */

/** Text as an address part: "Allatoona WMA (Ga. Power)" → "allatoona-wma-ga-power"; may be empty. */
export function webNameOf(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A public land's part of its address, "8-allatoona-wma". Only the number finds the land. */
export function areaParam(id: number, name: string): string {
  const webName = webNameOf(name);
  return webName === '' ? String(id) : `${String(id)}-${webName}`;
}

/** The land id in an address part, with a name or without ("8-allatoona-wma", "8"); null when it is neither. */
export function parseLandId(param: string): number | null {
  const digits = /^(\d+)(?:-|$)/.exec(param)?.[1];
  const id = Number(digits);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export const searchPath = (state: string): string => `/hunt/${state}`;
export const harvestPath = (state: string): string => `/hunt/${state}/harvest`;
export const seasonsPath = (state: string): string => `/hunt/${state}/seasons`;
export const seasonPath = (state: string, animal: string): string => `/hunt/${state}/seasons/${animal}`;
export const areaPath = (state: string, area: string): string => `/hunt/${state}/area/${area}`;
export const ASSISTANT_GUIDE_PATH = '/ai-assistant';
/** What the site is, what it keeps about people, and its rules: their words are `site-pages.ts`. */
export const ABOUT_PATH = '/about';
export const PRIVACY_PATH = '/privacy';
export const TERMS_PATH = '/terms';
/** What each part of the site does, and common questions: its words are `help-page.ts`. */
export const HELP_PATH = '/help';

// ----- Titles -----------------------------------------------------------------------------------

/** 2026 → "2026–27". */
export const huntYearLabel = (seasonStartYear: number): string =>
  `${String(seasonStartYear)}–${String((seasonStartYear + 1) % 100).padStart(2, '0')}`;

/**
 * The public pages' titles, as search results and shared links show them. The server writes them into the page and the
 * Web sets the same ones: Google reads the title after the app has run. `stateName` is the profile's ("Georgia").
 */
export const searchTitle = (stateName: string, season: number | null): string =>
  season === null
    ? `${stateName} Hunting Seasons: Map and Dates`
    : `${stateName} Hunting Seasons ${huntYearLabel(season)}: Map and Dates`;
export const harvestTitle = (stateName: string): string => `${stateName} WMA Harvest Results`;
export const areaTitle = (name: string, season: number | null): string =>
  season === null ? `${name} Hunting Seasons` : `${name} Hunting Seasons ${huntYearLabel(season)}`;
export const assistantGuideTitle = (stateName: string): string => `Plan ${stateName} Hunts with an AI Assistant`;

// ----- Every page -------------------------------------------------------------------------------

/**
 * Every address the app has a page for, as its router writes them (`Web/test/app/page-routes.test.ts` holds the two
 * equal): the server answers 404 for any other.
 *
 * - `public`: search engines may list it; the server fills in its head and text (`http/pages/`).
 * - `old`: from before `/hunt/<state>`, redirected.
 * - `private`: about signing in or an account; never listed.
 */
export const PAGE_ROUTES = {
  '/hunt/$state': 'public',
  '/hunt/$state/harvest': 'public',
  '/hunt/$state/area/$area': 'public',
  '/hunt/$state/seasons': 'public',
  '/hunt/$state/seasons/$animal': 'public',
  '/ai-assistant': 'public',
  '/about': 'public',
  '/privacy': 'public',
  '/terms': 'public',
  '/help': 'public',
  '/': 'old',
  '/harvest': 'old',
  '/area/$area': 'old',
  '/login': 'private',
  '/forgot-password': 'private',
  '/reset-password': 'private',
  '/accept-invite': 'private',
  '/register': 'private',
  '/account': 'private',
  '/link-assistant': 'private',
  '/plan': 'private',
  '/friends': 'private',
  '/trips': 'private',
  '/trips/new': 'private',
  '/trips/seen/$askId': 'private',
  '/trips/$tripId': 'private',
  '/t': 'private',
  '/t/answer': 'private',
  '/t/stop': 'private',
  '/t/stop-ask': 'private',
  '/admin': 'private',
  '/admin/hunts': 'private',
  '/admin/hunts/new': 'private',
  '/admin/hunts/$huntId': 'private',
  '/admin/lookups': 'private',
  '/admin/public-lands': 'private',
  '/admin/public-lands/new': 'private',
  '/admin/public-lands/changes': 'private',
  '/admin/public-lands/$landId': 'private',
  '/admin/imports': 'private',
  '/admin/data': 'private',
  '/admin/data/$key': 'private',
  '/admin/data/$key/edit': 'private',
  '/admin/data/loads/$loadId': 'private',
  '/admin/users': 'private',
  '/admin/reports': 'private',
  '/admin/audit': 'private',
} as const satisfies Record<string, 'public' | 'old' | 'private'>;

export type PageRoute = keyof typeof PAGE_ROUTES;

/** A page's address taken apart: its route and the parts named with `$` in it. */
export interface PageMatch {
  readonly route: PageRoute;
  readonly kind: (typeof PAGE_ROUTES)[PageRoute];
  readonly params: Readonly<Record<string, string>>;
}

const ROUTE_PARTS = (Object.keys(PAGE_ROUTES) as PageRoute[]).map((route) => ({ route, parts: route.split('/') }));

/** The page at a path, matched as the Web's router does (any case, one slash at the end allowed); null for none. */
export function matchPage(path: string): PageMatch | null {
  const given = (path.length > 1 ? path.replace(/\/$/, '') : path).split('/');
  for (const { route, parts } of ROUTE_PARTS) {
    if (parts.length !== given.length) continue;
    const params: Record<string, string> = {};
    const fits = parts.every((part, i) => {
      const value = given[i] ?? '';
      if (!part.startsWith('$')) return part === value.toLowerCase();
      params[part.slice(1)] = value;
      return value !== '';
    });
    if (fits) return { route, kind: PAGE_ROUTES[route], params };
  }
  return null;
}

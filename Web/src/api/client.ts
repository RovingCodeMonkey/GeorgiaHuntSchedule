import type { ApiRoutes, ErrorBody } from '@ga-hunts/api/rpc';
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { hc, type InferRequestType } from 'hono/client';
import { heardVersion, nextRequest } from './dataVersion';
import { askWhoIsIn, pageUserId } from './pageUser';

export type {
  AnimalIconKey,
  BearRegion,
  BookletExcerpt,
  BookletExcerptDto,
  CalendarDayDto,
  CalendarMonthDto,
  CalendarMonthResponse,
  CalendarMonthsResponse,
  CalendarRangeDto,
  CalendarRangesResponse,
  CalendarResponse,
  ExcerptIcon,
  ExcerptLine,
  ExcerptLineKind,
  HuntBookletDto,
  LandBookletDto,
  ListingExcerpt,
  TableExcerpt,
  TableExcerptRow,
  CalendarSpanDto,
  CountyHarvestAnimal,
  CountyHarvestResponse,
  CountyNoticesResponse,
  DnrInfo,
  HuntAcornsDto,
  LandAreaDto,
  LandChangeDto,
  LandChangeRowDto,
  LandMapFeature,
  LandMastDto,
  LandOutlineDto,
  LandOutlinesResponse,
  OutlineBasis,
  OutlineSource,
  StoredLandOutline,
  MastColumn,
  MastRating,
  MastRatings,
  MastRegionDto,
  MastRelation,
  MastRouteDto,
  AnimalGroup,
  AreaCardDto,
  AreaKind,
  AreaLineDto,
  AreaSearchResponse,
  FilterOptionsResponse as FilterOptions,
  HarvestLevel,
  HarvestStatDto,
  HarvestStatsResponse,
  HuntClusterDto,
  HuntDto,
  HuntLocationFeature,
  HuntLocationProperties,
  HuntLocations,
  HuntSearchResponse,
  HuntSortKey,
  LandRut,
  LocationType,
  NearbyBearHarvest,
  NearbyHarvest,
  NearbyTurkeyHarvest,
  NoticeKind,
  PlaceNotice,
  PublicLandDto,
  QuickFilterDto,
  QuickFilterEntryDto,
  QuickFiltersResponse,
  RutPart,
  RutResponse,
  SearchScope,
  SeasonArea,
  SeasonAreasResponse,
  SeasonDays,
  SeasonHarvestDto,
  SeasonLine,
  SeasonOverviewDto,
  SeasonOverviewResponse,
  SeasonOverviewRowDto,
  SeasonPage as SeasonPageDto,
  SeasonPageResponse,
  SpringHarvestDto,
  ZoneMapResponse,
  ZoneTable,
} from '@ga-hunts/api/rpc';

/**
 * `fetch` for anything the page asks the site: names the user the page shows, unless the request names one itself (what was
 * kept for a user names that one). The site refuses it with 401 when someone else is signed in here by now, or nobody is:
 * the page then asks who. Signed out it names nobody, and a 401 (a wrong password) says nothing about who is in.
 */
export const pageFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const user = pageUserId();
  if (user !== null && !headers.has(PAGE_USER_HEADER)) headers.set(PAGE_USER_HEADER, user);
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && headers.has(PAGE_USER_HEADER)) askWhoIsIn();
  return response;
};

/**
 * Every request goes out by `pageFetch`, whatever it is: a list of those that need it would miss the next one. All but the
 * question who is signed in, which is anyone's to ask.
 */
const apiFetch: typeof fetch = (input, init) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input, window.location.origin);
  return pathname === '/api/me' ? fetch(input, init) : pageFetch(input, init);
};

/**
 * Typed client for the API (Hono RPC): request and response types come straight from
 * the API's route definitions, so the two can't drift apart. Same origin: Vite proxies
 * /api in development and the API serves this app in production.
 */
export function createApiClient(origin: string = window.location.origin): ReturnType<typeof hc<ApiRoutes>> {
  return hc<ApiRoutes>(`${origin}/api`, { fetch: apiFetch });
}

export const api = createApiClient();

/** JSON body of POST /api/hunts/search and /api/hunts/locations/search, from the API's own schema. */
export type HuntSearchBody = InferRequestType<typeof api.hunts.search.$post>['json'];

/** JSON body of POST /api/hunts/calendar/search: the search's filters plus the days shown. */
export type CalendarSearchBody = InferRequestType<typeof api.hunts.calendar.search.$post>['json'];

/** JSON body of POST /api/hunts/calendar/month/search: the calendar's filters plus up to six weeks of days. */
export type CalendarMonthSearchBody = InferRequestType<(typeof api.hunts.calendar.month.search)['$post']>['json'];

/** JSON body of POST /api/hunts/calendar/months/search: the calendar's filters for one hunt year. */
export type CalendarMonthsSearchBody = InferRequestType<(typeof api.hunts.calendar.months.search)['$post']>['json'];

/** JSON body of POST /api/hunts/calendar/ranges/search: the calendar's filters plus runs of days to count. */
export type CalendarRangesSearchBody = InferRequestType<(typeof api.hunts.calendar.ranges.search)['$post']>['json'];

/** A failed API call, carrying the server's error code and request id for support. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
    /** The whole JSON error body (a 409 `STALE` carries the current trip), or null. */
    readonly body: unknown = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * What to say about a failed write: the site's own words for a lost connection, a page that is no longer this user's, or
 * whatever else is in `own`; the plain sentence for the rest.
 */
export function errorText(err: unknown, fallback: string, ...own: readonly string[]): string {
  return err instanceof ApiError && ['NETWORK', 'UNAUTHORIZED', ...own].includes(err.code) ? err.message : fallback;
}

/**
 * Returns the parsed JSON of a successful response, or throws an ApiError with the server's message. Every query goes
 * through here, so this is also where the page hears that the public data changed (`dataVersion.ts`).
 */
export async function unwrap<T>(
  responsePromise: Promise<{ ok: boolean; status: number; headers: Headers; json(): Promise<T> }>,
): Promise<T> {
  const request = nextRequest();
  const response = await reached(responsePromise);
  if (!response.ok) throw await failure(response as unknown as Response);
  // The connection can also be lost halfway through an answer.
  const body = await reached(response.json());
  heardVersion(response.headers.get('X-Data-Version'), request);
  return body;
}

/** Returns the body of a successful file response, or throws an ApiError with the server's message. */
export async function unwrapBlob(responsePromise: Promise<Response>): Promise<Blob> {
  const response = await reached(responsePromise);
  if (response.ok) return response.blob();
  throw await failure(response);
}

async function reached<R>(responsePromise: Promise<R>): Promise<R> {
  try {
    return await responsePromise;
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'NETWORK', null);
  }
}

async function failure(response: Response): Promise<ApiError> {
  let body: Partial<ErrorBody> | null = null;
  try {
    body = (await response.json()) as Partial<ErrorBody>;
  } catch {
    // Non-JSON error (e.g. a proxy page): fall back to the status.
  }
  return new ApiError(
    body?.error?.message ?? `Request failed (${String(response.status)})`,
    response.status,
    body?.error?.code ?? 'HTTP_ERROR',
    body?.error?.requestId ?? null,
    body,
  );
}

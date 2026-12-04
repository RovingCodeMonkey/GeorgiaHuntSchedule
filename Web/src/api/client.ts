import type { ApiRoutes, CalendarEventDto, ErrorBody } from '@ga-hunts/api/rpc';
import { hc, type InferRequestType } from 'hono/client';

export type {
  CalendarEventDto,
  CalendarResponse,
  FilterOptions,
  HarvestStatDto,
  HarvestStatsResponse,
  HuntDto,
  HuntLocationFeature,
  HuntLocationProperties,
  HuntLocations,
  HuntSearchResponse,
  HuntSortKey,
  LocationType,
  PublicLandDto,
  SearchScope,
  ZoneMapResponse,
} from '@ga-hunts/api/rpc';

/**
 * Typed client for the API (Hono RPC): request and response types come straight from
 * the API's route definitions, so the two can't drift apart. Same origin: Vite proxies
 * /api in development and the API serves this app in production.
 */
export function createApiClient(origin: string = window.location.origin): ReturnType<typeof hc<ApiRoutes>> {
  return hc<ApiRoutes>(`${origin}/api`);
}

export const api = createApiClient();

/** JSON body of POST /api/hunts/search and /api/hunts/locations/search, from the API's own schema. */
export type HuntSearchBody = InferRequestType<typeof api.hunts.search.$post>['json'];

/** JSON body of POST /api/hunts/calendar/search: the search's filters plus the days shown. */
export type CalendarSearchBody = InferRequestType<typeof api.hunts.calendar.search.$post>['json'];

/** Opens or closes. */
export type CalendarEventKind = CalendarEventDto['kind'];

/** A failed API call, carrying the server's error code and request id for support. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Returns the parsed JSON of a successful response, or throws an ApiError with the server's message. */
export async function unwrap<T>(
  responsePromise: Promise<{ ok: boolean; status: number; json(): Promise<T> }>,
): Promise<T> {
  let response: Awaited<typeof responsePromise>;
  try {
    response = await responsePromise;
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'NETWORK', null);
  }
  if (response.ok) return response.json();

  let body: Partial<ErrorBody> | null = null;
  try {
    body = (await (response as unknown as Response).json()) as Partial<ErrorBody>;
  } catch {
    // Non-JSON error (e.g. a proxy page): fall back to the status.
  }
  throw new ApiError(
    body?.error?.message ?? `Request failed (${response.status})`,
    response.status,
    body?.error?.code ?? 'HTTP_ERROR',
    body?.error?.requestId ?? null,
  );
}

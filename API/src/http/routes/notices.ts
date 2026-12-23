import { Hono } from 'hono';
import { noticesByKind, type NoticeKind } from '../../domain/notices.js';
import { cachedJson } from '../response-cache.js';
import type { AppEnv } from '../types.js';

/** One kind of county-wide rule and its counties. */
export interface CountyNoticeDto {
  readonly kind: NoticeKind;
  /** DNR's page for the rule. */
  readonly source_url: string;
  /** Sorted by name; `since` is the day DNR announced the county's inclusion, when known. */
  readonly counties: readonly { county: string; since: string | null }[];
}

export interface CountyNoticesResponse {
  /** Kinds with at least one county, in a fixed order. */
  readonly notices: readonly CountyNoticeDto[];
}

/**
 * GET /api/county-notices — county-wide rules (today Georgia DNR's CWD Management Area) for the
 * Statewide county map. A few hundred bytes; ETag-revalidated, since the list can change mid-season.
 */
export const noticeRoutes = new Hono<AppEnv>().get('/', (c) => {
  const build = async (): Promise<CountyNoticesResponse> => {
    const stored = await c.var.deps.stores.notices.list();
    return {
      notices: [...noticesByKind(stored)].map(([kind, rows]) => ({
        kind,
        source_url: rows[0]?.sourceUrl ?? '',
        counties: rows.map((r) => ({ county: r.county, since: r.since })),
      })),
    };
  };
  return cachedJson(c, { part: 'long', key: 'county-notices' }, build, { revalidate: true });
});

/**
 * Single link builder for `/mcp` tool responses (`docs/plans/2026-12-ai-hunt-planning/README.md`).
 * Uses `siteUrl` (https `APP_URL`) or `auth.appUrl`; falls back to relative paths when unset so a
 * domain change is one setting, never a code edit.
 */
import { areaParam, areaPath, searchPath } from '../../domain/addresses.js';
import type { AppConfig } from '../../config/env.js';

export function siteOriginOf(config: Pick<AppConfig, 'siteUrl' | 'auth'>): string | null {
  return config.siteUrl ?? config.auth?.appUrl ?? null;
}

function absolute(origin: string | null, pathWithQuery: string): string {
  return origin ? `${origin}${pathWithQuery}` : pathWithQuery;
}

export function buildAreaLink(origin: string | null, stateWebName: string, landId: number, landName: string): string {
  return absolute(origin, areaPath(stateWebName, areaParam(landId, landName)));
}

export function buildPlanReviewLink(origin: string | null, code: string): string {
  return absolute(origin, `/plan?p=${encodeURIComponent(code)}`);
}

export interface SearchLinkParams {
  readonly season?: number | undefined;
  readonly animals?: readonly string[] | undefined;
  readonly weapons?: readonly string[] | undefined;
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
}

/** Never puts coordinates or location in a search link (design rule 1). */
export function buildSearchLink(origin: string | null, stateWebName: string, params: SearchLinkParams): string {
  const query = new URLSearchParams();
  if (params.season !== undefined) query.set('season', JSON.stringify([String(params.season)]));
  if (params.animals && params.animals.length > 0) query.set('animal', JSON.stringify([...params.animals]));
  if (params.weapons && params.weapons.length > 0) query.set('weapon', JSON.stringify([...params.weapons]));
  if (params.dateFrom !== undefined) query.set('from', JSON.stringify(params.dateFrom));
  if (params.dateTo !== undefined) query.set('to', JSON.stringify(params.dateTo));
  const qs = query.toString();
  return absolute(origin, `${searchPath(stateWebName)}${qs ? `?${qs}` : ''}`);
}

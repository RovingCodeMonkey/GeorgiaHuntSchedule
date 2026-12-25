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
  readonly animalGroups?: readonly string[] | undefined;
  readonly weapons?: readonly string[] | undefined;
  readonly counties?: readonly string[] | undefined;
  readonly specifications?: readonly string[] | undefined;
  readonly rutStages?: readonly string[] | undefined;
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
}

/**
 * Builds a search page link matching `Web/src/search/schema.ts`.
 * Never puts coordinates or location in a search link (design rule 1).
 */
export function buildSearchLink(origin: string | null, stateWebName: string, params: SearchLinkParams): string {
  const query = new URLSearchParams();
  if (params.season !== undefined) query.set('season', String(params.season));
  if (params.animals && params.animals.length > 0) query.set('animal', JSON.stringify([...params.animals]));
  if (params.animalGroups && params.animalGroups.length > 0) {
    query.set('animal_group', JSON.stringify([...params.animalGroups]));
  }
  if (params.weapons && params.weapons.length > 0) query.set('weapon', JSON.stringify([...params.weapons]));
  if (params.counties && params.counties.length > 0) query.set('county', JSON.stringify([...params.counties]));
  if (params.specifications && params.specifications.length > 0) {
    query.set('specification', JSON.stringify([...params.specifications]));
  }
  if (params.rutStages && params.rutStages.length > 0) query.set('rut', JSON.stringify([...params.rutStages]));
  if (params.dateFrom !== undefined || params.dateTo !== undefined) {
    query.set('when', 'dates');
    if (params.dateFrom !== undefined) query.set('start_date', params.dateFrom);
    if (params.dateTo !== undefined) query.set('end_date', params.dateTo);
  }
  const qs = query.toString();
  return absolute(origin, `${searchPath(stateWebName)}${qs ? `?${qs}` : ''}`);
}

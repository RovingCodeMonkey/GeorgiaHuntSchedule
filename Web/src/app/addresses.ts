/**
 * Links to the public pages, for `AnchorLink`, `ButtonLink` and `navigate`: spread one, then add `search`.
 * The addresses themselves are shared with the server (`@ga-hunts/api/addresses`).
 */
import { areaParam, searchPath } from '@ga-hunts/api/addresses';
import { GEORGIA_STATE_NAME, GEORGIA_WEB_NAME } from '@ga-hunts/api/state';

/** The state this site covers, as it is named in addresses. Any other is "not found". */
export const STATE = GEORGIA_WEB_NAME;
/** The same state in titles. */
export const STATE_NAME = GEORGIA_STATE_NAME;

/** The hunt search's address without a query: where "home" is. */
export const SEARCH_PATH = searchPath(STATE);

export const SEARCH_LINK = { to: '/hunt/$state', params: { state: STATE } } as const;
export const HARVEST_LINK = { to: '/hunt/$state/harvest', params: { state: STATE } } as const;

export const SEASONS_LINK = { to: '/hunt/$state/seasons', params: { state: STATE } } as const;

/** An animal's season page, by its key (`@ga-hunts/api/season-animals`). */
export function seasonPageLink(animal: string): {
  readonly to: '/hunt/$state/seasons/$animal';
  readonly params: { readonly state: string; readonly animal: string };
} {
  return { to: '/hunt/$state/seasons/$animal', params: { state: STATE, animal } };
}

/**
 * A public land's page. Every link to one comes from here, so its address carries the name. A hunt's own
 * `location_name` will do: the page corrects a name that isn't the land's current one.
 */
export function areaPageLink(
  id: number,
  name: string,
): { readonly to: '/hunt/$state/area/$area'; readonly params: { readonly state: string; readonly area: string } } {
  return { to: '/hunt/$state/area/$area', params: { state: STATE, area: areaParam(id, name) } };
}

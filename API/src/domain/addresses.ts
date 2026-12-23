/**
 * The public pages' addresses: `/hunt/<state>`, `/hunt/<state>/harvest` and `/hunt/<state>/area/<id>-<name>`.
 * Pure and dependency-free: the server's redirects and the Web's links and router (`@ga-hunts/api/addresses`)
 * share it, so both always agree. `state` is the profile's `webName`.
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
export const areaPath = (state: string, area: string): string => `/hunt/${state}/area/${area}`;

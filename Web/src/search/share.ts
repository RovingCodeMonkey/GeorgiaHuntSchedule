import { formatNear, type LatLon } from './schema';

export interface ShareOptions {
  /** The user's own location, if any. */
  readonly location: LatLon | null;
  /** The user chose to include it (rounded) in shared links. */
  readonly includeLocation: boolean;
}

/**
 * The link to share for the current page. With the user's consent the location is added as
 * `near`, rounded to about 1 km (never exact). Without a search point in the link, its radius
 * and distance sorts would mean nothing to the recipient, so they are removed.
 */
export function shareableUrl(href: string, { location, includeLocation }: ShareOptions): string {
  const url = new URL(href);
  const params = url.searchParams;
  if (!params.has('near') && includeLocation && location) params.set('near', formatNear(location));
  if (!params.has('near')) {
    params.delete('radius_miles');
    const sort = withoutDistance(params.get('sort'));
    if (sort === null) params.delete('sort');
    else params.set('sort', sort);
  }
  return url.toString();
}

/** The router stores the sort as a JSON array, e.g. ["distance","start_date"]; drop the distance keys. */
function withoutDistance(sort: string | null): string | null {
  if (sort === null) return null;
  let tokens: unknown;
  try {
    tokens = JSON.parse(sort);
  } catch {
    return sort;
  }
  if (!Array.isArray(tokens)) return sort;
  const kept = tokens.filter((t) => t !== 'distance' && t !== '-distance');
  return kept.length > 0 ? JSON.stringify(kept) : null;
}

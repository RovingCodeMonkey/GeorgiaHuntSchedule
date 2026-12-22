/**
 * Links from a hunt card to outside map apps: Google Maps driving directions and the onX Hunt web map.
 * Both point at the land's `land_map` target (its access point where trusted, else its map pin); the
 * user's own location never goes into either.
 */
import type { HuntDto } from '../api/client';
import { directionsUrl } from '../area/seasons';

export type LandMapTarget = NonNullable<HuntDto['land_map']>;
type Bounds = NonNullable<LandMapTarget['bounds']>;

/** The phone view onX should fit the land into, in CSS pixels, and the margin left around it. */
const VIEW_WIDTH = 360;
const VIEW_HEIGHT = 560;
const VIEW_MARGIN = 0.1;
/** Web Mercator world width at zoom 0 in the 512 px tiles web map libraries use. */
const WORLD_PX = 512;
/** onX opens no wider than this (a whole forest still shows its roads) and no closer than `MAX_ZOOM`. */
const MIN_ZOOM = 10;
const MAX_ZOOM = 16;
/** Where onX opens for a land with only a point (no outline to fit). */
export const POINT_ZOOM = 15;

/** Google Maps driving directions to the land (the area page's Directions, `directionsUrl`). */
export function googleMapsUrl(target: LandMapTarget): string {
  return directionsUrl(target);
}

const mercatorY = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * The Web Mercator zoom that fits the bounds in a phone view (360 × 560 px with a 10% margin): the
 * lower of the zooms that fit the longitude span and the projected latitude span, kept to 10–16.
 * `POINT_ZOOM` without bounds.
 */
export function fitZoom(bounds: Bounds | null): number {
  if (!bounds) return POINT_ZOOM;
  const [west, south, east, north] = bounds;
  const width = VIEW_WIDTH * (1 - VIEW_MARGIN);
  const height = VIEW_HEIGHT * (1 - VIEW_MARGIN);
  const lonShare = (east - west) / 360;
  const latShare = (mercatorY(north) - mercatorY(south)) / (2 * Math.PI);
  const zoomFor = (px: number, share: number): number =>
    share > 0 ? Math.log2(px / (WORLD_PX * share)) : Number.POSITIVE_INFINITY;
  const zoom = Math.min(zoomFor(width, lonShare), zoomFor(height, latShare));
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * The onX Hunt web map at the land: the middle of its outline's box (else the target point), at the
 * zoom that fits the outline (`fitZoom`). Format: `/hunt/map/query/{lat},{lon},{zoom}/overview`.
 */
export function onxUrl(target: LandMapTarget): string {
  const { bounds } = target;
  const lat = bounds ? (bounds[1] + bounds[3]) / 2 : target.lat;
  const lon = bounds ? (bounds[0] + bounds[2]) / 2 : target.lon;
  const zoom = fitZoom(bounds);
  return `https://webmap.onxmaps.com/hunt/map/query/${lat.toFixed(6)},${lon.toFixed(6)},${zoom.toFixed(2)}/overview`;
}

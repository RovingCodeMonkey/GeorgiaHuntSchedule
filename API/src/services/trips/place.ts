/**
 * Which public land and which Georgia county a trip's pin is in, worked out once when the pin is saved and stored
 * with it. For a general area it is the place under the circle's middle. A pin can be anywhere (a hotel across the
 * river in Florida): outside every land and every Georgia county both are null.
 */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { Stores } from '../../domain/stores.js';

export interface PinPlace {
  readonly publicLandId: number | null;
  readonly landName: string | null;
  readonly county: string | null;
}

export type CountyOutlines = FeatureCollection<Polygon | MultiPolygon, { name: string }>;

/** The land (the smaller when two hold the point, a WMA inside a forest) and the county under a point. */
export async function placeOf(
  stores: Pick<Stores, 'publicLands'>,
  counties: CountyOutlines | null,
  lat: number,
  lon: number,
): Promise<PinPlace> {
  const [land] = await stores.publicLands.landsAt(lat, lon);
  const county = counties?.features.find((f) => booleanPointInPolygon([lon, lat], f.geometry))?.properties.name;
  return { publicLandId: land?.id ?? null, landName: land?.name ?? null, county: county ?? null };
}

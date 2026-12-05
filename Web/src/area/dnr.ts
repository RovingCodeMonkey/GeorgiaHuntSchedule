import type { DnrInfo } from '../api/client';

/** A facility DNR lists for a property. */
export type Amenity = 'camping' | 'ada' | 'boat_ramp';

export const AMENITY_LABELS: Readonly<Record<Amenity, string>> = {
  camping: 'Camping',
  ada: 'ADA access',
  boat_ramp: 'Boat ramp',
};

/** The facilities DNR lists for a property, in a fixed order (none when DNR doesn't list it). */
export function amenitiesOf(info: DnrInfo | null): Amenity[] {
  if (!info) return [];
  return (['camping', 'ada', 'boat_ramp'] as const).filter((a) => info[a]);
}

/** Whether the area page has anything of DNR's to show. */
export const showsDnrInfo = (info: DnrInfo | null): info is DnrInfo =>
  info !== null && (amenitiesOf(info).length > 0 || info.dnr_url !== null || info.lodging_url !== null);

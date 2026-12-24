/** The box around a trip's areas and pins, for its maps to fit. */
import type { PublicLandDto } from '../api/client';
import { geometryBounds } from '../map/layers';
import { boxAround, joinBoxes, type Box } from './core/geo';
import type { TripDto } from './core/plan';

/**
 * The box around the trip's pins, the areas it is in, and where the phone of someone 3 hours overdue was; null with
 * nothing to show.
 */
export function tripBounds(trip: Pick<TripDto, 'plans' | 'now'>, lands: readonly PublicLandDto[]): Box | null {
  const phones = trip.now.flatMap(({ late }) => (late?.search?.phone ? [late.search.phone] : []));
  let box: Box | null = boxAround(
    [...trip.plans.flatMap((p) => (p.spot ? [p.spot] : [])), ...phones].map((at) => [at.lon, at.lat] as const),
    0.005,
  );
  for (const land of lands) {
    const outline = geometryBounds(land.outline);
    const landBox: Box | null = outline
      ? [outline[0][0], outline[0][1], outline[1][0], outline[1][1]]
      : land.point
        ? boxAround([[land.point.lon, land.point.lat]])
        : null;
    box = joinBoxes(box, landBox);
  }
  return box;
}

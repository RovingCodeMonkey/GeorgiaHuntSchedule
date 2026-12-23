/** A trip for a phone's calendar. */
import { saveBlob } from '../api/download';
import { buildCalendar, icsFileName, ICS_UID_DOMAIN } from '../calendar/ics';
import type { TripDto } from './core/plan';

/**
 * The trip as one all-day event for a phone's calendar: its name, its dates and its link, and no places, because
 * phone calendars get shared.
 */
export function tripCalendar(
  trip: Pick<TripDto, 'id' | 'name' | 'from' | 'to' | 'rev'>,
  origin: string,
  at: Date,
): string {
  return buildCalendar(
    [
      {
        uid: `trip-${String(trip.id)}@${ICS_UID_DOMAIN}`,
        sequence: trip.rev,
        start: trip.from,
        end: trip.to,
        summary: trip.name,
        description: `${origin}/trips/${String(trip.id)}`,
      },
    ],
    trip.name,
    at,
  );
}

/** Downloads `tripCalendar` as an `.ics` file. */
export function downloadTripCalendar(trip: TripDto): void {
  const text = tripCalendar(trip, window.location.origin, new Date());
  saveBlob(new Blob([text], { type: 'text/calendar;charset=utf-8' }), icsFileName(trip.name));
}

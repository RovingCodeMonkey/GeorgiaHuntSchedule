/** Where everyone on a trip is, and the trip's log, as `routes/trips.ts` answers them. A phone's place is in neither. */
import { tripClock, tripSentence, type TripEventKind, type VisiblePlace } from '../../domain/trip-events.js';
import type { VisibleEvent, VisibleStatus } from '../../domain/trips.js';
import type { FriendDto } from './friends.js';

/** A place someone named. `private`: one this user may not see, with its area's name and nothing else. */
export interface TripPlaceDto {
  readonly kind: 'plan' | 'home' | 'words' | 'spot' | 'private';
  /** The plan, while the trip still has it. */
  readonly item_id: number | null;
  readonly name: string | null;
  readonly area: string | null;
}

export interface TripVehicleDto {
  readonly place: TripPlaceDto;
  /** Its exact spot, when there is one this user may see. */
  readonly spot: { readonly lat: number; readonly lon: number } | null;
  readonly note: string;
  readonly since: string;
}

/** Where someone on the trip is. Times are ISO timestamps. */
export interface TripStatusDto {
  readonly user_id: string;
  /** Null when only their vehicle is known. `out`: heard from, but they never said where they are. */
  readonly state: TripEventKind | null;
  readonly place: TripPlaceDto | null;
  readonly since: string | null;
  readonly back_by: string | null;
  /** The latest word came from someone else (`by` null once their account is gone). */
  readonly heard: { readonly by: FriendDto | null; readonly at: string } | null;
  readonly vehicle: TripVehicleDto | null;
}

/** One line of the trip's log. */
export interface TripEventDto {
  readonly id: number;
  /** `TRIP_EVENT_KINDS`, or a later one: `text` always says it. */
  readonly kind: string;
  readonly about: FriendDto;
  readonly by: FriendDto | null;
  /** The line in words, as this user may read it. */
  readonly text: string;
  readonly note: string;
  /** When it was tapped. */
  readonly at: string;
}

const placeDto = (p: VisiblePlace): TripPlaceDto => ({ kind: p.kind, item_id: p.itemId, name: p.name, area: p.area });

const personDto = (p: FriendDto): FriendDto => ({ id: p.id, name: p.name, image: p.image });

export const statusDto = (s: VisibleStatus): TripStatusDto => ({
  user_id: s.userId,
  state: s.state,
  place: s.place && placeDto(s.place),
  since: s.since,
  back_by: s.backBy,
  heard: s.heard && { by: s.heard.by && personDto(s.heard.by), at: s.heard.at },
  vehicle: s.vehicle && {
    place: placeDto(s.vehicle.place),
    spot: s.vehicle.spot && { lat: s.vehicle.spot.lat, lon: s.vehicle.spot.lon },
    note: s.vehicle.note,
    since: s.vehicle.since,
  },
});

export const eventDto = (e: VisibleEvent): TripEventDto => ({
  id: e.id,
  kind: e.kind,
  about: personDto(e.about),
  by: e.by && personDto(e.by),
  // The day of a time is told from the day the line was sent, so an old line reads as it did.
  text: tripSentence(e, (iso) => tripClock(iso, new Date(e.at))) ?? '',
  note: e.note,
  at: e.at,
});

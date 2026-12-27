/**
 * Where everyone on a trip is, the trip's log, and what the site asks someone overdue, as `routes/trips.ts` answers them.
 * A phone's place is only in `TripLateDto.search`: for the others, once its person is 3 hours overdue.
 */
import { tellsAt } from '../../domain/trip-due.js';
import {
  tripClock,
  tripSentence,
  type TripLine,
  type TripStateKind,
  type VisiblePlace,
} from '../../domain/trip-events.js';
import type { TripHuntState, VisibleEvent, VisibleLate, VisibleQuestion, VisibleStatus } from '../../domain/trips.js';
import type { FriendDto } from './friends.js';

export interface TripHuntDto {
  readonly id: number;
  readonly season_start_year: number;
  readonly public_land_id: number | null;
  readonly location_type: string;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
}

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
  /** Null when they haven't checked in. `out`: heard from, but they never said where they are. */
  readonly state: TripStateKind | null;
  readonly place: TripPlaceDto | null;
  readonly since: string | null;
  readonly back_by: string | null;
  /**
   * The latest word came from someone else: `name` says who, as a sentence starts ("Dale", "Mom", "Someone on the trip").
   * `by` is null for a follower, and once their account is gone.
   */
  readonly heard: { readonly by: FriendDto | null; readonly name: string; readonly at: string } | null;
  /** When their latest word got here, if their phone had no signal when they tapped; else null. */
  readonly received_at: string | null;
  /** Home safe, and their phone said so by itself. */
  readonly by_phone: boolean;
  readonly vehicle: TripVehicleDto | null;
  readonly late: TripLateDto | null;
}

export interface TripNearbyAskDto {
  readonly id: number;
  readonly status: 'open' | 'cleared' | 'stopped';
  readonly requested_by_kind: 'member' | 'follower' | 'auto';
  readonly requested_at: string;
  readonly recipient_count: number;
  readonly answered_count: number;
  readonly sighting_count: number;
  readonly auto_ask_at: string | null;
}

export interface TripSightingDto {
  readonly id: number;
  readonly ask_id: number;
  readonly saw: 'person' | 'vehicle';
  readonly who: string;
  readonly at: string;
  readonly spot: { readonly lat: number; readonly lon: number } | null;
  readonly place_words: string;
  readonly note: string;
}

/** Someone an hour or more past the time they gave. */
export interface TripLateDto {
  /** Due back at a place, or home from the trip. */
  readonly what: 'back' | 'home';
  /** The time they gave. */
  readonly at: string;
  readonly place: TripPlaceDto | null;
  readonly asked_at: string | null;
  readonly overdue_at: string | null;
  /** When the others were told; null before that. */
  readonly told_at: string | null;
  /** For the others, once they are told. */
  readonly search: {
    readonly phone: {
      readonly lat: number;
      readonly lon: number;
      readonly accuracy_m: number | null;
      readonly at: string;
    } | null;
    /** The Georgia counties to name to 911; empty: give the last place, or its coordinates. */
    readonly counties: readonly string[];
    /** When their last live connection closed; null when unknown or cleared. */
    readonly last_online_at: string | null;
    readonly contact: TripContactDto;
    readonly nearby_ask: TripNearbyAskDto | null;
    readonly sightings: readonly TripSightingDto[];
    readonly can_ask_nearby: boolean;
  } | null;
}

/** How to reach someone, and what they drive ('' = not said). */
export interface TripContactDto {
  readonly phone: string;
  readonly vehicle: string;
  readonly tag: string;
}

/** What the site is asking this user: "Are you back?" */
export interface TripQuestionDto {
  readonly what: 'back' | 'home';
  readonly at: string;
  readonly place: TripPlaceDto | null;
  /** 1 asked, 2 overdue, 3 the others were told. */
  readonly step: 1 | 2 | 3;
  /** When the next step comes, and when the others are told; null once they are. */
  readonly next_at: string | null;
  readonly tells_at: string | null;
  /** They never checked in, so "I didn't go" can be the answer. */
  readonly can_say_not_going: boolean;
}

export interface TripPhotoDto {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly ready: boolean;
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
  /** When it got here, if the phone had no signal at the tap; else null. */
  readonly received_at: string | null;
  readonly rev: number;
  readonly removed: boolean;
  readonly photos: readonly TripPhotoDto[];
}

const placeDto = (p: VisiblePlace): TripPlaceDto => ({ kind: p.kind, item_id: p.itemId, name: p.name, area: p.area });

const personDto = (p: FriendDto): FriendDto => ({ id: p.id, name: p.name, image: p.image });

export const huntDto = (h: TripHuntState): TripHuntDto => ({
  id: h.id,
  season_start_year: h.seasonStartYear,
  public_land_id: h.publicLandId,
  location_type: h.locationType,
  location_name: h.locationName,
  animal: h.animal,
  weapon_type: h.weaponType,
  start_date: h.startDate,
  end_date: h.endDate,
});

export const statusDto = (s: VisibleStatus): TripStatusDto => ({ user_id: s.userId, ...whereDto(s) });

/** Where someone is, without whose status it is. */
export const whereDto = (s: Omit<VisibleStatus, 'userId'>): Omit<TripStatusDto, 'user_id'> => ({
  state: s.state,
  place: s.place && placeDto(s.place),
  since: s.since,
  back_by: s.backBy,
  heard: s.heard && { by: s.heard.by && personDto(s.heard.by), name: s.heard.name, at: s.heard.at },
  received_at: s.receivedAt,
  by_phone: s.byPhone,
  vehicle: s.vehicle && {
    place: placeDto(s.vehicle.place),
    spot: s.vehicle.spot && { lat: s.vehicle.spot.lat, lon: s.vehicle.spot.lon },
    note: s.vehicle.note,
    since: s.vehicle.since,
  },
  late: s.late && lateDto(s.late),
});

const lateDto = (l: VisibleLate): TripLateDto => ({
  what: l.due.what,
  at: l.due.at,
  place: l.place && placeDto(l.place),
  asked_at: l.askedAt,
  overdue_at: l.overdueAt,
  told_at: l.toldAt,
  search: l.search && {
    phone: l.search.phone && {
      lat: l.search.phone.lat,
      lon: l.search.phone.lon,
      accuracy_m: l.search.phone.accuracyM,
      at: l.search.phone.at,
    },
    counties: l.search.counties,
    last_online_at: l.search.lastOnlineAt,
    contact: contactDto(l.search.contact),
    nearby_ask: l.search.nearbyAsk && {
      id: l.search.nearbyAsk.id,
      status: l.search.nearbyAsk.status,
      requested_by_kind: l.search.nearbyAsk.requestedByKind,
      requested_at: l.search.nearbyAsk.requestedAt,
      recipient_count: l.search.nearbyAsk.recipientCount,
      answered_count: l.search.nearbyAsk.answeredCount,
      sighting_count: l.search.nearbyAsk.sightingCount,
      auto_ask_at: l.search.nearbyAsk.autoAskAt,
    },
    sightings: l.search.sightings.map((sg) => ({
      id: sg.id,
      ask_id: sg.askId,
      saw: sg.saw,
      who: sg.who,
      at: sg.at,
      spot: sg.lat !== null && sg.lon !== null ? { lat: sg.lat, lon: sg.lon } : null,
      place_words: sg.placeWords,
      note: sg.note,
    })),
    can_ask_nearby: l.search.canAskNearby,
  },
});

export const contactDto = (c: TripContactDto): TripContactDto => ({ phone: c.phone, vehicle: c.vehicle, tag: c.tag });

export const questionDto = (q: VisibleQuestion): TripQuestionDto => ({
  what: q.due.what,
  at: q.due.at,
  place: q.place && placeDto(q.place),
  step: q.step,
  next_at: q.nextAt,
  tells_at: tellsAt(q),
  can_say_not_going: q.canSayNotGoing,
});

export const eventDto = (e: VisibleEvent): TripEventDto => {
  const isMessage = e.kind === 'message';
  return {
    id: e.id,
    kind: e.kind,
    about: personDto(e.about),
    by: e.by && personDto(e.by),
    text: isMessage ? (e.removed ? '' : e.note) : lineText(e),
    note: isMessage ? '' : e.note,
    at: e.at,
    received_at: e.receivedAt,
    rev: e.rev,
    removed: e.removed,
    photos:
      e.removed || !isMessage
        ? []
        : e.photos.map((p) => ({
            id: p.id,
            width: p.width,
            height: p.height,
            alt: p.alt,
            ready: p.ready,
          })),
  };
};

/** A line in words. The day of a time is told from the day the line was sent, so an old line reads as it did. */
export const lineText = (line: TripLine & { readonly at: string }): string =>
  tripSentence(line, (iso) => tripClock(iso, new Date(line.at))) ?? '';

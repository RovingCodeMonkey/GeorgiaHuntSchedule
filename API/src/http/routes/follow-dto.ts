/**
 * One member's part of a trip, as someone following them from home gets it (`followedTrip`): by a private link
 * (`routes/follow.ts`) or as a friend on the site (`routes/trip-followers.ts`). No id of anyone is in it.
 */
import type { z } from 'zod';
import type { DayRange } from '../../domain/mark-days.js';
import type { FollowerView, HeardInput } from '../../domain/stores.js';
import type { HeardBodySchema } from '../../domain/trip-events.js';
import { followedTrip, type FollowedPlan } from '../../domain/trip-followers.js';
import type { TripItemKind } from '../../domain/trips.js';
import {
  contactDto,
  huntDto,
  lineText,
  whereDto,
  type TripContactDto,
  type TripHuntDto,
  type TripStatusDto,
} from './trip-now-dto.js';

/** A plan of the person's, without who else is on it or their note. */
export interface FollowPlanDto {
  readonly id: number;
  readonly kind: TripItemKind;
  readonly hunt: TripHuntDto | null;
  readonly spot: { readonly lat: number; readonly lon: number; readonly radius_m: number | null } | null;
  readonly name: string;
  readonly public_land: { readonly id: number; readonly name: string } | null;
  readonly county: string | null;
  /** A pin's days; null = all of the person's. */
  readonly days: readonly DayRange[] | null;
  /** For a hunt: the person's days on it. */
  readonly hunt_days: readonly DayRange[];
}

export interface FollowDto {
  /** Of this follower, for a friend's requests. */
  readonly id: number;
  /** The whole name of whoever they follow. */
  readonly person: string;
  /** What that person calls them: "Mom". */
  readonly you: string;
  readonly from: string;
  readonly to: string;
  readonly ended_at: string | null;
  readonly status: Omit<TripStatusDto, 'user_id'> | null;
  readonly home_by: string | null;
  /** While the person is late: when this follower is told if nobody answers. */
  readonly tells_at: string | null;
  /** How to reach the person, and what they drive; null once they are home. */
  readonly contact: TripContactDto | null;
  /** The Georgia counties to name to 911; empty when they aren't known. */
  readonly counties: readonly string[];
  readonly plans: readonly FollowPlanDto[];
  /** The areas (null: none) of plans the person keeps to themself. */
  readonly private_areas: readonly (string | null)[];
  readonly events: readonly {
    readonly id: number;
    readonly kind: string;
    readonly text: string;
    readonly at: string;
    /** As in `TripEventDto`. */
    readonly received_at: string | null;
  }[];
  /** "I've heard from Sam": once the person is 3 hours overdue. */
  readonly can_say_heard: boolean;
  /** Whether this follower gets emails or notifications when something happens. */
  readonly gets_notices: boolean;
  /** Whether asking other groups nearby is enabled by server config (`NEARBY_ASKS`). */
  readonly nearby_asks_enabled: boolean;
}

export interface FollowResponse {
  readonly follow: FollowDto;
}

/** `check_in.id` takes it back within the undo time. */
export interface FollowHeardResponse extends FollowResponse {
  readonly check_in: { readonly id: number };
}

const planDto = (p: FollowedPlan): FollowPlanDto => ({
  id: p.id,
  kind: p.kind,
  hunt: p.hunt && huntDto(p.hunt),
  spot: p.spot && { lat: p.spot.lat, lon: p.spot.lon, radius_m: p.spot.radiusM },
  name: p.name,
  public_land: p.publicLandId !== null && p.landName !== null ? { id: p.publicLandId, name: p.landName } : null,
  county: p.county,
  days: p.days,
  hunt_days: p.huntDays,
});

/** What a follower sees now; null when they may not look (any more). */
export function followDto(
  { trip, follower, more }: FollowerView,
  now: Date,
  nearbyAsksEnabled = true,
): FollowDto | null {
  const f = followedTrip(trip, follower, more, now);
  return (
    f && {
      id: follower.id,
      person: f.person,
      you: f.you,
      from: f.from,
      to: f.to,
      ended_at: f.endedAt,
      status: f.status && whereDto(f.status),
      home_by: f.homeBy,
      tells_at: f.tellsAt,
      contact: f.contact && contactDto(f.contact),
      counties: f.counties,
      plans: f.plans.map(planDto),
      private_areas: f.privateAreas,
      events: f.lines.map((line) => ({
        id: line.id,
        kind: line.kind,
        text: lineText(line),
        at: line.at,
        received_at: line.receivedAt,
      })),
      can_say_heard: f.canSayHeard,
      gets_notices: f.getsNotices,
      nearby_asks_enabled: nearbyAsksEnabled,
    }
  );
}

export const heardInput = (body: z.output<typeof HeardBodySchema>): HeardInput => ({
  clientId: body.client_id,
  how: body.how,
  backBy: body.back_by ?? null,
});

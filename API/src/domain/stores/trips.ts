/**
 * Storage ports for trips (personal data: not audited; domain/trips.ts decides who sees and changes what).
 */
import type { DayRange } from '../mark-days.js';
import type { TripAudience, TripPinKind, TripRole, TripSeenBy, TripStay, TripState } from '../trips.js';
import type { FriendUser } from './social.js';

// ---------------------------------------------------------------------------
// Trips (personal data: not audited; domain/trips.ts decides who sees and changes what)
// ---------------------------------------------------------------------------

/** One trip in a user's list: name, dates, areas, people and its hunts only. */
export interface TripSummary {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly role: TripRole;
  readonly status: 'invited' | 'going';
  /** Who asked this user (for an invite). */
  readonly invitedBy: FriendUser | null;
  /** The areas of the plans for everyone. */
  readonly areas: readonly string[];
  /** Members going. */
  readonly people: readonly FriendUser[];
  /** Friends invited who haven't answered. */
  readonly waiting: readonly FriendUser[];
  /** The hunts on it: those for everyone, and this user's own. */
  readonly huntIds: readonly number[];
}

export interface TripLists {
  /** Going, and on today. */
  readonly now: readonly TripSummary[];
  /** Waiting for this user's answer, on trips that haven't ended. */
  readonly invites: readonly TripSummary[];
  readonly coming: readonly TripSummary[];
  /** The latest `MAX_LISTED_PAST_TRIPS`. */
  readonly past: readonly TripSummary[];
}

export interface NewTrip {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly hunts: readonly { readonly huntId: number; readonly days?: readonly DayRange[] | undefined }[];
  readonly invite: readonly string[];
  /** For the friends invited. */
  readonly note: string;
}

/** A pin's spot and what is under it (`placeOf`, worked out before the store is called). */
export interface TripSpot {
  readonly lat: number;
  readonly lon: number;
  readonly radiusM: number | null;
  readonly publicLandId: number | null;
  readonly county: string | null;
}

interface TripItemAudienceInput {
  readonly audience: TripAudience;
  /** For `some`: the others on it (the person adding it always is). */
  readonly people: readonly string[];
  readonly seenBy: TripSeenBy;
  readonly note: string;
}

export type TripItemInput =
  | (TripItemAudienceInput & { readonly kind: 'hunt'; readonly huntId: number })
  | (TripItemAudienceInput & {
      readonly kind: TripPinKind;
      readonly spot: TripSpot;
      readonly name: string;
      readonly days: readonly DayRange[] | null;
    });

export interface TripItemChange {
  readonly rev: number;
  readonly kind?: TripPinKind | undefined;
  readonly spot?: TripSpot | undefined;
  readonly name?: string | undefined;
  readonly note?: string | undefined;
  readonly days?: readonly DayRange[] | null | undefined;
  readonly audience?: TripAudience | undefined;
  readonly people?: readonly string[] | undefined;
  readonly seenBy?: TripSeenBy | undefined;
}

export interface TripMeChange {
  readonly status: 'going' | 'declined' | 'left';
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly stay?: TripStay | undefined;
  /** Hunt plans (item ids) they are in for; undefined keeps their answers (on joining: all of them). */
  readonly hunts?: readonly number[] | undefined;
  readonly note?: string | undefined;
}

/**
 * Every method checks the rules itself, inside its transaction, so no route can skip them: NotFoundError for a
 * trip (or plan) the user isn't on, the same as one that doesn't exist; ForbiddenError for a change "Who can
 * change what" refuses; ConflictError at a limit; StaleChangeError when the row changed after `rev`.
 */
export interface TripStore {
  list(userId: string, today: string): Promise<TripLists>;
  /** Makes a trip with this user as maker: its hunts are marked Going for them, friends are invited. */
  create(userId: string, trip: NewTrip, today: string): Promise<{ readonly id: number; readonly invited: string[] }>;
  /** Everything of a trip, for `visibleTrip`; null unless the user is going or invited. */
  get(tripId: number, userId: string): Promise<TripState | null>;
  /** The trip's `rev` and whether its plan changed after `after`; null unless the user is going or invited. */
  changes(tripId: number, userId: string, after: number): Promise<{ rev: number; planChanged: boolean } | null>;
  /** Name and dates (editors). */
  update(
    tripId: number,
    userId: string,
    change: { readonly rev: number; readonly name?: string; readonly from?: string; readonly to?: string },
  ): Promise<void>;
  /** Deletes the trip (the maker). */
  remove(tripId: number, userId: string): Promise<void>;
  addItem(tripId: number, userId: string, item: TripItemInput): Promise<number>;
  updateItem(tripId: number, itemId: number, userId: string, change: TripItemChange): Promise<void>;
  removeItem(tripId: number, itemId: number, userId: string, rev: number): Promise<void>;
  /** This user is in for a plan, or takes themselves off it. */
  setItemMe(tripId: number, itemId: number, userId: string, on: boolean): Promise<void>;
  /** Join, decline, leave; own dates, stay and hunts. */
  setMe(tripId: number, userId: string, change: TripMeChange): Promise<void>;
  /** Invites friends of `userId` (editors), with a note for them; returns the people newly invited. */
  invite(
    tripId: number,
    userId: string,
    toIds: readonly string[],
    note?: string,
  ): Promise<{ readonly invited: string[] }>;
  /** Lets someone edit the trip, or not (the maker). */
  setPerson(tripId: number, userId: string, otherId: string, canEdit: boolean): Promise<void>;
  /** Removes someone from the trip (the maker): they get a 404 from then on. */
  removePerson(tripId: number, userId: string, otherId: string): Promise<void>;
  /** Before an account is deleted: leaves every trip, handing each over (`handOver`). */
  leaveAll(userId: string): Promise<void>;
  /** Trip invites waiting for this user (the avatar's dot), on trips that haven't ended. */
  inviteCount(userId: string, today: string): Promise<number>;
  /** A trip the user is going on that is on today. */
  tripNow(userId: string, today: string): Promise<{ readonly id: number; readonly name: string } | null>;
}

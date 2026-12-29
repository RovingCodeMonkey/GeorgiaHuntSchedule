/**
 * Storage ports for personal hunt marks, free days, saved searches, friends, and hunt invites (not audited).
 */
import type { FriendRelation } from '../friends.js';
import type { HuntInviteStatus } from '../invites.js';
import type { DayRange } from '../mark-days.js';
import type { BulkMarkMode, HuntMark, MarkView, PlanMark } from '../marks.js';
import type { SavedSearch, SavedSearchPage } from '../saved-search.js';
import type { PhoneTrip, TripNow } from './trips.js';

// ---------------------------------------------------------------------------
// A user's hunt marks (personal data: not audited)
// ---------------------------------------------------------------------------

/** One of a user's marks, with enough of the hunt to show and filter it without another request. */
export interface StoredHuntMark {
  readonly huntId: number;
  readonly status: HuntMark;
  /** The days the mark covers (merged ranges inside the hunt); null = the whole hunt. */
  readonly days: readonly DayRange[] | null;
  /** ISO timestamp of the last change. */
  readonly updatedAt: string;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  /** The hunt's own dates (null when unpublished). */
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface MarkedHunt {
  readonly status: HuntMark;
  readonly publicLandId: number | null;
}

export interface BulkMarkWrite {
  readonly huntId: number;
  /** `null` clears the user's mark on the hunt. */
  readonly status: HuntMark | null;
  readonly days?: readonly DayRange[] | null | undefined;
  readonly mode?: BulkMarkMode | undefined;
}

/** A hunt's mark before an atomic bulk write, so Undo can restore it. */
export interface PreviousMark {
  readonly huntId: number;
  readonly status: HuntMark | null;
  readonly days: readonly DayRange[] | null;
}

export interface BulkMarkResult {
  readonly marks: readonly StoredHuntMark[];
  readonly previous: readonly PreviousMark[];
  readonly skipped: readonly number[];
}

export interface HuntMarkStore {
  /** Every mark of the user, newest first. */
  list(userId: string): Promise<StoredHuntMark[]>;
  /** The kinds of mark the user has on at least one hunt (whether a search of theirs can differ from everyone's). */
  statuses(userId: string): Promise<HuntMark[]>;
  /** Hunt id → the user's mark on it, and the hunt's land. */
  byHunt(userId: string): Promise<Map<number, MarkedHunt>>;
  /**
   * Marks a hunt (replacing an earlier mark of it). NotFoundError for an unknown hunt; ConflictError
   * when the user already has `MAX_MARKS_PER_USER` other marks. `days`: undefined keeps the stored days, null
   * clears them (the whole hunt); days outside the hunt's own dates are a ValidationError. Ranges are merged
   * before they are stored, and ranges covering the whole hunt are stored as the whole hunt.
   */
  set(userId: string, huntId: number, status: HuntMark, days?: readonly DayRange[] | null): Promise<StoredHuntMark>;
  /**
   * Applies up to `MAX_BULK_MARKS` mark changes in one transaction (all or none). Captures `previous`
   * for every hunt actually modified so Undo can restore exact prior state.
   */
  setMany(userId: string, items: readonly BulkMarkWrite[]): Promise<BulkMarkResult>;
  /** Removes the user's mark on a hunt (nothing when there is none). */
  clear(userId: string, huntId: number): Promise<void>;
  /** The user's "My marks" choice, in `MARK_VIEWS` order (`DEFAULT_SHOW_MARKS` until they pick one). */
  getShowMarks(userId: string): Promise<MarkView[]>;
  setShowMarks(userId: string, show: readonly MarkView[]): Promise<void>;
}

/** The days a user can hunt (personal, never audited, shared with no one). */
export interface FreeDayStore {
  /** The user's free days, merged and in order (stored ones; days before today go at the next change). */
  list(userId: string): Promise<DayRange[]>;
  /**
   * Replaces the user's free days with `next(current)` in one transaction and returns them; when
   * `next` throws, nothing changes.
   */
  change(userId: string, next: (current: readonly DayRange[]) => DayRange[]): Promise<DayRange[]>;
}

/** A user's last search on a page (personal, never audited). */
export interface SavedSearchStore {
  /** The saved search, or null when there is none, it no longer reads, or remembering is off. */
  get(userId: string, page: SavedSearchPage): Promise<SavedSearch | null>;
  /** Saves it (replacing the last one); does nothing while remembering is off. */
  set(userId: string, page: SavedSearchPage, search: SavedSearch): Promise<void>;
  /** Forgets it (nothing when there is none). */
  clear(userId: string, page: SavedSearchPage): Promise<void>;
  /** Whether the user's searches are remembered (on until they turn it off). */
  getRemember(userId: string): Promise<boolean>;
  /** Turning it off also forgets every saved search of the user. */
  setRemember(userId: string, on: boolean): Promise<void>;
}

// ---------------------------------------------------------------------------
// Friends (personal data: not audited)
// ---------------------------------------------------------------------------

/** Another user as friends see them: never their email or phone. */
export interface FriendUser {
  readonly id: string;
  readonly name: string;
  /** A sign-in provider's photo URL, when Better Auth stored one. */
  readonly image: string | null;
}

/** An account found by its exact email (for invites: whether it is usable, and whether it was ever used). */
export interface AccountByEmail extends FriendUser {
  /** Disabled or waiting for approval. */
  readonly blocked: boolean;
  /** Invited but never signed in (no password and no linked Google/Microsoft account). */
  readonly invited: boolean;
  /** Account role (e.g. 'user', 'admin'). */
  readonly role: string | null;
}

/** A friend or a pending request, with when it began (ISO timestamp). */
export interface FriendLink {
  readonly user: FriendUser;
  readonly since: string;
}

export interface FriendLists {
  readonly friends: readonly FriendLink[];
  /** Requests others sent this user. */
  readonly incoming: readonly FriendLink[];
  /** Requests this user sent. */
  readonly outgoing: readonly FriendLink[];
}

/** The account's friend settings (`user_settings`). */
export interface FriendProfile {
  /** E.164, or null. */
  readonly phone: string | null;
  readonly findableByName: boolean;
  readonly shareMarks: boolean;
  readonly emailNotices: boolean;
  readonly allowNearbyAsks: boolean;
  readonly receiveNearbyAsks: boolean;
}

/**
 * A friend's mark on a hunt (days null = the whole hunt), with the hunt's place, animal, weapon and
 * dates so a calendar can draw it without a search. Ignored marks are never shared.
 */
export interface FriendMark {
  readonly huntId: number;
  readonly userId: string;
  readonly status: PlanMark;
  readonly days: readonly DayRange[] | null;
  readonly publicLandId: number | null;
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  /** The hunt's own dates (null when unpublished). */
  readonly startDate: string | null;
  readonly endDate: string | null;
}

/**
 * What `request` did: `sent` (a new pending request), `accepted` (they had asked first),
 * `unchanged` (already friends or already pending), `suppressed` (they declined lately; nothing stored).
 */
export type FriendRequestOutcome = 'sent' | 'accepted' | 'unchanged' | 'suppressed';

export interface FriendStore {
  /** The usable account with this exact (lower-cased) email, or null. Disabled and pending accounts aren't found. */
  findByEmail(email: string): Promise<FriendUser | null>;
  /** Any account with this exact email, usable or not (site invites decide what to do with it). */
  accountByEmail(email: string): Promise<AccountByEmail | null>;
  /** Usable accounts that gave this E.164 phone, at most `limit`. */
  findByPhone(phone: string, limit: number): Promise<FriendUser[]>;
  /** Usable accounts that let others find them by name, a word of which starts with `query`; at most `limit`. */
  findByName(query: string, limit: number): Promise<FriendUser[]>;
  /** How each of `otherIds` stands with `userId` (missing ids are `none`). */
  relations(userId: string, otherIds: readonly string[]): Promise<Map<string, FriendRelation>>;
  list(userId: string): Promise<FriendLists>;
  /**
   * Asks `toId` to be friends. NotFoundError for an unknown or unusable account, ValidationError
   * for oneself, ConflictError past `MAX_PENDING_OUTGOING`.
   */
  request(fromId: string, toId: string): Promise<FriendRequestOutcome>;
  /** Accepts `fromId`'s pending request. NotFoundError when there is none. */
  accept(userId: string, fromId: string): Promise<void>;
  /** Declines `fromId`'s pending request (kept hidden for the cool-down). NotFoundError when there is none. */
  decline(userId: string, fromId: string): Promise<void>;
  /** Withdraws this user's pending request to `toId` (nothing when there is none). */
  cancel(userId: string, toId: string): Promise<void>;
  /** Ends a friendship (nothing when there is none). */
  remove(userId: string, friendId: string): Promise<void>;
  /** True when the two are friends. */
  areFriends(userId: string, otherId: string): Promise<boolean>;
  /**
   * The marks of the user's friends on one hunt year's hunts: only accepted friends who share their
   * marks, never disabled accounts. With the friends who have any.
   */
  friendMarks(userId: string, seasonStartYear: number): Promise<{ users: FriendUser[]; marks: FriendMark[] }>;
  /** Where to email this user about friends: their address, or null when they turned emails off or can't sign in. */
  noticeEmail(userId: string): Promise<string | null>;
  getProfile(userId: string): Promise<FriendProfile>;
  /** Changes only the settings that are given (not undefined); answers with all of them. */
  setProfile(
    userId: string,
    changes: { readonly [K in keyof FriendProfile]?: FriendProfile[K] | undefined },
  ): Promise<FriendProfile>;
}

// ---------------------------------------------------------------------------
// Hunt invites (personal data: not audited)
// ---------------------------------------------------------------------------

/** What an invite shows about its hunt. */
export interface InviteHunt {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly publicLandId: number | null;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export interface StoredHuntInvite {
  readonly id: number;
  readonly hunt: InviteHunt;
  readonly from: FriendUser;
  readonly to: FriendUser;
  /** The days invited to (null: the whole hunt; ranges no longer inside the hunt are left out, as for marks). */
  readonly days: readonly DayRange[] | null;
  readonly note: string;
  readonly status: HuntInviteStatus;
  /** ISO timestamps. */
  readonly createdAt: string;
  readonly respondedAt: string | null;
}

export interface HuntInviteLists {
  /** Pending invites to this user, on hunts that haven't ended. */
  readonly incoming: readonly StoredHuntInvite[];
  /** This user's invites, pending or answered lately, on hunts that haven't ended. */
  readonly outgoing: readonly StoredHuntInvite[];
}

export interface HuntInviteStore {
  /**
   * Invites friends to a hunt the sender marked Going. `days` null or undefined: the sender's own
   * days (the whole hunt when they set none). Returns the recipients newly invited (a pending
   * invite to the same friend is updated instead). ConflictError unless the sender is Going, or
   * past `MAX_PENDING_INVITES`; ValidationError for days outside the sender's or for anyone who
   * isn't a friend; NotFoundError for an unknown hunt; ConflictError for a hunt that ended before
   * `today` (ISO date: its invites would never be listed).
   */
  send(
    fromId: string,
    huntId: number,
    toIds: readonly string[],
    days: readonly DayRange[] | null | undefined,
    note: string,
    today: string,
  ): Promise<{ readonly invited: string[] }>;
  /** `today` (ISO date) hides invites on hunts that have ended. */
  list(userId: string, today: string): Promise<HuntInviteLists>;
  /**
   * Accepts a pending invite to this user: their mark on the hunt becomes Going for the invite's
   * days (replacing any mark). NotFoundError when there is none or its sender was disabled;
   * ConflictError at the marks cap.
   */
  accept(userId: string, inviteId: number): Promise<void>;
  /** Declines a pending invite to this user. NotFoundError when there is none (or its sender was disabled). */
  decline(userId: string, inviteId: number): Promise<void>;
  /** Withdraws one of this user's invites (nothing when there is none). */
  cancel(userId: string, inviteId: number): Promise<void>;
}

/** What `GET /api/me` says about a signed-in user besides the account itself. */
export interface UserBootstrap {
  /** The "My marks" choice, as `HuntMarkStore.getShowMarks` gives it. */
  readonly showMarks: MarkView[];
  readonly rememberSearch: boolean;
  /** The search page's saved search; null when there is none, it no longer reads, or remembering is off. */
  readonly savedSearch: SavedSearch | null;
  /** What waits for an answer (the avatar's dot). */
  readonly waiting: {
    readonly friendRequests: number;
    /** On hunts that haven't ended. */
    readonly huntInvites: number;
    /** On trips that haven't ended. */
    readonly tripInvites: number;
  };
  /** The trip that is on for the user (`tripIsOn`). */
  readonly tripNow: TripNow | null;
  readonly phoneTrips: readonly PhoneTrip[];
}

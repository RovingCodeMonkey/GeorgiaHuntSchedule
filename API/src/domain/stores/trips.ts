/**
 * Storage ports for trips (personal data: not audited; domain/trips.ts decides who sees and changes what).
 */
import type { DayRange } from '../mark-days.js';
import type { NearbyAskStatus, NearbyReportStatus, NearbyRequestedByKind } from '../nearby.js';
import type { PhotoSize, TripPhotoState } from '../photos.js';
import type { CheckInWhat, DueAnswer, TripEventState } from '../trip-events.js';
import type { FollowedMore } from '../trip-followers.js';
import type { NoticeFacts } from '../trip-notices.js';
import type {
  TripAudience,
  TripFollowerState,
  TripPinKind,
  TripRole,
  TripSeenBy,
  TripStay,
  TripState,
} from '../trips.js';
import type { AuditActor } from './admin.js';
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
  /** When they expect to be home from the trip; null takes it back. */
  readonly homeBy?: string | null | undefined;
  /** For the others once this person is 3 hours overdue ('' = none). Kept for their next trip too. */
  readonly phone?: string | undefined;
  readonly vehicle?: string | undefined;
  readonly tag?: string | undefined;
  /** Silences message notifications for this trip; never silences overdue notices. */
  readonly muted?: boolean | undefined;
  /** Whether other groups nearby may be asked if this person is overdue (default false). */
  readonly allowNearbyAsks?: boolean | undefined;
}

/** One chat message (`MessageBodySchema`). Times are ISO timestamps. */
export interface MessageInput {
  readonly clientId: string;
  readonly text: string;
  readonly photos?: readonly { readonly width: number; readonly height: number; readonly alt: string }[];
  readonly at: string;
  readonly sentAt: string | null;
}

export interface UploadedPhotoItem {
  readonly id: number;
  readonly eventId: number;
  readonly at: string;
  readonly byName: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

export interface PendingPhotoDelete {
  readonly id: number;
  readonly storageKey: string;
  readonly attempts: number;
}

/** One check-in (`CheckInBodySchema`). Times are ISO timestamps. */
export interface CheckInInput {
  readonly clientId: string;
  readonly what: CheckInWhat;
  readonly where: { readonly itemId: number } | { readonly home: true } | { readonly words: string } | null;
  /** When it was tapped, and the phone's time as it sent it (`tappedAt`). */
  readonly at: string;
  readonly sentAt: string | null;
  readonly backBy: string | null;
  readonly vehicle: { readonly itemId: number } | { readonly here: true } | { readonly elsewhere: string } | null;
  readonly note: string;
  /** Where the phone was, when it comes with the check-in. */
  readonly phone: PhonePlace | null;
}

/** Someone else on the trip heard from a person: they are OK and still out, or home. */
export interface HeardInput {
  readonly clientId: string;
  readonly how: 'out' | 'home';
  readonly backBy: string | null;
}

/** An answer to "Are you back?" (`DueAnswerBodySchema`). */
export interface DueAnswerInput {
  readonly clientId: string;
  readonly answer: DueAnswer;
  readonly at: string;
  readonly sentAt: string | null;
  /** From an email's link: the one question it may answer. */
  readonly nonce?: string;
}

/** Where a phone was. It goes in, and comes out only for the others, once its person is 3 hours overdue. */
export interface PhonePlace {
  readonly lat: number;
  readonly lon: number;
  readonly accuracyM: number | null;
  readonly at: string | null;
  /** The Georgia county there (`placeOf`); null outside Georgia. */
  readonly county: string | null;
}

export interface TripVehicleInput {
  readonly spot: { readonly lat: number; readonly lon: number };
  /** The area it is in, for those who may not see the spot. */
  readonly area: string | null;
  readonly seenBy: TripSeenBy;
  readonly note: string;
}

/** The trip that is on for a user (`tripIsOn`), and where they said they are. */
export interface TripNow {
  readonly id: number;
  readonly name: string;
  /** Their own dates on it. */
  readonly from: string;
  readonly to: string;
  /** Null before their first check-in. */
  readonly state: 'leaving' | 'arrived' | 'out' | null;
  /** Where they are or are heading (`placeWords`), when they said. */
  readonly place: string | null;
  readonly backBy: string | null;
  /** The site is asking them whether they are back. */
  readonly question: {
    readonly what: 'back' | 'home';
    readonly at: string;
    readonly place: string | null;
    readonly step: 1 | 2 | 3;
  } | null;
}

/** A trip the user's phone keeps for when it has no signal. */
export interface PhoneTrip {
  readonly id: number;
  /** Another than the phone has: it asks for the trip again. */
  readonly rev: number;
}

/** The question behind an email's link. */
export interface LinkedQuestion {
  readonly userId: string;
  /** Of the time being watched now, and of the last question answered (sending that answer again must not fail). */
  readonly nonce: string;
  readonly answeredNonce: string | null;
  readonly trip: TripState;
}

/** The times being watched on every trip, for the timer (`services/trips/due-timer.ts`). */
export interface TripDueStore {
  /** The rows whose next step has come. */
  waiting(now: Date, limit: number): Promise<number[]>;
  /** Takes one row's step with its log line and notices, all or nothing; false when there was none to take. */
  takeStep(id: number, now: Date): Promise<boolean>;
  /** Puts off a row whose step failed. */
  putOff(id: number, now: Date): Promise<void>;
  linkedQuestion(id: number): Promise<LinkedQuestion | null>;
}

/** Notices to send, for `services/notices/outbox.ts`. What causes one writes it, in its own transaction. */
export interface OutboxStore {
  /** The ids of those to send now, the oldest first. */
  waiting(now: Date, limit: number): Promise<number[]>;
  /** All a notice's words need, as it is now; null when it is done with or its trip or person is gone. */
  facts(id: number): Promise<NoticeFacts | null>;
  close(id: number, outcome: 'sent' | 'dropped' | 'failed'): Promise<void>;
  /** It failed: tried again at `at`. */
  retry(id: number, at: string): Promise<void>;
  /** Writes today's reminders about people who aren't marked home (`remindsToday`); returns how many. */
  remindNotHome(today: string): Promise<number>;
  /**
   * Deletes the logs, vehicles and contact details of trips that ended 90 days or more ago, and the followers of those that
   * are over for them (`followersOver`).
   */
  clearOldTrips(
    now: Date,
  ): Promise<{ readonly events: number; readonly people: number; readonly followers: number; readonly photos: number }>;
  /** Enqueues one `save_photos` email per going member for trips 7 days before the 90-day cutoff that still have photos. */
  remindSavePhotos(now: Date): Promise<number>;
  /** Pending storage deletions from removed messages/trips/accounts/old trips. */
  pendingPhotoDeletes(now: Date, limit: number): Promise<readonly PendingPhotoDelete[]>;
  completePhotoDelete(id: number): Promise<void>;
  retryPhotoDelete(id: number, nextAt: string): Promise<void>;
}

/** A follower with all their page needs, for `followedTrip`. */
export interface FollowerView {
  readonly follower: TripFollowerState;
  readonly trip: TripState;
  readonly more: FollowedMore;
}

/** One trip a user follows from home, in their list of trips. */
export interface FollowingSummary {
  readonly tripId: number;
  readonly person: FriendUser;
  /** The person's own dates. */
  readonly from: string;
  readonly to: string;
  readonly home: boolean;
  /** An hour or more past a time they gave. */
  readonly overdue: boolean;
}

/** Someone with a link (`label`, and maybe an email address), or a friend on the site. */
export type NewFollower = { readonly label: string; readonly email: string | null } | { readonly friendId: string };

/** People who follow a member of a trip from home (`domain/trip-followers.ts`). */
export interface TripFollowerStore {
  /** Someone new follows this user, and is told so by email; returns their id. */
  add(tripId: number, userId: string, input: NewFollower): Promise<number>;
  /** This user turns one of theirs off. */
  remove(tripId: number, userId: string, followerId: number): Promise<void>;
  /** The follower a link names, before its key is checked; null when there is none. */
  linked(followerId: number): Promise<FollowerView | null>;
  /** Whom this user follows on a trip, as a friend; empty when nobody. */
  asFriend(tripId: number, friendId: string): Promise<readonly FollowerView[]>;
  /** The trips this user follows someone on and isn't on themself, the earliest first. */
  following(friendId: string, now: Date): Promise<FollowingSummary[]>;
  /** They opened the page. */
  opened(followerId: number, now: Date): Promise<void>;
  stopEmails(followerId: number, now: Date): Promise<void>;
  /** They heard from the person they follow, once the others were told; returns the line's id, as `TripStore.heard` does. */
  heard(followerId: number, input: HeardInput): Promise<number>;
  /** Takes that back, within the undo time. */
  undoHeard(followerId: number, eventId: number): Promise<void>;
  /** This friend stops following. */
  leave(tripId: number, friendId: string, followerId: number): Promise<void>;
}

/** What changed on a trip after a `rev`; `trip` and `events` (its whole log) go through `visibleLog`. */
export interface TripChanges {
  readonly rev: number;
  readonly planChanged: boolean;
  /** Whether older rows exist before the returned page when `limit` / `before` are used. */
  readonly hasMore: boolean;
  /** Null when nothing changed. */
  readonly log: { readonly trip: TripState; readonly events: readonly TripEventState[] } | null;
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
  /** What changed after `after`; null unless the user is going or invited. */
  changes(
    tripId: number,
    userId: string,
    after: number,
    page?: { readonly limit?: number | undefined; readonly before?: number | undefined },
  ): Promise<TripChanges | null>;
  /** Name and dates (editors). */
  update(
    tripId: number,
    userId: string,
    change: { readonly rev: number; readonly name?: string; readonly from?: string; readonly to?: string },
  ): Promise<void>;
  /** Deletes the trip (the maker): once someone has checked in, only when everyone is home safe. */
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
  /**
   * Admin suspension: removes the user from every trip they are going on or invited to, overriding the "cannot remove
   * someone who is out" check and cancelling/dropping their overdue timers and pending notices.
   */
  suspendUser(userId: string): Promise<readonly SuspendedTripEffect[]>;
  /** Checks this user in and returns the line's id; the same `clientId` again changes nothing and returns the same id. */
  checkIn(tripId: number, userId: string, input: CheckInInput): Promise<number>;
  /** This user heard from someone else on the trip. */
  heard(tripId: number, userId: string, aboutId: string, input: HeardInput): Promise<number>;
  /** Answers "Are you back?" while the site asks this user; returns the line's id, as `checkIn` does. */
  answerDue(tripId: number, userId: string, input: DueAnswerInput): Promise<number>;
  /** Takes back a line this user sent, within the undo time. */
  undoCheckIn(tripId: number, eventId: number, userId: string): Promise<void>;
  /** Where this user's phone was at a check-in of theirs: once, soon after it. */
  savePhonePlace(tripId: number, eventId: number, userId: string, place: PhonePlace): Promise<void>;
  /** Puts this user's vehicle on the map. */
  setVehicle(tripId: number, userId: string, input: TripVehicleInput): Promise<void>;
  /** Deletes the phone places of trips that ended an hour or more ago; returns how many. */
  clearPhonePlaces(now: Date): Promise<number>;
  /** Adds a message (and optional pending photo slots) to the trip's conversation (idempotent on `clientId`). */
  say(tripId: number, userId: string, input: MessageInput): Promise<SaidMessage>;
  /** Marks a message removed (author or trip maker); its row stays without text. Null when it was removed already. */
  removeMessage(tripId: number, eventId: number, userId: string): Promise<TripEventState | null>;
  /** Advances this member's `seen_rev` up to `min(rev, trips.rev)` without bumping `trips.rev`. */
  markSeen(tripId: number, userId: string, rev: number): Promise<{ readonly seenRev: number }>;
  /** Records when a member's last live socket closed without bumping `trips.rev`. */
  setLastOnline(tripId: number, userId: string, at: string): Promise<void>;
  /**
   * Checks upload permission for a pending photo slot and returns its random storage key. `AlreadyUploadedError` once that
   * size is there, `ConflictError` while the message has an open report.
   */
  preparePhotoUpload(
    tripId: number,
    photoId: number,
    userId: string,
    kind: PhotoSize,
  ): Promise<{ readonly storageKey: string }>;
  /**
   * Records a completed full or thumbnail upload; null if the photo/message was removed during upload.
   * `AlreadyUploadedError` when that size was there already: the stored picture then stays.
   */
  completePhotoUpload(
    tripId: number,
    photoId: number,
    userId: string,
    kind: PhotoSize,
    bytes: number,
  ): Promise<{ readonly photo: TripPhotoState; readonly event: TripEventState; readonly rev: number } | null>;
  /** Checks read permission for an uploaded photo on the trip; null for non-member, invited, or missing. */
  getPhotoForRead(
    tripId: number,
    photoId: number,
    userId: string,
  ): Promise<{
    readonly storageKey: string;
    readonly hasThumb: boolean;
    readonly bytes: number | null;
    readonly thumbBytes: number | null;
  } | null>;
  /** Lists all uploaded photos on a trip for client-side ZIP download; null for non-member. */
  listUploadedPhotos(tripId: number, userId: string): Promise<readonly UploadedPhotoItem[] | null>;
  /** Union of `trip_photos.storage_key` and `photo_deletes.storage_key` for weekly orphan sweep. */
  knownPhotoKeys(): Promise<ReadonlySet<string>>;
}

export type ReportStatus = 'open' | 'removed' | 'dismissed';

export interface ReportedMessagePhoto {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly ready: boolean;
}

export interface ReportedMessagePerson {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

/**
 * Staff view of a reported trip message. Deliberately omits `tripId`, trip name, dates, plans, check-ins, other
 * messages, member list, coordinates, and photo `storageKey`.
 */
export interface ReportedMessage {
  readonly id: number;
  readonly status: ReportStatus;
  readonly reason: string;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly resolvedByName: string | null;
  readonly reporter: ReportedMessagePerson | null;
  readonly author: ReportedMessagePerson | null;
  readonly message: {
    readonly at: string;
    readonly text: string;
    readonly removed: boolean;
    readonly photos: readonly ReportedMessagePhoto[];
  };
}

export interface SaidMessage {
  /** As it is stored, which for one sent before isn't what was sent this time. */
  readonly event: TripEventState;
  /** False when this `clientId` was sent before: nothing changed, so nobody hears of it. */
  readonly created: boolean;
}

export interface RemovedReportedMessage {
  readonly report: ReportedMessage;
  readonly tripId: number;
  readonly eventId: number;
  readonly rev: number;
  readonly event: TripEventState;
}

export interface SuspendedTripEffect {
  readonly tripId: number;
  readonly deleted: boolean;
  readonly rev: number | null;
}

export interface TripReportStore {
  create(
    tripId: number,
    eventId: number,
    reporterId: string,
    reason: string,
  ): Promise<{ readonly id: number; readonly hasPhotos: boolean }>;
  list(status?: ReportStatus | 'all'): Promise<readonly ReportedMessage[]>;
  get(reportId: number): Promise<ReportedMessage | null>;
  openCount(): Promise<number>;
  getPhotoForRead(
    reportId: number,
    photoId: number,
  ): Promise<{
    readonly storageKey: string;
    readonly hasThumb: boolean;
    readonly bytes: number | null;
    readonly thumbBytes: number | null;
  } | null>;
  removeMessage(reportId: number, actor: AuditActor): Promise<RemovedReportedMessage>;
  dismiss(reportId: number, actor: AuditActor): Promise<ReportedMessage>;
}

// ---------------------------------------------------------------------------
// Nearby asks ("Have you seen Sam?", trips stage 4)
// ---------------------------------------------------------------------------

export interface NearbyAskPreview {
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly code: string | null;
  readonly firstName: string;
  readonly areaLabel: string;
  readonly overdueSince: string | null;
  readonly vehicleLine: string;
  readonly otherGroups: number;
  readonly hunters: number;
  readonly recipientCount: number;
  readonly existingAskId: number | null;
}

export interface NearbyOwnerEmail {
  readonly askId: number;
  readonly nonce: string;
  readonly ownerEmail: string;
  readonly ownerName: string;
  readonly areaLabel: string;
  readonly recipientCount: number;
  readonly requesterLabel: string;
  readonly isAuto: boolean;
}

export interface CreatedNearbyAsk {
  readonly id: number;
  readonly tripId: number;
  readonly aboutId: string;
  readonly recipientCount: number;
  readonly otherGroups: number;
  readonly hunters: number;
  readonly ownerEmail: NearbyOwnerEmail | null;
}

export interface NearbyAskView {
  readonly id: number;
  readonly status: 'open' | 'cleared' | 'stopped';
  readonly firstName: string;
  readonly areaLabel: string;
  readonly overdueSince: string;
  readonly vehicleLine: string;
  readonly requestedByKind: 'member' | 'follower' | 'auto';
  readonly requestedAt: string;
  readonly closedAt: string | null;
  readonly myAnswer: {
    readonly saw: 'person' | 'vehicle' | 'neither';
    readonly at: string | null;
    readonly placeWords: string;
    readonly note: string;
    readonly answeredAt: string;
  } | null;
  readonly reported: boolean;
}

export interface NearbyAnswerInput {
  readonly saw: 'person' | 'vehicle' | 'neither';
  readonly at?: string | undefined;
  readonly spot?: { readonly lat: number; readonly lon: number } | undefined;
  readonly placeWords?: string | undefined;
  readonly note?: string | undefined;
}

/**
 * Staff view of a reported nearby ask: what its recipient was shown, who asked, and why it was reported. Never the trip,
 * the vehicle, a sighting or a coordinate.
 */
export interface ReportedNearbyAsk {
  readonly id: number;
  readonly status: NearbyReportStatus;
  readonly reason: string;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
  readonly resolvedByName: string | null;
  readonly reporter: ReportedMessagePerson | null;
  /** The overdue person it asked about. */
  readonly about: ReportedMessagePerson | null;
  /** Null for an automatic ask, a follower without an account, and a deleted account. */
  readonly requestedBy: ReportedMessagePerson | null;
  readonly requestedByKind: NearbyRequestedByKind;
  readonly areaLabel: string;
  readonly askedAt: string;
  readonly askStatus: NearbyAskStatus;
}

export interface NearbyAskReportResult {
  readonly askId: number;
  /** Null when this person had reported it before: a repeat saves nothing and emails nobody. */
  readonly reportId: number | null;
  /** Null with `reportId`. */
  readonly ownerEmail: {
    readonly askId: number;
    readonly nonce: string;
    readonly ownerEmail: string;
    readonly ownerName: string;
    readonly areaLabel: string;
    readonly reason: string;
  } | null;
}

export interface NearbyStore {
  preview(
    tripId: number,
    aboutId: string,
    requester:
      { readonly kind: 'member'; readonly userId: string } | { readonly kind: 'follower'; readonly followerId: number },
    opts: { readonly enabled: boolean; readonly now: Date },
  ): Promise<NearbyAskPreview>;
  create(
    tripId: number,
    aboutId: string,
    requester:
      { readonly kind: 'member'; readonly userId: string } | { readonly kind: 'follower'; readonly followerId: number },
    opts: { readonly enabled: boolean; readonly now: Date },
  ): Promise<CreatedNearbyAsk>;
  getForRecipient(askId: number, userId: string): Promise<NearbyAskView | null>;
  answer(
    askId: number,
    userId: string,
    input: NearbyAnswerInput,
    now: Date,
  ): Promise<{ readonly tripId: number; readonly eventId: number | null; readonly rev: number | null }>;
  report(askId: number, userId: string, reason: string, now: Date): Promise<NearbyAskReportResult>;
  /** Newest first, open ones before the rest. */
  listReports(status: NearbyReportStatus | 'all'): Promise<readonly ReportedNearbyAsk[]>;
  openReportCount(): Promise<number>;
  /** Marks a report as looked at. The ask itself goes on: only the person it is about stops it. */
  dismissReport(reportId: number, actor: AuditActor): Promise<ReportedNearbyAsk>;
  nonceOf(askId: number): Promise<string | null>;
  stop(
    askId: number,
    nonce: string,
    now: Date,
  ): Promise<{
    readonly askId: number;
    readonly stopped: boolean;
    readonly tripId: number;
    readonly rev: number | null;
  } | null>;
  /** Finds overdue members at `told_at + 21h` (24h total) who opted in and haven't been asked, and sends asks. */
  runDueAsks(now: Date, opts: { readonly enabled: boolean }): Promise<readonly CreatedNearbyAsk[]>;
}

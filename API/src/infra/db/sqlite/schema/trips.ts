/**
 * SQLite tables for trips, members, plans, plan people, and pin days (personal data, never audited).
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from '../auth-schema.js';
import { hunts } from './hunts.js';
import { publicLands } from './lands.js';
import { devices } from './social.js';

// ----- trips (domain/trips.ts) ------------------------------------------------

/**
 * A trip: dates, a name, and its people and plans in the tables below. Personal data, never audited. Every
 * write to a trip adds one to `rev` in the same transaction and stamps what it changed with it: `plan_rev` for
 * any change to people or plans, `info_rev` for the name and dates. Deleting the trip deletes everything of it.
 */
export const trips = sqliteTable(
  'trips',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** The maker (`trip_members.role = 'maker'`); passes on when they leave (`handOver`). */
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
    /** When every member was home safe (stage 2); null until then. */
    endedAt: text('ended_at'),
    rev: integer('rev').notNull().default(1),
    planRev: integer('plan_rev').notNull().default(1),
    infoRev: integer('info_rev').notNull().default(1),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('trips_owner_idx').on(t.ownerId, t.toDate)],
);

/** One row per person asked onto a trip: their role, answer, own dates and where they stay. */
export const tripMembers = sqliteTable(
  'trip_members',
  {
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['maker', 'editor', 'member'] }).notNull(),
    status: text('status', { enum: ['invited', 'going', 'declined', 'left'] }).notNull(),
    /** Who asked them (a user id; null for the maker, or once that person's account is gone). */
    invitedBy: text('invited_by'),
    note: text('note').notNull().default(''),
    /** Own dates; null = the trip's. */
    fromDate: text('from_date'),
    toDate: text('to_date'),
    stay: text('stay', { enum: ['camp', 'own', 'none'] })
      .notNull()
      .default('camp'),
    /** ISO timestamps. */
    invitedAt: text('invited_at').notNull(),
    joinedAt: text('joined_at'),
    /** When they expect to be home from the trip (ISO timestamp); null = not said. */
    homeBy: text('home_by'),
    /** For the others once this person is 3 hours overdue: their number, what they drive and its tag ('' = not given). */
    phone: text('phone').notNull().default(''),
    vehicle: text('vehicle').notNull().default(''),
    tag: text('tag').notNull().default(''),
    /** Newest trip `rev` this person has seen on the Messages tab (trips, stage 3). Never bumps `trips.rev`. */
    seenRev: integer('seen_rev').notNull().default(0),
    /** When this person's last live connection closed (ISO timestamp; used by stage 3 PR 2). */
    lastOnlineAt: text('last_online_at'),
    /** Silences message notifications for this trip; never silences overdue notices. */
    muted: integer('muted', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.userId] }), index('trip_members_user_idx').on(t.userId, t.status)],
);

/**
 * One row per plan: a hunt from the site (`hunt_id`, no spot) or a pin (a spot, no `hunt_id`). For everyone,
 * some of the trip (`trip_item_people`) or one person. A hunt's days are never copied: they are each person's
 * mark on it, inside their own dates. Deleting the hunt deletes its plan; `absorbHunts` moves it.
 */
export const tripItems = sqliteTable(
  'trip_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    addedBy: text('added_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    audience: text('audience', { enum: ['everyone', 'some', 'one'] }).notNull(),
    /** 'hunt', or a pin kind (`TRIP_PIN_KINDS`). */
    kind: text('kind').notNull(),
    huntId: integer('hunt_id').references(() => hunts.id, { onDelete: 'cascade' }),
    lat: real('lat'),
    lon: real('lon'),
    /** A general area's radius in metres; null for an exact spot. */
    radiusM: integer('radius_m'),
    name: text('name').notNull().default(''),
    note: text('note').notNull().default(''),
    /** The area the plan is in: a hunt's land, or the land under a pin when it was saved. */
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    /** The Georgia county under a pin (null outside Georgia). */
    county: text('county'),
    /** For some and one: who may see it (`TRIP_SEEN_BY`). */
    seenBy: text('seen_by', { enum: ['trip', 'followers', 'me'] })
      .notNull()
      .default('trip'),
    /** The trip's `rev` when this plan last changed. */
    rev: integer('rev').notNull(),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('trip_items_trip_idx').on(t.tripId),
    // A hunt is on a trip once for everyone, and once per person for some or one of them: a hunt someone keeps to
    // themselves never gets in another's way (a refusal would tell them it is there).
    uniqueIndex('trip_items_shared_hunt_idx')
      .on(t.tripId, t.huntId)
      .where(sql`${t.huntId} IS NOT NULL AND ${t.audience} = 'everyone'`),
    uniqueIndex('trip_items_own_hunt_idx')
      .on(t.tripId, t.huntId, t.addedBy)
      .where(sql`${t.huntId} IS NOT NULL AND ${t.audience} <> 'everyone'`),
    index('trip_items_hunt_id_idx').on(t.huntId),
    check(
      'trip_items_hunt_or_spot',
      sql`(${t.kind} = 'hunt' AND ${t.huntId} IS NOT NULL AND ${t.lat} IS NULL AND ${t.lon} IS NULL) OR (${t.kind} <> 'hunt' AND ${t.huntId} IS NULL AND ${t.lat} IS NOT NULL AND ${t.lon} IS NOT NULL)`,
    ),
  ],
);

/**
 * Who is on a plan for some or one (`on` true). On a plan for everyone, a member's answer: `on` false took
 * themselves off; on a hunt, `on` true said they are in.
 */
export const tripItemPeople = sqliteTable(
  'trip_item_people',
  {
    itemId: integer('item_id')
      .notNull()
      .references(() => tripItems.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    on: integer('on', { mode: 'boolean' }).notNull().default(true),
    /** ISO timestamp: the order people were put on it (a plan passes to the next one). */
    addedAt: text('added_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] }), index('trip_item_people_user_idx').on(t.userId)],
);

/** A pin's days, one row per range (merged with `normalizeDays`, as marks are); none = all of them. */
export const tripItemDays = sqliteTable(
  'trip_item_days',
  {
    itemId: integer('item_id')
      .notNull()
      .references(() => tripItems.id, { onDelete: 'cascade' }),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.fromDate] })],
);

// ----- following from home (domain/trip-followers.ts) ---------------------------

/**
 * One row per person following one member of a trip from home: by a private link (`label`, and maybe an `email`), or as a
 * friend on the site (`friend_id`). The link itself is never here: it is signed from the id and the nonce
 * (`domain/link-keys.ts`). Turning one off deletes its row, so the name and the address go at once; the rest go a week
 * after the trip ends (`clearOldTrips`).
 */
export const tripFollowers = sqliteTable(
  'trip_followers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    /** The member they follow. */
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    friendId: text('friend_id').references(() => user.id, { onDelete: 'cascade' }),
    /** What the member calls them ("Mom"); '' for a friend, who has a name. */
    label: text('label').notNull().default(''),
    /** Random: their link and their "stop these emails" hold only for this value. */
    nonce: text('nonce').notNull(),
    email: text('email'),
    /** ISO timestamps. */
    emailsStoppedAt: text('emails_stopped_at'),
    createdAt: text('created_at').notNull(),
    /** Null until they open the page: a mistyped address shows. */
    lastOpenedAt: text('last_opened_at'),
  },
  (t) => [
    index('trip_followers_user_idx').on(t.tripId, t.userId),
    index('trip_followers_member_idx').on(t.userId),
    index('trip_followers_friend_idx').on(t.friendId),
    uniqueIndex('trip_followers_friend_once_idx')
      .on(t.tripId, t.userId, t.friendId)
      .where(sql`${t.friendId} IS NOT NULL`),
  ],
);

// ----- check-ins (domain/trip-events.ts) ---------------------------------------

/**
 * A place as it was when someone named it: a plan of the trip, home, or words. The name, area and who may see it are
 * copies, so renaming or removing a pin doesn't rewrite the past. The trigger `trip_items_stay_hidden` (migration 0045) narrows who
 * may see it to what it was when a plan kept from the others goes.
 */
const placeColumns = {
  placeKind: text('place_kind', { enum: ['plan', 'home', 'words', 'spot'] }),
  itemId: integer('item_id').references(() => tripItems.id, { onDelete: 'set null' }),
  placeName: text('place_name'),
  /** The area it is in: all that someone who may not see the place is told. */
  placeArea: text('place_area'),
  placeSeenBy: text('place_seen_by', { enum: ['trip', 'followers', 'me'] })
    .notNull()
    .default('trip'),
  /** The user ids a plan for some or one was for; null when it was for everyone. */
  placePeople: text('place_people', { mode: 'json' }).$type<readonly string[]>(),
};

/**
 * The trip's log, one row per line: check-ins now, overdue steps and messages later. Someone's status is their latest
 * line by `at`, the time it was tapped, whenever it arrived. One taken back within the undo time keeps its row without
 * its content (`removed_at`), so open pages hear of it and sending it again can't bring it back.
 */
export const tripEvents = sqliteTable(
  'trip_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    /** Who it is about. */
    aboutId: text('about_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Who said it: usually the same person; null for the site, or once their account is gone. */
    byId: text('by_id').references(() => user.id, { onDelete: 'set null' }),
    /** Someone following from home said it (`by_id` is null then); `follower_id` is null once their link is off. */
    fromFollower: integer('from_follower', { mode: 'boolean' }).notNull().default(false),
    followerId: integer('follower_id').references(() => tripFollowers.id, { onDelete: 'set null' }),
    /**
     * `TRIP_EVENT_KINDS`: leaving, arrived, home, out ("Sam is OK"), not_going; the site's asked, overdue and told; and
     * phone_wrong, about someone's own phone.
     */
    kind: text('kind').notNull(),
    /** Said by their phone by itself (`domain/home-shortcut.ts`), without a tap. */
    byPhone: integer('by_phone', { mode: 'boolean' }).notNull().default(false),
    ...placeColumns,
    note: text('note').notNull().default(''),
    /** When they expect to be back (ISO timestamp); null = not said. */
    backBy: text('back_by'),
    /** When it was tapped, and when it arrived (ISO timestamps). */
    at: text('at').notNull(),
    createdAt: text('created_at').notNull(),
    /** The page's own id for it, so sending it twice adds nothing. */
    clientId: text('client_id'),
    /** The trip's `rev` when this row last changed. */
    rev: integer('rev').notNull(),
    removedAt: text('removed_at'),
  },
  (t) => [
    index('trip_events_trip_idx').on(t.tripId, t.rev),
    index('trip_events_about_idx').on(t.tripId, t.aboutId, t.at),
    // Removing a plan clears `item_id` here: found by this, not by reading the whole log.
    index('trip_events_item_idx').on(t.itemId),
    uniqueIndex('trip_events_client_idx')
      .on(t.byId, t.clientId)
      .where(sql`${t.clientId} IS NOT NULL`),
    uniqueIndex('trip_events_follower_idx')
      .on(t.followerId, t.clientId)
      .where(sql`${t.followerId} IS NOT NULL`),
  ],
);

/**
 * Photos attached to trip messages (trips, stage 3). `storage_key` is a random object key (`photos/<32-hex>`) and
 * never leaves the API. `uploaded_at` is null while the slot says "Photo on its way".
 */
export const tripPhotos = sqliteTable(
  'trip_photos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    eventId: integer('event_id')
      .notNull()
      .references(() => tripEvents.id, { onDelete: 'cascade' }),
    byId: text('by_id').references(() => user.id, { onDelete: 'set null' }),
    position: integer('position').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    alt: text('alt').notNull().default(''),
    bytes: integer('bytes'),
    thumbBytes: integer('thumb_bytes'),
    uploadedAt: text('uploaded_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('trip_photos_event_idx').on(t.eventId, t.position),
    index('trip_photos_trip_idx').on(t.tripId, t.uploadedAt),
    index('trip_photos_by_idx').on(t.byId),
  ],
);

/**
 * Pending storage deletions for removed photos. Deliberately has NO foreign key to `trips`, so deleting a trip,
 * message, account, or 90-day-old trip never cascades away the work to delete its files from S3 or disk.
 */
export const photoDeletes = sqliteTable(
  'photo_deletes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storageKey: text('storage_key').notNull().unique(),
    createdAt: text('created_at').notNull(),
    deliverAfter: text('deliver_after').notNull(),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [index('photo_deletes_deliver_idx').on(t.deliverAfter)],
);

/**
 * Where a phone was at a check-in, saved for a search. A table of its own, so no query for the log can pick it up by
 * mistake: only `loadSearches` (`trip-due.ts`) reads it, for someone 3 hours overdue. Deleted an hour after everyone is
 * home safe (`services/trips/due-timer.ts`).
 */
export const tripPhonePlaces = sqliteTable('trip_phone_places', {
  eventId: integer('event_id')
    .primaryKey()
    .references(() => tripEvents.id, { onDelete: 'cascade' }),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  accuracyM: integer('accuracy_m'),
  /** The Georgia county it is in, to name to 911; null outside Georgia. */
  county: text('county'),
  /** When the phone had it (ISO timestamp). */
  at: text('at').notNull(),
});

/**
 * Where each member's vehicle is: their latest row. The one before it is kept, so that taking a check-in back (which
 * deletes its row) puts the vehicle back where it was.
 */
export const tripVehicles = sqliteTable(
  'trip_vehicles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The check-in that said so; null for a vehicle put on the map. */
    eventId: integer('event_id').references(() => tripEvents.id, { onDelete: 'cascade' }),
    ...placeColumns,
    /** Its exact spot, when there is one (never for a general area). */
    lat: real('lat'),
    lon: real('lon'),
    note: text('note').notNull().default(''),
    /** ISO timestamp. */
    since: text('since').notNull(),
  },
  (t) => [
    index('trip_vehicles_user_idx').on(t.tripId, t.userId, t.since),
    index('trip_vehicles_event_idx').on(t.eventId),
    index('trip_vehicles_item_idx').on(t.itemId),
  ],
);

// ----- late notices (domain/trip-due.ts, domain/trip-notices.ts) ----------------

/** An alarm as it was before a tap ended it: Undo puts it back. */
export interface DueBefore {
  readonly what: 'back' | 'home';
  readonly at: string;
  readonly setAt: string;
  readonly step: 1 | 2 | 3;
  readonly nextAt: string | null;
  readonly nonce: string;
  readonly askedAt: string | null;
  readonly overdueAt: string | null;
  readonly toldAt: string | null;
}

/**
 * The time being watched for someone on a trip: one row a person, so nobody is in two countdowns at once. The row stays
 * with `due_at` null while nothing is watched. The timer (`services/trips/due-timer.ts`) takes the rows whose `next_at`
 * has passed.
 */
export const tripDue = sqliteTable(
  'trip_due',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    what: text('what', { enum: ['back', 'home'] }).notNull(),
    /** ISO timestamps, as are the rest. */
    dueAt: text('due_at'),
    setAt: text('set_at').notNull(),
    /** `DUE_STEP`: 0 waiting, 1 asked, 2 overdue, 3 the others are told. */
    step: integer('step').$type<0 | 1 | 2 | 3>().notNull().default(0),
    nextAt: text('next_at'),
    /** Random for each time watched: the question's email link holds only for this one (`domain/link-keys.ts`). */
    nonce: text('nonce').notNull(),
    askedAt: text('asked_at'),
    overdueAt: text('overdue_at'),
    toldAt: text('told_at'),
    /** Steps that failed in a row (`retryAt`). */
    failures: integer('failures').notNull().default(0),
    before: text('before', { mode: 'json' }).$type<DueBefore>(),
  },
  (t) => [
    uniqueIndex('trip_due_person_idx').on(t.tripId, t.userId),
    index('trip_due_next_idx')
      .on(t.nextAt)
      .where(sql`${t.nextAt} IS NOT NULL`),
  ],
);

/**
 * Notices to send, each written in the transaction that caused it. No address and no words in it: both are looked up as it
 * goes out. `key` is one per event, person and channel (for a phone, one per phone), so nothing is sent twice.
 */
export const outbox = sqliteTable(
  'outbox',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    key: text('key').notNull(),
    /** `NOTICE_CHANNELS`, and `NOTICE_KINDS`. */
    channel: text('channel').notNull(),
    kind: text('kind').notNull(),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    aboutId: text('about_id').references(() => user.id, { onDelete: 'cascade' }),
    /** The member it goes to, or the one whose follower (`follower_id`) it goes to. */
    toId: text('to_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    followerId: integer('follower_id').references(() => tripFollowers.id, { onDelete: 'cascade' }),
    /** The phone a push goes to; null for an email, and once that phone is gone. */
    deviceId: integer('device_id').references(() => devices.id, { onDelete: 'set null' }),
    eventId: integer('event_id').references(() => tripEvents.id, { onDelete: 'cascade' }),
    nonce: text('nonce'),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    /** Not before this: a notice a tap caused waits until the tap can't be undone. Null once it is done with. */
    deliverAfter: text('deliver_after'),
    attempts: integer('attempts').notNull().default(0),
    /** How it ended: sent, dropped (no longer true) or failed. */
    outcome: text('outcome', { enum: ['sent', 'dropped', 'failed'] }),
  },
  (t) => [
    uniqueIndex('outbox_key_idx').on(t.key),
    index('outbox_deliver_idx')
      .on(t.deliverAfter)
      .where(sql`${t.deliverAfter} IS NOT NULL`),
    index('outbox_trip_idx').on(t.tripId, t.nonce),
    index('outbox_about_idx').on(t.aboutId),
    index('outbox_to_idx').on(t.toId),
    index('outbox_follower_idx').on(t.followerId),
    index('outbox_device_idx').on(t.deviceId),
    index('outbox_event_idx').on(t.eventId),
  ],
);

/**
 * Reports of trip messages for staff review (trips, stage 3). Staff queries read only the reported message and its
 * attached photos, never the trip's name, plans, check-ins, other messages, or members.
 */
export const tripMessageReports = sqliteTable(
  'trip_message_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    eventId: integer('event_id')
      .notNull()
      .references(() => tripEvents.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id').references(() => user.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    status: text('status', { enum: ['open', 'removed', 'dismissed'] })
      .notNull()
      .default('open'),
    createdAt: text('created_at').notNull(),
    resolvedAt: text('resolved_at'),
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('trip_message_reports_open_idx')
      .on(t.eventId, t.reporterId)
      .where(sql`${t.status} = 'open' AND ${t.reporterId} IS NOT NULL`),
    index('trip_message_reports_status_idx').on(t.status, t.createdAt),
    index('trip_message_reports_event_idx').on(t.eventId),
    index('trip_message_reports_trip_idx').on(t.tripId),
    index('trip_message_reports_reporter_idx').on(t.reporterId),
    index('trip_message_reports_resolver_idx').on(t.resolvedBy),
  ],
);

// ----- asking other groups nearby (domain/nearby.ts) ----------------------------

/**
 * A "Have you seen Sam?" ask sent to opted-in nearby groups/hunters (trips, stage 4). Personal data, never audited.
 */
export const nearbyAsks = sqliteTable(
  'nearby_asks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    aboutId: text('about_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    dueNonce: text('due_nonce').notNull(),
    nonce: text('nonce').notNull(),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    requestedByKind: text('requested_by_kind', { enum: ['member', 'follower', 'auto'] }).notNull(),
    status: text('status', { enum: ['open', 'cleared', 'stopped'] })
      .notNull()
      .default('open'),
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    areaName: text('area_name').notNull(),
    refLat: real('ref_lat').notNull(),
    refLon: real('ref_lon').notNull(),
    overdueSince: text('overdue_since').notNull(),
    lastHeardAt: text('last_heard_at'),
    vehicleSummary: text('vehicle_summary').notNull().default(''),
    otherGroupsCount: integer('other_groups_count').notNull().default(0),
    huntersCount: integer('hunters_count').notNull().default(0),
    createdAt: text('created_at').notNull(),
    closedAt: text('closed_at'),
  },
  (t) => [
    index('nearby_asks_trip_about_idx').on(t.tripId, t.aboutId, t.createdAt),
    index('nearby_asks_about_created_idx').on(t.aboutId, t.createdAt),
    index('nearby_asks_due_idx').on(t.tripId, t.aboutId, t.dueNonce),
    uniqueIndex('nearby_asks_nonce_idx').on(t.nonce),
    index('nearby_asks_land_idx').on(t.publicLandId),
    index('nearby_asks_requested_by_idx').on(t.requestedBy),
  ],
);

/** The exact recipients who received a `nearby_ask` so the all-clear reaches the same list. */
export const nearbyRecipients = sqliteTable(
  'nearby_recipients',
  {
    askId: integer('ask_id')
      .notNull()
      .references(() => nearbyAsks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['trip', 'hunt'] }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.askId, t.userId] }),
    index('nearby_recipients_user_created_idx').on(t.userId, t.createdAt),
  ],
);

/** Responses from asked nearby hunters ("saw Sam", "saw the vehicle", or "neither"). */
export const nearbyAnswers = sqliteTable(
  'nearby_answers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    askId: integer('ask_id')
      .notNull()
      .references(() => nearbyAsks.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    responderFirstName: text('responder_first_name').notNull(),
    saw: text('saw', { enum: ['person', 'vehicle', 'neither'] }).notNull(),
    at: text('at').notNull(),
    lat: real('lat'),
    lon: real('lon'),
    placeWords: text('place_words').notNull().default(''),
    note: text('note').notNull().default(''),
    eventId: integer('event_id').references(() => tripEvents.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('nearby_answers_ask_user_idx')
      .on(t.askId, t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
    index('nearby_answers_ask_idx').on(t.askId, t.createdAt),
    index('nearby_answers_user_idx').on(t.userId),
    index('nearby_answers_event_idx').on(t.eventId),
  ],
);

/**
 * Reports of a nearby ask by someone who received it, for staff review. One per person and ask: only the first emails the
 * person it is about. Goes with the ask, 90 days after its trip ends.
 */
export const nearbyAskReports = sqliteTable(
  'nearby_ask_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    askId: integer('ask_id')
      .notNull()
      .references(() => nearbyAsks.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    status: text('status', { enum: ['open', 'dismissed'] })
      .notNull()
      .default('open'),
    createdAt: text('created_at').notNull(),
    resolvedAt: text('resolved_at'),
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('nearby_ask_reports_ask_user_idx')
      .on(t.askId, t.userId)
      .where(sql`${t.userId} IS NOT NULL`),
    index('nearby_ask_reports_status_idx').on(t.status, t.createdAt),
    index('nearby_ask_reports_user_idx').on(t.userId),
    index('nearby_ask_reports_resolver_idx').on(t.resolvedBy),
  ],
);

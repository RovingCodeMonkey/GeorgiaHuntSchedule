/**
 * SQLite tables for personal marks, settings, saved searches, free days, friends, hunt invites, and persistent limits.
 */
import { sql } from 'drizzle-orm';
import { foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { session, user } from '../auth-schema.js';
import { hunts } from './hunts.js';

/**
 * A user's own marks on hunts ("interested", "going", or "ignored"; one per hunt). Personal data, not audited.
 * Keyed by hunt id, which re-imports keep; a re-import that merges hunts moves marks first
 * (`absorbHunts`). Deleting the user or the hunt deletes the mark.
 */
export const huntMarks = sqliteTable(
  'hunt_marks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['interested', 'going', 'ignored'] }).notNull(),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.huntId] }), index('hunt_marks_hunt_idx').on(t.huntId)],
);

/**
 * The days a mark covers, one row per range (merged, inside the hunt's dates when written); a mark without rows
 * covers the whole hunt. Read through `fitDays`: ranges a later date change put outside the hunt are left out.
 * Deleting the mark deletes them.
 */
export const huntMarkDays = sqliteTable(
  'hunt_mark_days',
  {
    userId: text('user_id').notNull(),
    huntId: integer('hunt_id').notNull(),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.huntId, t.fromDate] }),
    foreignKey({ columns: [t.userId, t.huntId], foreignColumns: [huntMarks.userId, huntMarks.huntId] }).onDelete(
      'cascade',
    ),
  ],
);

/** Per-user settings kept on the account (one row once the user changes one). */
export const userSettings = sqliteTable(
  'user_settings',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /**
     * The "My marks" choice: a JSON array of `MarkView`s ('none' = unmarked hunts), in `MARK_VIEWS`
     * order; null = `DEFAULT_SHOW_MARKS` (everything but Ignored hunts).
     */
    showMarks: text('show_marks'),
    /** E.164, unverified: only for exact-match friend search, so not unique. */
    phone: text('phone'),
    /** Others may find this user by part of their name. */
    findableByName: integer('findable_by_name', { mode: 'boolean' }).notNull().default(false),
    /** Friends see this user's marks. */
    shareMarks: integer('share_marks', { mode: 'boolean' }).notNull().default(true),
    /** Email about friend requests, invites and trips' check-ins (never the ones about someone overdue). */
    emailNotices: integer('email_notices', { mode: 'boolean' }).notNull().default(true),
    /** Remember the user's last search (`saved_searches`); off also forgets it. */
    rememberSearch: integer('remember_search', { mode: 'boolean' }).notNull().default(true),
    /** The number, vehicle and tag they gave on their last trip: a new one starts from these. Never used for friend search. */
    tripContact: text('trip_contact', { mode: 'json' }).$type<{ phone: string; vehicle: string; tag: string }>(),
    /** Their phones (`devices`) hear of check-ins on their trips. */
    pushCheckIns: integer('push_check_ins', { mode: 'boolean' }).notNull().default(true),
    /** Explicit opt-in: let their group or the site ask other opted-in groups nearby if they are overdue. */
    allowNearbyAsks: integer('allow_nearby_asks', { mode: 'boolean' }).notNull().default(false),
    /** Explicit opt-in: receive "Have you seen ...?" alerts about overdue hunters nearby. */
    receiveNearbyAsks: integer('receive_nearby_asks', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('user_settings_phone_idx').on(t.phone)],
);

/**
 * The phones and computers that get a user's notifications (`domain/push.ts`), each belonging to the sign-in that turned it
 * on: signing out there, or being signed out from elsewhere, deletes it. Personal data, never audited; `endpoint` and the
 * keys are as good as a way to write to that phone, so they are never logged and never leave the API.
 */
export const devices = sqliteTable(
  'devices',
  {
    /** Never used again (autoincrement): the outbox's keys name it. */
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => session.id, { onDelete: 'cascade' }),
    /** `DEVICE_KINDS`: which sender it takes. */
    kind: text('kind', { enum: ['browser'] }).notNull(),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('devices_user_idx').on(t.userId),
    uniqueIndex('devices_session_idx').on(t.sessionId),
    uniqueIndex('devices_endpoint_idx').on(t.endpoint),
  ],
);

/**
 * The key a user's phone calls the site with when it gets home (`domain/home-shortcut.ts`), one a user. Only its hash is
 * here: the key marks its owner home safe and does nothing else. Personal data, never audited.
 */
export const homeShortcuts = sqliteTable(
  'home_shortcuts',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** SHA-256, in hex. */
    tokenHash: text('token_hash').notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    lastUsedAt: text('last_used_at'),
  },
  (t) => [uniqueIndex('home_shortcuts_token_idx').on(t.tokenHash)],
);

/**
 * The last search a user made on a page, as that page's URL search params (JSON, `SavedSearchSchema`).
 * Personal, not audited; deleting the user deletes the rows.
 */
export const savedSearches = sqliteTable(
  'saved_searches',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Which page (`SAVED_SEARCH_PAGES`): only 'search' for now. */
    page: text('page', { enum: ['search'] }).notNull(),
    /** JSON object of the page's URL search params. */
    search: text('search').notNull(),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.page] })],
);

/**
 * The days a user can hunt (the calendar's Availability tab): one row per run of days, merged
 * (`domain/free-days.ts`), never before today. Personal, not audited, shared with no one; deleting
 * the user deletes the rows.
 */
export const freeDays = sqliteTable(
  'free_days',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** ISO date, inclusive. */
    fromDate: text('from_date').notNull(),
    /** ISO date, inclusive. */
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.fromDate] })],
);

/**
 * One row per pair of users (`user_a` < `user_b`): a pending request (from `requested_by`), a
 * friendship, or a declined request kept for the cool-down. Personal data, not audited; deleting
 * either user deletes the row.
 */
export const friendships = sqliteTable(
  'friendships',
  {
    userA: text('user_a')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by').notNull(),
    status: text('status', { enum: ['pending', 'accepted', 'declined'] }).notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userA, t.userB] }),
    index('friendships_user_b_idx').on(t.userB),
    index('friendships_requested_status_idx').on(t.requestedBy, t.status),
  ],
);

/**
 * A user going on a hunt invites a friend to it, for some or all of their days (`hunt_invite_days`; none: the
 * whole hunt). At most one pending invite per hunt, sender and recipient. Personal data, not audited;
 * deleting the hunt or either user deletes it, and `absorbHunts` moves it.
 */
export const huntInvites = sqliteTable(
  'hunt_invites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    fromUserId: text('from_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    toUserId: text('to_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    note: text('note').notNull().default(''),
    status: text('status', { enum: ['pending', 'accepted', 'declined'] }).notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    respondedAt: text('responded_at'),
  },
  (t) => [
    uniqueIndex('hunt_invites_pending_idx')
      .on(t.huntId, t.fromUserId, t.toUserId)
      .where(sql`${t.status} = 'pending'`),
    index('hunt_invites_to_idx').on(t.toUserId, t.status),
    index('hunt_invites_from_idx').on(t.fromUserId),
  ],
);

/** The days an invite covers, one row per range (as `hunt_mark_days`); deleting the invite deletes them. */
export const huntInviteDays = sqliteTable(
  'hunt_invite_days',
  {
    inviteId: integer('invite_id')
      .notNull()
      .references(() => huntInvites.id, { onDelete: 'cascade' }),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.inviteId, t.fromDate] })],
);

/**
 * One counted request for a limit whose window is an hour or more, so the count survives a
 * restart or a deploy. `key` names the limit and who is counted; rows leave as their window passes.
 */
export const limitHits = sqliteTable(
  'limit_hits',
  {
    key: text('key').notNull(),
    /** Epoch milliseconds. */
    at: integer('at').notNull(),
  },
  (t) => [index('limit_hits_key_at_idx').on(t.key, t.at), index('limit_hits_at_idx').on(t.at)],
);

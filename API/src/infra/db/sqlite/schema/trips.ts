/**
 * SQLite tables for trips, members, plans, plan people, and pin days (personal data, never audited).
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from '../auth-schema.js';
import { hunts } from './hunts.js';
import { publicLands } from './lands.js';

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
    uniqueIndex('trip_items_hunt_idx')
      .on(t.tripId, t.huntId)
      .where(sql`${t.huntId} IS NOT NULL`),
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

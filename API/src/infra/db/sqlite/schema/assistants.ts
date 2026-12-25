/**
 * SQLite tables for AI assistant usage tracking, undoable mark change snapshots,
 * and one-time plan-card approval tokens.
 *
 * Personal data: not audited, deleted with the user via FK cascade.
 */
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from '../auth-schema.js';

/**
 * Tracks when a linked assistant last called `/mcp` for a user.
 * Composite PK `(user_id, client_id)`.
 */
export const assistantUsage = sqliteTable(
  'assistant_usage',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    /** ISO timestamp. */
    lastUsedAt: text('last_used_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.clientId] })],
);

/**
 * Snapshot of mark changes made through an approved plan card (`add_hunts` / `change_hunts`),
 * kept for 90 days so the hunter can undo them from the card or Account page.
 */
export const assistantChanges = sqliteTable(
  'assistant_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
    /** ISO timestamp when undone; null while still active. */
    undoneAt: text('undone_at'),
    summary: text('summary').notNull(),
    beforeJson: text('before_json').notNull(),
    afterJson: text('after_json').notNull(),
  },
  (t) => [
    index('assistant_changes_user_created_idx').on(t.userId, t.createdAt),
    index('assistant_changes_created_idx').on(t.createdAt),
  ],
);

/**
 * Single-use, 15-minute approval token issued by `show_plan_card` and atomically consumed by
 * `add_hunts` or `change_hunts`. Bound to `(user_id, client_id, action, payload_hash)`.
 */
export const assistantApprovalTokens = sqliteTable(
  'assistant_approval_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    action: text('action', { enum: ['add', 'change'] }).notNull(),
    payloadHash: text('payload_hash').notNull(),
    allowedItemsJson: text('allowed_items_json').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    index('assistant_approval_tokens_expires_at_idx').on(t.expiresAt),
    index('assistant_approval_tokens_user_client_idx').on(t.userId, t.clientId),
  ],
);

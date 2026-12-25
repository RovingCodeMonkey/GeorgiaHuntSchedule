import { and, count, desc, eq, inArray, lt, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { ADMIN_AREA, DEFAULT_ROLE, hasPermission } from '../../../domain/permissions.js';
import {
  DELETED_USER,
  LEGACY_AUDIT_ENTITIES,
  type AuditEntry,
  type AuditEntryInput,
  type AuditQuery,
  type AuditStore,
} from '../../../domain/stores.js';
import { user } from './auth-schema.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { auditLog } from './schema.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;

export class SqliteAuditStore implements AuditStore {
  constructor(private readonly db: SqliteDb) {}

  record(entry: AuditEntryInput): Promise<void> {
    return settle(() => {
      recordAuditTx(this.db, entry);
    });
  }

  recordDeletedUser(entry: AuditEntryInput & { readonly entityId: string }): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        recordAuditTx(tx, entry);
        if (!staffIds(tx, entry.entityId).has(entry.entityId)) forgetUserTx(tx, entry.entityId);
      });
    });
  }

  deleteOldSignIns(before: Date): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const old = and(eq(auditLog.action, SIGN_IN), lt(auditLog.at, before.toISOString()));
        return tx
          .delete(auditLog)
          .where(and(old, notInArray(auditLog.entityId, [...staffIds(tx)])))
          .run().changes;
      }),
    );
  }

  list(query: AuditQuery = {}): Promise<{ total: number; entries: AuditEntry[] }> {
    return settle(() => {
      const conditions: SQL[] = [];
      if (query.entity !== undefined) conditions.push(inArray(auditLog.entity, spellingsOf(query.entity)));
      if (query.entityId !== undefined) conditions.push(eq(auditLog.entityId, query.entityId));
      if (query.actorUserId !== undefined) conditions.push(eq(auditLog.actorUserId, query.actorUserId));
      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const total = this.db.select({ n: count() }).from(auditLog).where(where).get()?.n ?? 0;
      const rows = this.db
        .select()
        .from(auditLog)
        .where(where)
        .orderBy(desc(auditLog.id))
        .limit(Math.min(query.limit ?? DEFAULT_LIMIT, MAX_LIMIT))
        .offset(query.offset ?? 0)
        .all();
      return {
        total,
        entries: rows.map((r) => ({
          id: r.id,
          at: r.at,
          actorUserId: r.actorUserId,
          actorLabel: r.actorLabel,
          action: r.action,
          entity: LEGACY_AUDIT_ENTITIES[r.entity] ?? r.entity,
          entityId: r.entityId,
          before: parseJson(r.beforeJson),
          after: parseJson(r.afterJson),
          requestId: r.requestId,
        })),
      };
    });
  }
}

/**
 * Writes one entry. Takes a transaction so admin writes can record their audit entry
 * atomically with the change itself.
 */
export function recordAuditTx(tx: SqliteDb | SqliteTx, entry: AuditEntryInput): void {
  tx.insert(auditLog)
    .values({
      at: new Date().toISOString(),
      actorUserId: entry.actor.userId,
      actorLabel: entry.actor.label,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      beforeJson: entry.before === undefined ? null : JSON.stringify(entry.before),
      afterJson: entry.after === undefined ? null : JSON.stringify(entry.after),
      requestId: entry.actor.requestId,
    })
    .run();
}

const SIGN_IN = 'user.sign-in';

/**
 * Who is staff, or was when an entry was written: by the account, and by the roles in the entries about it (a deleted
 * account has only those). Only for `userId` when given.
 */
function staffIds(tx: SqliteTx, userId?: string): Set<string> {
  const roleIn = (key: string): SQL<string | null> => sql`json_extract(${auditLog.afterJson}, ${`$.${key}`})`;
  const [role, from, to] = [roleIn('role'), roleIn('from'), roleIn('to')];
  const other = (value: SQL<string | null>): SQL => sql`${value} <> ${DEFAULT_ROLE}`;
  const rows = [
    ...tx
      .select({ id: user.id, role: user.role, from: sql<null>`null`, to: sql<null>`null` })
      .from(user)
      .where(and(sql`${user.role} <> ${DEFAULT_ROLE}`, userId === undefined ? undefined : eq(user.id, userId)))
      .all(),
    ...tx
      .selectDistinct({ id: auditLog.entityId, role, from, to })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entity, 'user'),
          // Most entries are sign-ins, which hold no role.
          ne(auditLog.action, SIGN_IN),
          userId === undefined ? undefined : eq(auditLog.entityId, userId),
          or(other(role), other(from), other(to)),
        ),
      )
      .all(),
  ];
  const staff = rows.filter((r) => [r.role, r.from, r.to].some((v) => v !== null && hasPermission(v, ADMIN_AREA)));
  return new Set(staff.flatMap((r) => (r.id === null ? [] : [r.id])));
}

/** What an entry about an account may hold of its person. `banReason` and `reason` can be words staff typed. */
const PERSONAL_KEYS = new Set(['email', 'name', 'banReason', 'reason']);

function forgetUserTx(tx: SqliteTx, userId: string): void {
  tx.update(auditLog).set({ actorLabel: DELETED_USER }).where(eq(auditLog.actorUserId, userId)).run();
  const about = tx
    .select({ id: auditLog.id, action: auditLog.action, before: auditLog.beforeJson, after: auditLog.afterJson })
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, userId)))
    .all();
  for (const { id, action, before, after } of about) {
    const [beforeJson, afterJson] = [withoutPerson(before, action), withoutPerson(after, action)];
    if (beforeJson === before && afterJson === after) continue;
    tx.update(auditLog).set({ beforeJson, afterJson }).where(eq(auditLog.id, id)).run();
  }
}

function withoutPerson(json: string | null, action: string): string | null {
  const value = parseJson(json);
  if (typeof value !== 'object' || value === null) return json;
  return JSON.stringify(value, (key, held: unknown) => {
    // A deletion's reason is the site's own word ("unverified").
    if (!PERSONAL_KEYS.has(key) || (key === 'reason' && action === 'user.delete')) return held;
    return held === null ? null : DELETED_USER;
  });
}

/** Every stored spelling of an entity, given either its current name or an old one. */
function spellingsOf(entity: string): string[] {
  const current = LEGACY_AUDIT_ENTITIES[entity] ?? entity;
  return [current, ...Object.keys(LEGACY_AUDIT_ENTITIES).filter((old) => LEGACY_AUDIT_ENTITIES[old] === current)];
}

function parseJson(text: string | null): unknown {
  return text === null ? null : (JSON.parse(text) as unknown);
}

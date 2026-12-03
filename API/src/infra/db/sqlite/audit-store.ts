import { and, count, desc, eq, type SQL } from 'drizzle-orm';
import type { AuditEntry, AuditEntryInput, AuditQuery, AuditStore } from '../../../domain/stores.js';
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

  list(query: AuditQuery = {}): Promise<{ total: number; entries: AuditEntry[] }> {
    return settle(() => {
      const conditions: SQL[] = [];
      if (query.entity !== undefined) conditions.push(eq(auditLog.entity, query.entity));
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
          entity: r.entity,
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

function parseJson(text: string | null): unknown {
  return text === null ? null : (JSON.parse(text) as unknown);
}

import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ProbeState, SourceCheck } from '../../../domain/data-checks.js';
import { isSourceKey } from '../../../domain/data-sources.js';
import type { SourceCheckStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { sourceChecks } from './schema.js';

type CheckRow = typeof sourceChecks.$inferSelect;

const ProbesSchema = z.record(
  z.string(),
  z.object({
    etag: z.string().nullable(),
    lastModified: z.string().nullable(),
    dataLastEdit: z.number().nullable(),
    contentSha256: z.string().nullable(),
  }),
);

/** `source_checks`: one row per source, replaced on every check. */
export class SqliteSourceCheckStore implements SourceCheckStore {
  constructor(private readonly db: SqliteDb) {}

  get(sourceKey: SourceCheck['sourceKey']): Promise<SourceCheck | null> {
    return settle(() => {
      const row = this.db.select().from(sourceChecks).where(eq(sourceChecks.sourceKey, sourceKey)).get();
      return row ? toCheck(row) : null;
    });
  }

  list(): Promise<SourceCheck[]> {
    return settle(() =>
      this.db
        .select()
        .from(sourceChecks)
        .orderBy(asc(sourceChecks.sourceKey))
        .all()
        .flatMap((row) => {
          const check = toCheck(row);
          return check ? [check] : [];
        }),
    );
  }

  save(check: SourceCheck): Promise<void> {
    return settle(() => {
      const values = {
        probesJson: JSON.stringify(check.probes),
        checkedAt: check.checkedAt,
        changedAt: check.changedAt,
        lastOkAt: check.lastOkAt,
        failures: check.failures,
        lastError: check.lastError,
        note: check.note,
        nextCheckAt: check.nextCheckAt,
      };
      this.db
        .insert(sourceChecks)
        .values({ sourceKey: check.sourceKey, ...values })
        .onConflictDoUpdate({ target: sourceChecks.sourceKey, set: values })
        .run();
    });
  }
}

/** A row of a source this build no longer has is left out. */
function toCheck(row: CheckRow): SourceCheck | null {
  if (!isSourceKey(row.sourceKey)) return null;
  const parsed = ProbesSchema.safeParse(JSON.parse(row.probesJson));
  const probes: Record<string, ProbeState> = parsed.success ? parsed.data : {};
  return {
    sourceKey: row.sourceKey,
    probes,
    checkedAt: row.checkedAt,
    changedAt: row.changedAt,
    lastOkAt: row.lastOkAt,
    failures: row.failures,
    lastError: row.lastError,
    note: row.note,
    nextCheckAt: row.nextCheckAt,
  };
}

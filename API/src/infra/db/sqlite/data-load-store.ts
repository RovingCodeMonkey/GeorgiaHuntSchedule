import { ClashChoicesSchema, openClashes, type ClashChoices } from '../../../domain/antlers.js';
import { and, desc, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import {
  isSourceKey,
  type DataLoadSummary,
  type LoadOrigin,
  type LoadPreview,
  type LoadStatus,
  type NewDataLoad,
  type SourceKey,
  type StoredDataLoad,
} from '../../../domain/data-sources.js';
import { ConflictError, NotFoundError } from '../../../domain/errors.js';
import type { AuditActor, DataLoadStore } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { dataLoads } from './schema.js';

type LoadRow = typeof dataLoads.$inferSelect;

/** Origins that start-up writes on its own: not audited (nobody did anything). */
const QUIET_ORIGINS: ReadonlySet<LoadOrigin> = new Set(['seed']);

export class SqliteDataLoadStore implements DataLoadStore {
  constructor(private readonly db: SqliteDb) {}

  create(load: NewDataLoad, actor: AuditActor): Promise<StoredDataLoad> {
    return settle(() =>
      this.db.transaction((tx) => {
        const now = new Date().toISOString();
        if (load.status === 'applied') supersede(tx, load.sourceKey, load.seasonStartYear);
        const row = tx
          .insert(dataLoads)
          .values({
            sourceKey: load.sourceKey,
            seasonStartYear: load.seasonStartYear,
            origin: load.origin,
            status: load.status,
            baseLoadId: load.baseLoadId,
            sourceUrl: load.sourceUrl,
            fileName: load.fileName,
            fileSha256: load.fileSha256,
            inputSha256: load.inputSha256,
            archiveKeysJson: JSON.stringify(load.archiveKeys),
            inputJson: JSON.stringify(load.input),
            previewJson: JSON.stringify(load.preview),
            createdAt: now,
            createdBy: actor.userId,
            createdByLabel: actor.label,
            appliedAt: load.status === 'applied' ? now : null,
            appliedBy: load.status === 'applied' ? actor.userId : null,
            appliedByLabel: load.status === 'applied' ? actor.label : null,
            restoredFrom: load.restoredFrom,
          })
          .returning()
          .get();
        if (!QUIET_ORIGINS.has(load.origin)) {
          recordAuditTx(tx, {
            actor,
            action: 'data.stage',
            entity: 'data_load',
            entityId: String(row.id),
            after: auditOf(row, load.preview),
          });
        }
        return toStored(row);
      }),
    );
  }

  get(id: number): Promise<StoredDataLoad | null> {
    return settle(() => {
      const row = this.db.select().from(dataLoads).where(eq(dataLoads.id, id)).get();
      return row ? toStored(row) : null;
    });
  }

  list(
    sourceKey: SourceKey,
    options: { readonly season?: number; readonly limit: number },
  ): Promise<DataLoadSummary[]> {
    return settle(() =>
      this.db
        .select()
        .from(dataLoads)
        .where(
          and(
            eq(dataLoads.sourceKey, sourceKey),
            options.season === undefined ? undefined : eq(dataLoads.seasonStartYear, options.season),
          ),
        )
        .orderBy(desc(dataLoads.id))
        .limit(options.limit)
        .all()
        .map(toSummary),
    );
  }

  current(sourceKey: SourceKey, season: number | null): Promise<StoredDataLoad | null> {
    return settle(() => {
      const row = currentRow(this.db, sourceKey, season);
      return row ? toStored(row) : null;
    });
  }

  overview(): Promise<{
    readonly lastApplied: ReadonlyMap<SourceKey, DataLoadSummary>;
    readonly staged: ReadonlyMap<SourceKey, number>;
  }> {
    return settle(() => {
      const lastApplied = new Map<SourceKey, DataLoadSummary>();
      const latest = this.db
        .select()
        .from(dataLoads)
        .where(
          inArray(
            dataLoads.id,
            this.db
              .select({ id: sql<number>`max(${dataLoads.id})` })
              .from(dataLoads)
              .where(eq(dataLoads.status, 'applied'))
              .groupBy(dataLoads.sourceKey),
          ),
        )
        .all();
      for (const row of latest) {
        if (isSourceKey(row.sourceKey)) lastApplied.set(row.sourceKey, toSummary(row));
      }
      const staged = new Map<SourceKey, number>();
      const counts = this.db
        .select({ sourceKey: dataLoads.sourceKey, n: sql<number>`count(*)` })
        .from(dataLoads)
        .where(eq(dataLoads.status, 'staged'))
        .groupBy(dataLoads.sourceKey)
        .all();
      for (const { sourceKey, n } of counts) if (isSourceKey(sourceKey)) staged.set(sourceKey, n);
      return { lastApplied, staged };
    });
  }

  hasInput(sourceKey: SourceKey, season: number | null, inputSha256: string): Promise<boolean> {
    return settle(
      () =>
        this.db
          .select({ id: dataLoads.id })
          .from(dataLoads)
          .where(and(eq(dataLoads.sourceKey, sourceKey), seasonIs(season), eq(dataLoads.inputSha256, inputSha256)))
          .limit(1)
          .get() !== undefined,
    );
  }

  updatePreview(id: number, preview: LoadPreview, baseLoadId: number | null): Promise<StoredDataLoad> {
    return settle(() =>
      this.db.transaction((tx) => {
        stagedRow(tx, id);
        const row = tx
          .update(dataLoads)
          .set({ previewJson: JSON.stringify(preview), baseLoadId })
          .where(eq(dataLoads.id, id))
          .returning()
          .get();
        return toStored(row);
      }),
    );
  }

  saveChoices(id: number, choices: ClashChoices): Promise<StoredDataLoad> {
    return settle(() =>
      this.db.transaction((tx) => {
        const staged = stagedRow(tx, id);
        const merged = { ...parseChoices(staged.choicesJson), ...ClashChoicesSchema.parse(choices) };
        const row = tx
          .update(dataLoads)
          .set({ choicesJson: JSON.stringify(merged) })
          .where(eq(dataLoads.id, id))
          .returning()
          .get();
        return toStored(row);
      }),
    );
  }

  markApplied(id: number, actor: AuditActor): Promise<StoredDataLoad> {
    return settle(() =>
      this.db.transaction((tx) => {
        const load = stagedRow(tx, id);
        const current = currentRow(tx, load.sourceKey, load.seasonStartYear);
        if ((current?.id ?? null) !== load.baseLoadId) {
          throw new ConflictError('Another load was applied since this preview; preview it again');
        }
        supersede(tx, load.sourceKey, load.seasonStartYear);
        const row = tx
          .update(dataLoads)
          .set({
            status: 'applied',
            appliedAt: new Date().toISOString(),
            appliedBy: actor.userId,
            appliedByLabel: actor.label,
          })
          .where(eq(dataLoads.id, id))
          .returning()
          .get();
        recordAuditTx(tx, {
          actor,
          action: 'data.apply',
          entity: 'data_load',
          entityId: String(id),
          before: current ? { loadId: current.id } : null,
          after: auditOf(row, parsePreview(row.previewJson)),
        });
        return toStored(row);
      }),
    );
  }

  discard(id: number, actor: AuditActor): Promise<StoredDataLoad> {
    return settle(() =>
      this.db.transaction((tx) => {
        stagedRow(tx, id);
        const row = tx.update(dataLoads).set({ status: 'discarded' }).where(eq(dataLoads.id, id)).returning().get();
        recordAuditTx(tx, { actor, action: 'data.discard', entity: 'data_load', entityId: String(id) });
        return toStored(row);
      }),
    );
  }

  prune(before: string): Promise<number> {
    return settle(
      () =>
        this.db
          .delete(dataLoads)
          .where(and(inArray(dataLoads.status, ['staged', 'discarded']), lt(dataLoads.createdAt, before)))
          .run().changes,
    );
  }
}

function seasonIs(season: number | null): SQL {
  return season === null ? isNull(dataLoads.seasonStartYear) : eq(dataLoads.seasonStartYear, season);
}

function currentRow(db: SqliteDb | SqliteTx, sourceKey: string, season: number | null): LoadRow | undefined {
  return db
    .select()
    .from(dataLoads)
    .where(and(eq(dataLoads.sourceKey, sourceKey), seasonIs(season), eq(dataLoads.status, 'applied')))
    .orderBy(desc(dataLoads.id))
    .get();
}

function supersede(tx: SqliteTx, sourceKey: string, season: number | null): void {
  tx.update(dataLoads)
    .set({ status: 'superseded' })
    .where(and(eq(dataLoads.sourceKey, sourceKey), seasonIs(season), eq(dataLoads.status, 'applied')))
    .run();
}

function stagedRow(tx: SqliteTx, id: number): LoadRow {
  const row = tx.select().from(dataLoads).where(eq(dataLoads.id, id)).get();
  if (!row) throw new NotFoundError('No such load');
  if (row.status !== 'staged') throw new ConflictError(`This load was already ${row.status}`);
  return row;
}

/** Counts only, never rows: the audit log is not a copy of the data. */
function auditOf(row: LoadRow, preview: LoadPreview): Record<string, unknown> {
  return {
    sourceKey: row.sourceKey,
    season: row.seasonStartYear,
    origin: row.origin,
    ...preview.counts,
    errors: preview.errors.length,
    warnings: preview.warnings.length,
  };
}

function parsePreview(json: string): LoadPreview {
  return JSON.parse(json) as LoadPreview;
}

function toSummary(row: LoadRow): DataLoadSummary {
  const preview = parsePreview(row.previewJson);
  return {
    id: row.id,
    sourceKey: row.sourceKey as SourceKey,
    seasonStartYear: row.seasonStartYear,
    origin: row.origin as LoadOrigin,
    status: row.status as LoadStatus,
    baseLoadId: row.baseLoadId,
    sourceUrl: row.sourceUrl,
    fileName: row.fileName,
    fileSha256: row.fileSha256,
    inputSha256: row.inputSha256,
    archiveKeys: JSON.parse(row.archiveKeysJson) as string[],
    counts: preview.counts,
    errorCount: preview.errors.length,
    warningCount: preview.warnings.length,
    openClashCount: openClashes(preview.clashes ?? [], parseChoices(row.choicesJson)).length,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByLabel: row.createdByLabel,
    appliedAt: row.appliedAt,
    appliedByLabel: row.appliedByLabel,
    restoredFrom: row.restoredFrom,
  };
}

function toStored(row: LoadRow): StoredDataLoad {
  return {
    ...toSummary(row),
    preview: parsePreview(row.previewJson),
    choices: parseChoices(row.choicesJson),
    input: JSON.parse(row.inputJson) as unknown,
  };
}

function parseChoices(json: string | null): ClashChoices {
  if (json === null) return {};
  const parsed = ClashChoicesSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : {};
}

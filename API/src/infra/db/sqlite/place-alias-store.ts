import { asc, eq } from 'drizzle-orm';
import type { PlaceAlias } from '../../../domain/data-sources.js';
import { ConflictError, NotFoundError } from '../../../domain/errors.js';
import type { AuditActor, PlaceAliasStore, PlaceAliasWrite } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { placeAliases, publicLands } from './schema.js';

export class SqlitePlaceAliasStore implements PlaceAliasStore {
  constructor(private readonly db: SqliteDb) {}

  list(): Promise<PlaceAlias[]> {
    return settle(() => listAliases(this.db));
  }

  create(input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias> {
    return settle(() =>
      this.db.transaction((tx) => {
        assertLand(tx, input.publicLandId);
        assertFree(tx, input.sourceKey, null);
        const row = tx.insert(placeAliases).values(values(input)).returning().get();
        recordAuditTx(tx, {
          actor,
          action: 'alias.create',
          entity: 'place_alias',
          entityId: String(row.id),
          after: input,
        });
        return aliasById(tx, row.id);
      }),
    );
  }

  update(id: number, expectedVersion: number, input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentAlias(tx, id, expectedVersion);
        assertLand(tx, input.publicLandId);
        assertFree(tx, input.sourceKey, id);
        tx.update(placeAliases)
          .set({ ...values(input), version: before.version + 1 })
          .where(eq(placeAliases.id, id))
          .run();
        recordAuditTx(tx, {
          actor,
          action: 'alias.update',
          entity: 'place_alias',
          entityId: String(id),
          before,
          after: input,
        });
        return aliasById(tx, id);
      }),
    );
  }

  delete(id: number, expectedVersion: number, actor: AuditActor): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const before = currentAlias(tx, id, expectedVersion);
        tx.delete(placeAliases).where(eq(placeAliases.id, id)).run();
        recordAuditTx(tx, { actor, action: 'alias.delete', entity: 'place_alias', entityId: String(id), before });
      });
    });
  }
}

function values(input: PlaceAliasWrite): typeof placeAliases.$inferInsert {
  return {
    sourceKey: input.sourceKey,
    sourceName: input.sourceName,
    publicLandId: input.publicLandId,
    locationName: input.locationName,
    ignore: input.ignore,
  };
}

function listAliases(db: SqliteDb | SqliteTx, id?: number): PlaceAlias[] {
  return db
    .select({
      id: placeAliases.id,
      sourceName: placeAliases.sourceName,
      publicLandId: placeAliases.publicLandId,
      publicLandName: publicLands.name,
      locationName: placeAliases.locationName,
      ignore: placeAliases.ignore,
      version: placeAliases.version,
    })
    .from(placeAliases)
    .leftJoin(publicLands, eq(publicLands.id, placeAliases.publicLandId))
    .where(id === undefined ? undefined : eq(placeAliases.id, id))
    .orderBy(asc(placeAliases.sourceKey))
    .all();
}

function aliasById(tx: SqliteTx, id: number): PlaceAlias {
  const alias = listAliases(tx, id)[0];
  if (!alias) throw new NotFoundError('No such alias');
  return alias;
}

function currentAlias(tx: SqliteTx, id: number, expectedVersion: number): PlaceAlias {
  const alias = aliasById(tx, id);
  if (alias.version !== expectedVersion) {
    throw new ConflictError('Someone else changed this alias since you opened it; reload it and try again');
  }
  return alias;
}

function assertLand(tx: SqliteTx, publicLandId: number | null): void {
  if (publicLandId === null) return;
  if (!tx.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.id, publicLandId)).get()) {
    throw new NotFoundError('No such public land');
  }
}

function assertFree(tx: SqliteTx, sourceKey: string, exceptId: number | null): void {
  const clash = tx
    .select({ id: placeAliases.id, sourceName: placeAliases.sourceName })
    .from(placeAliases)
    .where(eq(placeAliases.sourceKey, sourceKey))
    .get();
  if (clash && clash.id !== exceptId) throw new ConflictError(`"${clash.sourceName}" already has an alias`);
}

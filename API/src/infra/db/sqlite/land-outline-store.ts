import { eq, inArray } from 'drizzle-orm';
import { NotFoundError } from '../../../domain/errors.js';
import type { SeedLandOutline, SeedOutlinesResult, StoredLandOutline } from '../../../domain/land-outlines.js';
import type { AuditActor, LandOutlineStore, PublicLandDetail } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, settle } from './lookups.js';
import { currentLand, landOutlines, mustDetail, syncSeedTx } from './public-land-store.js';
import { publicLandOutlines, publicLands, seedFiles } from './schema.js';

export class SqliteLandOutlineStore implements LandOutlineStore {
  constructor(private readonly db: SqliteDb) {}

  seedHash(key: string): Promise<string | null> {
    return settle(
      () =>
        this.db.select({ sha256: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, key)).get()?.sha256 ??
        null,
    );
  }

  replaceSeed(outlines: readonly SeedLandOutline[], key: string, hash: string): Promise<SeedOutlinesResult> {
    return settle(() =>
      this.db.transaction((tx) => {
        const keep = new Set(outlines.map((o) => o.landId));
        const stored = tx.select({ landId: publicLandOutlines.publicLandId }).from(publicLandOutlines).all();
        const dropped = stored.filter((r) => !keep.has(r.landId)).map((r) => r.landId);
        for (const part of chunks(dropped, IN_CHUNK)) {
          tx.delete(publicLandOutlines).where(inArray(publicLandOutlines.publicLandId, part)).run();
        }
        for (const landId of dropped) syncSeedTx(tx, landId);

        for (const o of outlines) {
          const values = {
            source: o.source,
            sourceName: o.sourceName,
            basis: o.basis,
            parent: o.parent,
            geojson: JSON.stringify(o.geometry),
          };
          // Staff's hidden flag survives a reload.
          tx.insert(publicLandOutlines)
            .values({ publicLandId: o.landId, ...values })
            .onConflictDoUpdate({ target: publicLandOutlines.publicLandId, set: values })
            .run();
          syncSeedTx(tx, o.landId);
        }

        const loadedAt = new Date().toISOString();
        tx.insert(seedFiles)
          .values({ key, sha256: hash, loadedAt })
          .onConflictDoUpdate({ target: seedFiles.key, set: { sha256: hash, loadedAt } })
          .run();

        const now = landOutlines(tx, [...keep]);
        const shown = [...now.values()].filter((o) => o.shown).length;
        return { shown, held: now.size - shown, dropped: dropped.length };
      }),
    );
  }

  forLands(landIds: readonly number[]): Promise<Map<number, StoredLandOutline>> {
    return settle(() => landOutlines(this.db, landIds));
  }

  restore(id: number, expectedVersion: number, actor: AuditActor): Promise<PublicLandDetail> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentLand(tx, id, expectedVersion);
        if (!before.outline) throw new NotFoundError(`${before.name} has no published outline`);
        tx.update(publicLandOutlines)
          .set({ hiddenByStaff: false, hiddenAt: null })
          .where(eq(publicLandOutlines.publicLandId, id))
          .run();
        syncSeedTx(tx, id);
        tx.update(publicLands)
          .set({ version: before.version + 1 })
          .where(eq(publicLands.id, id))
          .run();
        const after = mustDetail(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'geometry.restore',
          entity: 'publicLand',
          entityId: String(id),
          before: before.geometries,
          after: { source: 'seed', geometries: after.geometries },
        });
        return after;
      }),
    );
  }
}

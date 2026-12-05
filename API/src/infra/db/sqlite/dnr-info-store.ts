import { eq, inArray } from 'drizzle-orm';
import type { DnrInfoStore } from '../../../domain/stores.js';
import { WmaInfoSeedSchema, type DnrInfo, type WmaInfoSeed } from '../../../domain/wma-info.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { harvestSources, publicLandDnrInfo } from './schema.js';

export class SqliteDnrInfoStore implements DnrInfoStore {
  constructor(private readonly db: SqliteDb) {}

  replace(seed: WmaInfoSeed, lands: ReadonlyMap<number, number>): Promise<void> {
    return settle(() => {
      const valid = WmaInfoSeedSchema.parse(seed);
      this.db.transaction((tx) => {
        tx.delete(harvestSources).where(eq(harvestSources.key, valid.source.key)).run(); // its rows cascade
        const source = tx
          .insert(harvestSources)
          .values({
            key: valid.source.key,
            name: valid.source.name,
            url: valid.source.url,
            sourceJson: JSON.stringify(valid),
            importedAt: new Date().toISOString(),
          })
          .returning({ id: harvestSources.id })
          .get();

        const byLand = new Map<
          number,
          {
            camping: boolean;
            ada: boolean;
            boatRamp: boolean;
            dnrUrl: string | null;
            lodgingUrl: string | null;
            names: string[];
          }
        >();
        valid.rows.forEach((row, index) => {
          const landId = lands.get(index);
          if (landId === undefined) return;
          const entry = byLand.get(landId);
          if (!entry) {
            byLand.set(landId, {
              camping: row.camping,
              ada: row.ada,
              boatRamp: row.boat_ramp,
              dnrUrl: row.dnr_url,
              lodgingUrl: row.lodging_url,
              names: [row.name],
            });
            return;
          }
          entry.camping ||= row.camping;
          entry.ada ||= row.ada;
          entry.boatRamp ||= row.boat_ramp;
          entry.dnrUrl ??= row.dnr_url;
          entry.lodgingUrl ??= row.lodging_url;
          entry.names.push(row.name);
        });
        const rows = [...byLand].map(([publicLandId, r]) => ({
          publicLandId,
          sourceId: source.id,
          camping: r.camping,
          ada: r.ada,
          boatRamp: r.boatRamp,
          dnrUrl: r.dnrUrl,
          lodgingUrl: r.lodgingUrl,
          sourceName: [...r.names].sort().join('; '),
        }));
        for (let i = 0; i < rows.length; i += 100)
          tx.insert(publicLandDnrInfo)
            .values(rows.slice(i, i + 100))
            .run();
      });
    });
  }

  forLands(landIds: readonly number[]): Promise<Map<number, DnrInfo>> {
    return settle(() => {
      const out = new Map<number, DnrInfo>();
      const ids = [...new Set(landIds)];
      for (let i = 0; i < ids.length; i += 500) {
        for (const r of this.db
          .select()
          .from(publicLandDnrInfo)
          .where(inArray(publicLandDnrInfo.publicLandId, ids.slice(i, i + 500)))
          .all()) {
          out.set(r.publicLandId, {
            camping: r.camping,
            ada: r.ada,
            boat_ramp: r.boatRamp,
            dnr_url: r.dnrUrl,
            lodging_url: r.lodgingUrl,
            source_names: r.sourceName.split('; '),
          });
        }
      }
      return out;
    });
  }
}

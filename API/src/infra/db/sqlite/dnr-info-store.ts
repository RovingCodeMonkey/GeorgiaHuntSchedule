import { eq, inArray } from 'drizzle-orm';
import { NotFoundError } from '../../../domain/errors.js';
import type { AuditActor, DnrInfoStore } from '../../../domain/stores.js';
import {
  dnrInfoByLand,
  StaffAmenitiesSchema,
  WmaInfoSeedSchema,
  type DnrInfo,
  type LandAmenities,
  type StaffAmenities,
  type StoredStaffAmenities,
  type WmaInfoSeed,
} from '../../../domain/wma-info.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { currentLand } from './public-land-store.js';
import { harvestSources, publicLandAmenities, publicLandDnrInfo, publicLands } from './schema.js';

type DnrRow = typeof publicLandDnrInfo.$inferSelect;
type StaffRow = typeof publicLandAmenities.$inferSelect;

const toDnrInfo = (r: DnrRow): DnrInfo => ({
  camping: r.camping,
  ada: r.ada,
  boat_ramp: r.boatRamp,
  dnr_url: r.dnrUrl,
  lodging_url: r.lodgingUrl,
  source_names: r.sourceName.split('; '),
});

const toStaff = (r: StaffRow): StoredStaffAmenities => ({
  camping: r.camping,
  ada: r.ada,
  boat_ramp: r.boatRamp,
  dnr_url: r.dnrUrl,
  lodging_url: r.lodgingUrl,
  updated_at: r.updatedAt,
  updated_by: r.updatedBy,
});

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
        const rows = [...dnrInfoByLand(valid, lands)].map(([publicLandId, r]) => ({
          publicLandId,
          sourceId: source.id,
          camping: r.camping,
          ada: r.ada,
          boatRamp: r.boat_ramp,
          dnrUrl: r.dnr_url,
          lodgingUrl: r.lodging_url,
          sourceName: r.source_names.join('; '),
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
        const chunk = ids.slice(i, i + 500);
        for (const r of this.db
          .select()
          .from(publicLandDnrInfo)
          .where(inArray(publicLandDnrInfo.publicLandId, chunk))
          .all()) {
          out.set(r.publicLandId, toDnrInfo(r));
        }
        // Staff's values win, field by field set (a land DNR doesn't list can have them too).
        for (const r of this.db
          .select()
          .from(publicLandAmenities)
          .where(inArray(publicLandAmenities.publicLandId, chunk))
          .all()) {
          out.set(r.publicLandId, {
            camping: r.camping,
            ada: r.ada,
            boat_ramp: r.boatRamp,
            dnr_url: r.dnrUrl,
            lodging_url: r.lodgingUrl,
            source_names: out.get(r.publicLandId)?.source_names ?? [],
          });
        }
      }
      return out;
    });
  }

  amenities(landId: number): Promise<LandAmenities> {
    return settle(() => this.db.transaction((tx) => amenitiesTx(tx, landId)));
  }

  staffAmenities(): Promise<Map<number, StoredStaffAmenities>> {
    return settle(
      () =>
        new Map(
          this.db
            .select()
            .from(publicLandAmenities)
            .all()
            .map((r) => [r.publicLandId, toStaff(r)]),
        ),
    );
  }

  setStaffAmenities(
    landId: number,
    values: StaffAmenities | null,
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<LandAmenities> {
    return settle(() =>
      this.db.transaction((tx) => {
        const land = currentLand(tx, landId, expectedVersion);
        const before = amenitiesTx(tx, landId).staff;
        if (values === null) {
          tx.delete(publicLandAmenities).where(eq(publicLandAmenities.publicLandId, landId)).run();
        } else {
          const valid = StaffAmenitiesSchema.parse(values);
          const row = {
            camping: valid.camping,
            ada: valid.ada,
            boatRamp: valid.boat_ramp,
            dnrUrl: valid.dnr_url,
            lodgingUrl: valid.lodging_url,
            updatedAt: new Date().toISOString(),
            updatedBy: actor.label,
          };
          tx.insert(publicLandAmenities)
            .values({ publicLandId: landId, ...row })
            .onConflictDoUpdate({ target: publicLandAmenities.publicLandId, set: row })
            .run();
        }
        tx.update(publicLands)
          .set({ version: land.version + 1 })
          .where(eq(publicLands.id, landId))
          .run();
        const after = amenitiesTx(tx, landId);
        recordAuditTx(tx, {
          actor,
          action: values === null ? 'amenities.clear' : 'amenities.set',
          entity: 'publicLand',
          entityId: String(landId),
          before,
          after: after.staff,
        });
        return after;
      }),
    );
  }
}

function amenitiesTx(tx: SqliteTx, landId: number): LandAmenities {
  const land = tx.select({ version: publicLands.version }).from(publicLands).where(eq(publicLands.id, landId)).get();
  if (!land) throw new NotFoundError(`No public land ${String(landId)}`);
  const dnr = tx.select().from(publicLandDnrInfo).where(eq(publicLandDnrInfo.publicLandId, landId)).get();
  const staff = tx.select().from(publicLandAmenities).where(eq(publicLandAmenities.publicLandId, landId)).get();
  return { version: land.version, dnr: dnr ? toDnrInfo(dnr) : null, staff: staff ? toStaff(staff) : null };
}

/**
 * Feral hogs (`domain/feral-hogs.ts`): staff's marks per land and section (`land_feral_hogs`), and
 * the generated hog rows (`hunts.origin = 'hog-rule'`, their seasons in `hunt_hog_sources`).
 */
import { and, asc, eq, inArray, isNotNull, like, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import type { HogRow, HogSourceHunt } from '../../../domain/feral-hogs.js';
import { LocationTypeSchema } from '../../../domain/hunt.js';
import type {
  AuditActor,
  FeralHogStore,
  HogMarkChange,
  HogMarkSeed,
  HogReplaceSummary,
  HogRuleSeason,
  HogSectionCount,
  StoredHogMark,
} from '../../../domain/stores.js';
import { RULE_ORIGINS } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, settle, type SqliteTx } from './lookups.js';
import { currentLand } from './public-land-store.js';
import { replaceRuleHuntsTx } from './rule-hunts.js';
import {
  animals,
  counties,
  huntCounties,
  huntHogSources,
  huntMarks,
  hunts,
  huntSpecifications,
  landFeralHogs,
  publicLands,
  seedFiles,
  specifications,
  weaponTypes,
} from './schema.js';

const RULE_KEY = 'hog-rule';

type MarkRow = typeof landFeralHogs.$inferSelect;

const toMark = (r: MarkRow): StoredHogMark => ({
  publicLandId: r.publicLandId,
  locationName: r.locationName,
  status: r.status,
  note: r.note,
  updatedAt: r.updatedAt,
  updatedBy: r.updatedBy,
});

export class SqliteFeralHogStore implements FeralHogStore {
  constructor(private readonly db: SqliteDb) {}

  marks(landIds?: readonly number[]): Promise<StoredHogMark[]> {
    return settle(() => marksOf(this.db, landIds));
  }

  setMarks(
    landId: number,
    changes: readonly HogMarkChange[],
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const land = currentLand(tx, landId, expectedVersion);
        const before = marksOf(tx, [landId]);
        const now = new Date().toISOString();
        for (const change of changes) {
          const name = change.locationName.trim();
          const where = and(eq(landFeralHogs.publicLandId, landId), eq(landFeralHogs.locationName, name));
          if (change.status === null) {
            tx.delete(landFeralHogs).where(where).run();
            continue;
          }
          const row = { status: change.status, note: change.note, updatedAt: now, updatedBy: actor.label };
          tx.insert(landFeralHogs)
            .values({ publicLandId: landId, locationName: name, ...row })
            .onConflictDoUpdate({ target: [landFeralHogs.publicLandId, landFeralHogs.locationName], set: row })
            .run();
        }
        tx.update(publicLands)
          .set({ version: land.version + 1 })
          .where(eq(publicLands.id, landId))
          .run();
        recordAuditTx(tx, {
          actor,
          action: 'feral-hogs.set',
          entity: 'publicLand',
          entityId: String(landId),
          before: before.map(auditable),
          after: marksOf(tx, [landId]).map(auditable),
        });
      });
    });
  }

  hasMarks(): Promise<boolean> {
    return settle(() => this.db.select({ id: landFeralHogs.publicLandId }).from(landFeralHogs).limit(1).get() != null);
  }

  seedMarks(marks: readonly HogMarkSeed[]): Promise<{ readonly applied: number; readonly unknownKeys: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const keys = [...new Set(marks.map((m) => m.landKey))];
        const ids = new Map<string, number>();
        for (const part of chunks(keys, IN_CHUNK)) {
          for (const r of tx
            .select({ id: publicLands.id, key: publicLands.nameKey })
            .from(publicLands)
            .where(inArray(publicLands.nameKey, part))
            .all()) {
            ids.set(r.key, r.id);
          }
        }
        const now = new Date().toISOString();
        let applied = 0;
        for (const mark of marks) {
          const landId = ids.get(mark.landKey);
          if (landId === undefined) continue;
          tx.insert(landFeralHogs)
            .values({
              publicLandId: landId,
              locationName: mark.locationName.trim(),
              status: mark.status,
              note: mark.note,
              updatedAt: now,
              updatedBy: 'seed',
            })
            .onConflictDoNothing()
            .run();
          applied++;
        }
        return { applied, unknownKeys: keys.filter((k) => !ids.has(k)) };
      }),
    );
  }

  exportMarks(): Promise<HogMarkSeed[]> {
    return settle(() =>
      this.db
        .select({
          landKey: publicLands.nameKey,
          locationName: landFeralHogs.locationName,
          status: landFeralHogs.status,
          note: landFeralHogs.note,
        })
        .from(landFeralHogs)
        .innerJoin(publicLands, eq(publicLands.id, landFeralHogs.publicLandId))
        .orderBy(asc(publicLands.nameKey), asc(landFeralHogs.locationName))
        .all(),
    );
  }

  sourceHunts(seasonStartYear: number, landIds?: readonly number[]): Promise<HogSourceHunt[]> {
    return settle(() =>
      sourceRows(this.db, and(eq(hunts.seasonStartYear, seasonStartYear), landsWhere(landIds)), true),
    );
  }

  evidenceHunts(animal: string, landIds?: readonly number[]): Promise<HogSourceHunt[]> {
    return settle(() =>
      sourceRows(
        this.db,
        and(
          landsWhere(landIds),
          or(
            sql`lower(${animals.name}) = ${animal.toLowerCase()}`,
            like(sql`lower(${hunts.bagLimitNotes})`, '%hog%'),
            like(sql`lower(${hunts.sourceText})`, '%hog%'),
          ),
        ),
        false,
      ),
    );
  }

  replaceHogHunts(
    seasonStartYear: number,
    landIds: readonly number[] | null,
    rows: readonly HogRow[],
  ): Promise<HogReplaceSummary> {
    return settle(() =>
      this.db.transaction((tx) =>
        replaceRuleHuntsTx(tx, 'hog-rule', seasonStartYear, landIds, rows, (huntId, row) => {
          tx.delete(huntHogSources).where(eq(huntHogSources.huntId, huntId)).run();
          if (row.sourceIds.length > 0) {
            tx.insert(huntHogSources)
              .values([...new Set(row.sourceIds)].map((sourceHuntId) => ({ huntId, sourceHuntId })))
              .onConflictDoNothing()
              .run();
          }
        }),
      ),
    );
  }

  hogSeasons(huntIds: readonly number[]): Promise<Map<number, HogRuleSeason[]>> {
    return settle(() => {
      const out = new Map<number, HogRuleSeason[]>();
      for (const part of chunks([...new Set(huntIds)], IN_CHUNK)) {
        for (const r of this.db
          .select({
            huntId: huntHogSources.huntId,
            animal: animals.name,
            weaponType: weaponTypes.name,
            startDate: hunts.startDate,
            endDate: hunts.endDate,
          })
          .from(huntHogSources)
          .innerJoin(hunts, eq(hunts.id, huntHogSources.sourceHuntId))
          .innerJoin(animals, eq(animals.id, hunts.animalId))
          .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
          .where(inArray(huntHogSources.huntId, part))
          .orderBy(asc(hunts.startDate), asc(hunts.endDate), asc(hunts.id))
          .all()) {
          const { huntId, ...season } = r;
          out.set(huntId, [...(out.get(huntId) ?? []), season]);
        }
      }
      return out;
    });
  }

  sectionCounts(landId: number): Promise<HogSectionCount[]> {
    return settle(() =>
      this.db
        .select({
          locationName: hunts.locationName,
          hogHunts: sql<number>`count(distinct ${hunts.id})`,
          marks: sql<number>`count(${huntMarks.huntId})`,
        })
        .from(hunts)
        // Only plans count: losing a hunt someone ignored loses them nothing.
        .leftJoin(huntMarks, and(eq(huntMarks.huntId, hunts.id), ne(huntMarks.status, 'ignored')))
        .where(and(eq(hunts.publicLandId, landId), eq(hunts.origin, 'hog-rule')))
        .groupBy(hunts.locationName)
        .orderBy(asc(hunts.locationName))
        .all(),
    );
  }

  ruleVersion(): Promise<string | null> {
    return settle(
      () => this.db.select({ v: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, RULE_KEY)).get()?.v ?? null,
    );
  }

  setRuleVersion(version: string): Promise<void> {
    return settle(() => {
      const row = { sha256: version, loadedAt: new Date().toISOString() };
      this.db
        .insert(seedFiles)
        .values({ key: RULE_KEY, ...row })
        .onConflictDoUpdate({ target: seedFiles.key, set: row })
        .run();
    });
  }
}

/** What the audit log keeps of a mark. */
function auditable(m: StoredHogMark): object {
  return { location_name: m.locationName, status: m.status, note: m.note };
}

function marksOf(db: SqliteDb | SqliteTx, landIds?: readonly number[]): StoredHogMark[] {
  const query = db.select().from(landFeralHogs);
  if (landIds === undefined) {
    return query.orderBy(asc(landFeralHogs.publicLandId), asc(landFeralHogs.locationName)).all().map(toMark);
  }
  const out: StoredHogMark[] = [];
  for (const part of chunks([...new Set(landIds)], IN_CHUNK)) {
    out.push(
      ...db
        .select()
        .from(landFeralHogs)
        .where(inArray(landFeralHogs.publicLandId, part))
        .orderBy(asc(landFeralHogs.publicLandId), asc(landFeralHogs.locationName))
        .all()
        .map(toMark),
    );
  }
  return out;
}

/** Hunts at public lands (these ones, when given), never generated hog rows. */
function landsWhere(landIds: readonly number[] | undefined): SQL | undefined {
  return and(
    isNotNull(hunts.publicLandId),
    notInArray(hunts.origin, [...RULE_ORIGINS]),
    landIds === undefined ? undefined : landIds.length === 0 ? sql`0` : inArray(hunts.publicLandId, [...landIds]),
  );
}

/** Hunt rows as the rules read them; with `withLinks`, their counties and tags too. */
export function sourceRows(db: SqliteDb, where: SQL | undefined, withLinks: boolean): HogSourceHunt[] {
  const rows = db
    .select({
      id: hunts.id,
      seasonStartYear: hunts.seasonStartYear,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      publicLandId: hunts.publicLandId,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      bagLimitNotes: hunts.bagLimitNotes,
      sourcePage: hunts.sourcePage,
      sourceText: hunts.sourceText,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(where)
    .orderBy(asc(hunts.id))
    .all();

  const countiesOf = new Map<number, string[]>();
  const tagsOf = new Map<number, string[]>();
  if (withLinks) {
    for (const part of chunks(
      rows.map((r) => r.id),
      IN_CHUNK,
    )) {
      for (const { huntId, name } of db
        .select({ huntId: huntCounties.huntId, name: counties.name })
        .from(huntCounties)
        .innerJoin(counties, eq(counties.id, huntCounties.countyId))
        .where(inArray(huntCounties.huntId, part))
        .all()) {
        countiesOf.set(huntId, [...(countiesOf.get(huntId) ?? []), name]);
      }
      for (const { huntId, name } of db
        .select({ huntId: huntSpecifications.huntId, name: specifications.name })
        .from(huntSpecifications)
        .innerJoin(specifications, eq(specifications.id, huntSpecifications.specificationId))
        .where(inArray(huntSpecifications.huntId, part))
        .all()) {
        tagsOf.set(huntId, [...(tagsOf.get(huntId) ?? []), name]);
      }
    }
  }
  return rows.flatMap((r) => {
    const type = LocationTypeSchema.safeParse(r.locationType);
    if (!type.success) return [];
    return [
      {
        ...r,
        locationType: type.data,
        counties: (countiesOf.get(r.id) ?? []).sort(),
        tags: (tagsOf.get(r.id) ?? []).sort(),
      },
    ];
  });
}

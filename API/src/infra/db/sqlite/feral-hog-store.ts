/**
 * Feral hogs (`domain/feral-hogs.ts`): staff's marks per land and section (`land_feral_hogs`), and
 * the generated hog rows (`hunts.origin = 'hog-rule'`, their seasons in `hunt_hog_sources`).
 */
import { and, asc, desc, eq, inArray, isNotNull, like, ne, or, sql, type SQL } from 'drizzle-orm';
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
  HuntChange,
  StoredHogMark,
} from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { absorbHunts, huntColumns, resolveIds, writeLinks } from './hunt-store.js';
import { chunks, IN_CHUNK, settle, type SqliteTx } from './lookups.js';
import { currentLand } from './public-land-store.js';
import {
  animals,
  counties,
  huntCounties,
  huntHogSources,
  huntMarks,
  hunts,
  huntSpecifications,
  imports,
  landFeralHogs,
  publicLands,
  seedFiles,
  specifications,
  weaponTypes,
} from './schema.js';

const SPEC_SEPARATOR = '; ';
const RULE_KEY = 'hog-rule';
const DAY_MS = 86_400_000;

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
    return settle(() => this.db.transaction((tx) => replaceHogHuntsTx(tx, seasonStartYear, landIds, rows)));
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
    ne(hunts.origin, 'hog-rule'),
    landIds === undefined ? undefined : landIds.length === 0 ? sql`0` : inArray(hunts.publicLandId, [...landIds]),
  );
}

function sourceRows(db: SqliteDb, where: SQL | undefined, withLinks: boolean): HogSourceHunt[] {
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

/** An old hog row a new one may take over. */
interface OldHogRow {
  readonly id: number;
  readonly locationType: string;
  readonly locationName: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly specificationsText: string;
}

function changeOf(row: HogRow): HuntChange {
  return {
    location_type: row.locationType,
    location_name: row.locationName,
    counties: [...row.counties],
    animal: row.animal,
    weapon_type: row.weaponType,
    start_date: row.startDate,
    end_date: row.endDate,
    specifications: [...row.specifications],
    bag_limit_notes: row.bagLimitNotes,
    source_page: row.sourcePage,
    source_text: row.sourceText,
    publicLandId: row.publicLandId,
  };
}

/** Both undated, or dates overlapping (inclusive). */
function sameRun(row: HogRow, old: OldHogRow): boolean {
  if (row.startDate === null || old.startDate === null) return row.startDate === null && old.startDate === null;
  const end = row.endDate ?? row.startDate;
  const oldEnd = old.endDate ?? old.startDate;
  return row.startDate <= oldEnd && end >= old.startDate;
}

function overlap(row: HogRow, old: OldHogRow): number {
  if (row.startDate === null || old.startDate === null) return 0;
  const start = Math.max(Date.parse(row.startDate), Date.parse(old.startDate));
  const end = Math.min(Date.parse(row.endDate ?? row.startDate), Date.parse(old.endDate ?? old.startDate));
  return Math.max(0, Math.round((end - start) / DAY_MS) + 1);
}

function replaceHogHuntsTx(
  tx: SqliteTx,
  seasonStartYear: number,
  landIds: readonly number[] | null,
  rows: readonly HogRow[],
): HogReplaceSummary {
  const latest = tx
    .select({ id: imports.id })
    .from(imports)
    .where(eq(imports.seasonStartYear, seasonStartYear))
    .orderBy(desc(imports.id))
    .limit(1)
    .get();
  if (!latest) return { inserted: 0, updated: 0, deleted: 0 };
  const wanted = landIds === null ? null : new Set(landIds);
  const fresh = rows.filter(
    (r) => r.seasonStartYear === seasonStartYear && (wanted === null || wanted.has(r.publicLandId)),
  );

  const landFilter =
    landIds === null ? undefined : landIds.length === 0 ? sql`0` : inArray(hunts.publicLandId, [...landIds]);
  const old: OldHogRow[] = tx
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      specificationsText: hunts.specificationsText,
    })
    .from(hunts)
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), eq(hunts.origin, 'hog-rule'), landFilter))
    .orderBy(asc(hunts.id))
    .all();

  // Each new row's candidates, then the closest pairs first (as the re-import rule assigns).
  const candidates = fresh.map((row) =>
    old.filter(
      (o) =>
        o.locationType === row.locationType &&
        o.locationName === row.locationName &&
        o.weaponType === row.weaponType &&
        sameRun(row, o),
    ),
  );
  const pairs = candidates.flatMap((list, index) => {
    const row = fresh[index];
    if (!row) return [];
    return list.map((o) => {
      const sameDates = o.startDate === row.startDate && o.endDate === row.endDate;
      const sameTags = o.specificationsText === row.specifications.join(SPEC_SEPARATOR);
      return {
        index,
        id: o.id,
        score: [sameDates && sameTags ? 1 : 0, sameDates ? 1 : 0, sameTags ? 1 : 0, overlap(row, o)],
      };
    });
  });
  pairs.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) {
      const diff = (b.score[i] ?? 0) - (a.score[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return a.id - b.id || a.index - b.index;
  });
  const assigned = new Map<number, number>();
  const taken = new Set<number>();
  for (const { index, id } of pairs) {
    if (assigned.has(index) || taken.has(id)) continue;
    assigned.set(index, id);
    taken.add(id);
  }

  let inserted = 0;
  let updated = 0;
  let deleted = 0;
  const handled = new Set<number>(taken);
  for (const [index, row] of fresh.entries()) {
    const change = changeOf(row);
    const ids = resolveIds(tx, change);
    const columns = huntColumns(change, ids);
    let id = assigned.get(index);
    if (id === undefined) {
      id = tx
        .insert(hunts)
        .values({ importId: latest.id, seasonStartYear, ...columns, origin: 'hog-rule' })
        .returning({ id: hunts.id })
        .get().id;
      inserted++;
    } else {
      const before = tx.select().from(hunts).where(eq(hunts.id, id)).get();
      const changed =
        before === undefined ||
        (Object.keys(columns) as (keyof typeof columns)[]).some((k) => before[k] !== columns[k]);
      tx.update(hunts)
        .set({ importId: latest.id, ...columns, ...(changed && before ? { version: before.version + 1 } : {}) })
        .where(eq(hunts.id, id))
        .run();
      updated++;
    }
    writeLinks(tx, id, change, ids);
    tx.delete(huntHogSources).where(eq(huntHogSources.huntId, id)).run();
    if (row.sourceIds.length > 0) {
      tx.insert(huntHogSources)
        .values([...new Set(row.sourceIds)].map((sourceHuntId) => ({ huntId: id, sourceHuntId })))
        .onConflictDoNothing()
        .run();
    }
    // Old rows this one overlaps that no new row took: merged into it, so their marks move.
    const leftovers = (candidates[index] ?? []).map((o) => o.id).filter((o) => !handled.has(o));
    for (const o of leftovers) handled.add(o);
    deleted += absorbHunts(tx, id, leftovers);
  }

  const gone = old.map((o) => o.id).filter((o) => !handled.has(o));
  for (const part of chunks(gone, IN_CHUNK)) {
    deleted += tx.delete(hunts).where(inArray(hunts.id, part)).returning({ id: hunts.id }).all().length;
  }
  return { inserted, updated, deleted };
}

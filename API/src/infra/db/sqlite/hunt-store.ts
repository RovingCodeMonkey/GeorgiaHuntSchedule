import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import { HuntRecordSchema, LocationTypeSchema, SpecificationTagSchema } from '../../../domain/hunt.js';
import type { SearchScope } from '../../../domain/vocabulary.js';
import type {
  AuditActor,
  CalendarEvents,
  CalendarWindow,
  FilterOptions,
  HuntChange,
  HuntFilter,
  HuntInput,
  HuntPage,
  HuntSearchResult,
  HuntStore,
  ImportRun,
  ImportSummary,
  CountyList,
  LocationNameCount,
  LocationSummary,
  SeasonImport,
  SeasonStats,
  StoredHunt,
} from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import {
  calendarEvents,
  countByLocationName,
  countyLists,
  filterOptions,
  getHunt,
  locationSummary,
  searchHunts,
  seasons,
  seasonStats,
} from './hunt-query.js';
import { chunks, IN_CHUNK, idOf, lookupIds, settle, type SqliteTx } from './lookups.js';
import {
  animals,
  counties,
  huntCounties,
  hunts,
  huntSpecifications,
  imports,
  publicLandAnimals,
  publicLands,
  specifications,
  weaponTypes,
} from './schema.js';

const CANONICAL_TAGS: ReadonlySet<string> = new Set(SpecificationTagSchema.options);
const SPEC_SEPARATOR = '; ';

/** The booklet version kept on an edited row (`hunts.imported_json`). */
const HuntChangeSchema = HuntRecordSchema.and(z.object({ publicLandId: z.number().int().nullable() }));

export class SqliteHuntStore implements HuntStore {
  constructor(private readonly db: SqliteDb) {}

  importSeason(input: SeasonImport): Promise<ImportSummary> {
    return settle(() => this.db.transaction((tx) => importSeasonTx(tx, input)));
  }

  searchHunts(filter: HuntFilter = {}, page: HuntPage = {}): Promise<HuntSearchResult> {
    return settle(() => searchHunts(this.db, filter, page));
  }

  locationSummary(filter: HuntFilter = {}): Promise<LocationSummary> {
    return settle(() => locationSummary(this.db, filter));
  }

  countByLocationName(filter: HuntFilter = {}): Promise<LocationNameCount[]> {
    return settle(() => countByLocationName(this.db, filter));
  }

  calendarEvents(filter: HuntFilter, window: CalendarWindow): Promise<CalendarEvents> {
    return settle(() => calendarEvents(this.db, filter, window));
  }

  countyLists(seasonStartYear: number): Promise<CountyList[]> {
    return settle(() => countyLists(this.db, seasonStartYear));
  }

  filterOptions(seasonStartYears?: readonly number[], scope?: SearchScope): Promise<FilterOptions> {
    return settle(() => filterOptions(this.db, seasonStartYears, scope));
  }

  seasons(): Promise<number[]> {
    return settle(() => seasons(this.db));
  }

  exportSeason(seasonStartYear: number): Promise<SeasonImport> {
    return settle(() => exportSeason(this.db, seasonStartYear));
  }

  getHunt(id: number): Promise<StoredHunt | null> {
    return settle(() => getHunt(this.db, id));
  }

  createHunt(seasonStartYear: number, change: HuntChange, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const latest = tx
          .select({ id: imports.id })
          .from(imports)
          .where(eq(imports.seasonStartYear, seasonStartYear))
          .orderBy(desc(imports.id))
          .limit(1)
          .get();
        if (!latest) {
          throw new ValidationError(`There is no ${String(seasonStartYear)} season yet; import its booklet first`);
        }
        const ids = resolveIds(tx, change);
        const id = tx
          .insert(hunts)
          .values({
            importId: latest.id,
            seasonStartYear,
            ...huntColumns(change, ids),
            origin: 'manual',
            editedAt: new Date().toISOString(),
            editedBy: actor.label,
          })
          .returning({ id: hunts.id })
          .get().id;
        writeLinks(tx, id, change, ids);
        const created = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.create', entity: 'hunt', entityId: String(id), after: created });
        return created;
      }),
    );
  }

  updateHunt(id: number, change: HuntChange, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        const ids = resolveIds(tx, change);
        tx.update(hunts)
          .set({
            ...huntColumns(change, ids),
            origin: 'manual',
            version: before.version + 1,
            editedAt: new Date().toISOString(),
            editedBy: actor.label,
            // The first edit keeps the booklet's version so it can be restored.
            ...(before.origin === 'import' ? { importedJson: JSON.stringify(changeOf(before)) } : {}),
          })
          .where(eq(hunts.id, id))
          .run();
        writeLinks(tx, id, change, ids);
        const after = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.update', entity: 'hunt', entityId: String(id), before, after });
        return after;
      }),
    );
  }

  deleteHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        tx.delete(hunts).where(eq(hunts.id, id)).run();
        recordAuditTx(tx, { actor, action: 'hunt.delete', entity: 'hunt', entityId: String(id), before });
      });
    });
  }

  revertHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        const stored = tx.select({ json: hunts.importedJson }).from(hunts).where(eq(hunts.id, id)).get()?.json;
        if (stored == null) {
          throw new ConflictError('This hunt was added by hand, so there is no booklet version to go back to');
        }
        const booklet = HuntChangeSchema.parse(JSON.parse(stored));
        const ids = resolveIds(tx, booklet);
        tx.update(hunts)
          .set({
            ...huntColumns(booklet, ids),
            origin: 'import',
            version: before.version + 1,
            editedAt: null,
            editedBy: null,
            importedJson: null,
          })
          .where(eq(hunts.id, id))
          .run();
        writeLinks(tx, id, booklet, ids);
        const after = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.revert', entity: 'hunt', entityId: String(id), before, after });
        return after;
      }),
    );
  }

  listImports(): Promise<ImportRun[]> {
    return settle(() =>
      this.db
        .select()
        .from(imports)
        .orderBy(desc(imports.id))
        .all()
        .map((r) => ({
          id: r.id,
          seasonStartYear: r.seasonStartYear,
          sourceFile: r.sourceFile,
          fileSha256: r.fileSha256,
          importedAt: r.importedAt,
          rowsInserted: r.rowsInserted,
          rowsReplaced: r.rowsReplaced,
          llmCalls: r.llmCalls,
          warnings: JSON.parse(r.warningsJson) as string[],
        })),
    );
  }

  seasonStats(): Promise<SeasonStats[]> {
    return settle(() => seasonStats(this.db));
  }
}

// ---------------------------------------------------------------------------
// Staff edits
// ---------------------------------------------------------------------------

interface HuntIds {
  readonly animalId: number;
  readonly weaponTypeId: number;
  readonly countyIds: ReadonlyMap<string, number>;
  readonly specIds: ReadonlyMap<string, number>;
}

/** The row at the version the editor read; NotFoundError or ConflictError otherwise. */
function currentVersion(tx: SqliteTx, id: number, expectedVersion: number): StoredHunt {
  const hunt = getHunt(tx, id);
  if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
  if (hunt.version !== expectedVersion) {
    throw new ConflictError('Someone else changed this hunt since you opened it; reload it and try again');
  }
  return hunt;
}

function mustGet(tx: SqliteTx, id: number): StoredHunt {
  const hunt = getHunt(tx, id);
  if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
  return hunt;
}

/** Lookup ids for a change (new names are added to the lists); the public land must exist. */
function resolveIds(tx: SqliteTx, change: HuntChange): HuntIds {
  if (change.publicLandId !== null) {
    const land = tx
      .select({ id: publicLands.id })
      .from(publicLands)
      .where(eq(publicLands.id, change.publicLandId))
      .get();
    if (!land) throw new ValidationError(`No public land ${String(change.publicLandId)}`);
  }
  return {
    animalId: idOf(lookupIds(tx, animals, [change.animal]), change.animal),
    weaponTypeId: idOf(lookupIds(tx, weaponTypes, [change.weapon_type]), change.weapon_type),
    countyIds: lookupIds(tx, counties, change.counties),
    specIds: lookupIds(
      tx,
      specifications,
      change.specifications.filter((s) => CANONICAL_TAGS.has(s)),
    ),
  };
}

type HuntColumns = Pick<
  typeof hunts.$inferInsert,
  | 'locationType'
  | 'locationName'
  | 'publicLandId'
  | 'animalId'
  | 'weaponTypeId'
  | 'startDate'
  | 'endDate'
  | 'specificationsText'
  | 'bagLimitNotes'
  | 'sourcePage'
  | 'sourceText'
>;

function huntColumns(change: HuntChange, ids: HuntIds): HuntColumns {
  return {
    locationType: change.location_type,
    locationName: change.location_name.trim(),
    publicLandId: change.publicLandId,
    animalId: ids.animalId,
    weaponTypeId: ids.weaponTypeId,
    startDate: change.start_date,
    endDate: change.end_date,
    specificationsText: change.specifications.join(SPEC_SEPARATOR),
    bagLimitNotes: change.bag_limit_notes,
    sourcePage: change.source_page,
    sourceText: change.source_text,
  };
}

/** Replaces a hunt's county and tag links; records the animal as available at its land. */
function writeLinks(tx: SqliteTx, huntId: number, change: HuntChange, ids: HuntIds): void {
  tx.delete(huntCounties).where(eq(huntCounties.huntId, huntId)).run();
  const countyLinks = [...new Set(change.counties.map((c) => c.trim()).filter(Boolean))].map((c) => ({
    huntId,
    countyId: idOf(ids.countyIds, c),
  }));
  if (countyLinks.length > 0) tx.insert(huntCounties).values(countyLinks).onConflictDoNothing().run();

  tx.delete(huntSpecifications).where(eq(huntSpecifications.huntId, huntId)).run();
  const specLinks = change.specifications
    .filter((s) => CANONICAL_TAGS.has(s))
    .map((s) => ({ huntId, specificationId: idOf(ids.specIds, s) }));
  if (specLinks.length > 0) tx.insert(huntSpecifications).values(specLinks).onConflictDoNothing().run();

  if (change.publicLandId !== null) {
    tx.insert(publicLandAnimals)
      .values({ publicLandId: change.publicLandId, animalId: ids.animalId })
      .onConflictDoNothing()
      .run();
  }
}

/** The editable fields of a stored hunt. */
function changeOf(h: StoredHunt): HuntChange {
  return {
    location_type: h.location_type,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specifications,
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
    publicLandId: h.publicLandId,
  };
}

// ---------------------------------------------------------------------------
// Export and import
// ---------------------------------------------------------------------------

/** A season's rows as an import, in id order, described by the season's latest import. */
function exportSeason(db: SqliteDb, seasonStartYear: number): SeasonImport {
  const latest = db
    .select()
    .from(imports)
    .where(eq(imports.seasonStartYear, seasonStartYear))
    .orderBy(desc(imports.id))
    .limit(1)
    .get();
  if (!latest) throw new Error(`No imports for season ${String(seasonStartYear)}`);

  const rows = db
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      landKey: publicLands.nameKey,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      specificationsText: hunts.specificationsText,
      bagLimitNotes: hunts.bagLimitNotes,
      sourcePage: hunts.sourcePage,
      sourceText: hunts.sourceText,
      origin: hunts.origin,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
    .where(eq(hunts.seasonStartYear, seasonStartYear))
    .orderBy(asc(hunts.id))
    .all();

  const countiesByHunt = new Map<number, string[]>();
  for (const part of chunks(
    rows.map((r) => r.id),
    IN_CHUNK,
  )) {
    for (const { huntId, name } of db
      .select({ huntId: huntCounties.huntId, name: counties.name })
      .from(huntCounties)
      .innerJoin(counties, eq(counties.id, huntCounties.countyId))
      .where(inArray(huntCounties.huntId, part))
      .orderBy(asc(counties.name))
      .all()) {
      countiesByHunt.set(huntId, [...(countiesByHunt.get(huntId) ?? []), name]);
    }
  }

  return {
    seasonStartYear,
    sourceFile: latest.sourceFile,
    fileSha256: latest.fileSha256,
    llmCalls: latest.llmCalls,
    warnings: JSON.parse(latest.warningsJson) as string[],
    records: rows.map((r): HuntInput => ({
      location_type: LocationTypeSchema.parse(r.locationType),
      location_name: r.locationName,
      counties: countiesByHunt.get(r.id) ?? [],
      animal: r.animal,
      weapon_type: r.weaponType,
      start_date: r.startDate,
      end_date: r.endDate,
      specifications: r.specificationsText === '' ? [] : r.specificationsText.split(SPEC_SEPARATOR),
      bag_limit_notes: r.bagLimitNotes,
      source_page: r.sourcePage,
      source_text: r.sourceText,
      publicLandKey: r.landKey,
      // Staff rows stay protected when the seed file is replayed.
      ...(r.origin === 'manual' ? { origin: 'manual' as const } : {}),
    })),
  };
}

/** The fields the re-import rule compares. */
interface HuntIdentity {
  readonly location_type: string;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
}

/** A staff row of the season being imported: its current values and the booklet values it came from. */
interface ManualRow {
  readonly id: number;
  readonly current: HuntIdentity;
  booklet: HuntIdentity | null;
}

/**
 * The re-import rule, in one transaction:
 *  1. record the import;
 *  2. per new row, delete booklet rows from *earlier* imports with the same location type,
 *     location name, animal and weapon type whose dates overlap it (or, for undated
 *     rows, that are undated in the same season);
 *  3. if a staff row of the season matches the new row (by its current values or by the
 *     booklet values it was edited from), keep the staff row, skip the new one, remember it
 *     as the staff row's revert target, and warn;
 *  4. otherwise insert the row with its county and specification links.
 * Rows of the same import never replace each other, and staff rows are never deleted.
 */
function importSeasonTx(tx: SqliteTx, input: SeasonImport): ImportSummary {
  const { records, seasonStartYear } = input;
  const created = tx
    .insert(imports)
    .values({
      seasonStartYear,
      sourceFile: input.sourceFile,
      fileSha256: input.fileSha256,
      importedAt: new Date().toISOString(),
      llmCalls: input.llmCalls,
      warningsJson: JSON.stringify(input.warnings),
    })
    .returning({ id: imports.id })
    .get();
  const importId = created.id;

  const animalIds = lookupIds(
    tx,
    animals,
    records.map((r) => r.animal),
  );
  const weaponIds = lookupIds(
    tx,
    weaponTypes,
    records.map((r) => r.weapon_type),
  );
  const countyIds = lookupIds(
    tx,
    counties,
    records.flatMap((r) => r.counties),
  );
  const specIds = lookupIds(
    tx,
    specifications,
    records.flatMap((r) => r.specifications.filter((s) => CANONICAL_TAGS.has(s))),
  );
  const landIds = publicLandIds(
    tx,
    records.map((r) => r.publicLandKey).filter((k): k is string => k !== null),
  );
  const manualRows = manualRowsOf(tx, seasonStartYear);

  let rowsReplaced = 0;
  let rowsInserted = 0;
  const warnings: string[] = [];
  for (const record of records) {
    const animalId = idOf(animalIds, record.animal);
    const weaponTypeId = idOf(weaponIds, record.weapon_type);
    rowsReplaced += tx
      .delete(hunts)
      .where(
        and(
          ne(hunts.importId, importId),
          eq(hunts.origin, 'import'),
          eq(hunts.locationType, record.location_type),
          eq(hunts.locationName, record.location_name),
          eq(hunts.animalId, animalId),
          eq(hunts.weaponTypeId, weaponTypeId),
          sameDates(record, seasonStartYear),
        ),
      )
      .returning({ id: hunts.id })
      .all().length;

    const publicLandId = record.publicLandKey === null ? null : (landIds.get(record.publicLandKey) ?? null);
    if (record.origin !== 'manual') {
      const covering = manualRows.filter(
        (m) => sameHunt(record, m.current) || (m.booklet !== null && sameHunt(record, m.booklet)),
      );
      if (covering.length > 0) {
        const booklet: HuntChange = { ...recordFields(record), publicLandId };
        for (const row of covering) {
          tx.update(hunts)
            .set({ importedJson: JSON.stringify(booklet) })
            .where(eq(hunts.id, row.id))
            .run();
          row.booklet = record;
          warnings.push(
            `Kept staff-edited hunt #${String(row.id)} (${record.location_name}, ${record.animal}, ` +
              `${record.weapon_type}) instead of the booklet's row; revert the hunt to use the booklet's version`,
          );
        }
        continue;
      }
    }

    const hunt = tx
      .insert(hunts)
      .values({
        importId,
        seasonStartYear,
        locationType: record.location_type,
        locationName: record.location_name,
        publicLandId,
        animalId,
        weaponTypeId,
        startDate: record.start_date,
        endDate: record.end_date,
        specificationsText: record.specifications.join(SPEC_SEPARATOR),
        bagLimitNotes: record.bag_limit_notes,
        sourcePage: record.source_page,
        sourceText: record.source_text,
        origin: record.origin ?? 'import',
      })
      .returning({ id: hunts.id })
      .get();
    rowsInserted++;

    const countyLinks = record.counties.map((c) => ({ huntId: hunt.id, countyId: idOf(countyIds, c) }));
    if (countyLinks.length > 0) tx.insert(huntCounties).values(countyLinks).onConflictDoNothing().run();
    const specLinks = record.specifications
      .filter((s) => CANONICAL_TAGS.has(s))
      .map((s) => ({ huntId: hunt.id, specificationId: idOf(specIds, s) }));
    if (specLinks.length > 0) tx.insert(huntSpecifications).values(specLinks).onConflictDoNothing().run();
    if (publicLandId !== null) {
      tx.insert(publicLandAnimals).values({ publicLandId, animalId }).onConflictDoNothing().run();
    }
  }

  tx.update(imports)
    .set({ rowsInserted, rowsReplaced, warningsJson: JSON.stringify([...input.warnings, ...warnings]) })
    .where(eq(imports.id, importId))
    .run();
  return { importId, seasonStartYear, rowsInserted, rowsReplaced, rowsKept: records.length - rowsInserted };
}

/** The season's staff rows, with the booklet values each was edited from (if any). */
function manualRowsOf(tx: SqliteTx, seasonStartYear: number): ManualRow[] {
  return tx
    .select({
      id: hunts.id,
      location_type: hunts.locationType,
      location_name: hunts.locationName,
      animal: animals.name,
      weapon_type: weaponTypes.name,
      start_date: hunts.startDate,
      end_date: hunts.endDate,
      importedJson: hunts.importedJson,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), eq(hunts.origin, 'manual')))
    .all()
    .map(({ id, importedJson, ...current }) => ({
      id,
      current,
      booklet: importedJson === null ? null : HuntChangeSchema.parse(JSON.parse(importedJson)),
    }));
}

/** The same identity as the SQL rule: same names, and overlapping dates or both undated. */
function sameHunt(a: HuntIdentity, b: HuntIdentity): boolean {
  if (
    a.location_type !== b.location_type ||
    a.location_name !== b.location_name ||
    a.animal.trim() !== b.animal.trim() ||
    a.weapon_type.trim() !== b.weapon_type.trim()
  ) {
    return false;
  }
  if (a.start_date !== null && a.end_date !== null && b.start_date !== null && b.end_date !== null) {
    return a.start_date <= b.end_date && a.end_date >= b.start_date;
  }
  return a.start_date === null && b.start_date === null;
}

function recordFields(record: HuntInput): Omit<HuntChange, 'publicLandId'> {
  return {
    location_type: record.location_type,
    location_name: record.location_name,
    counties: record.counties,
    animal: record.animal,
    weapon_type: record.weapon_type,
    start_date: record.start_date,
    end_date: record.end_date,
    specifications: record.specifications,
    bag_limit_notes: record.bag_limit_notes,
    source_page: record.source_page,
    source_text: record.source_text,
  };
}

/** Overlapping dated rows (inclusive), or undated rows of the same season. */
function sameDates(record: HuntInput, seasonStartYear: number): SQL | undefined {
  if (record.start_date !== null && record.end_date !== null) {
    return and(lte(hunts.startDate, record.end_date), gte(hunts.endDate, record.start_date));
  }
  return and(isNull(hunts.startDate), eq(hunts.seasonStartYear, seasonStartYear));
}

function publicLandIds(tx: SqliteTx, keys: readonly string[]): Map<string, number> {
  const ids = new Map<string, number>();
  for (const part of chunks([...new Set(keys)], IN_CHUNK)) {
    const rows = tx
      .select({ id: publicLands.id, key: publicLands.nameKey })
      .from(publicLands)
      .where(inArray(publicLands.nameKey, part))
      .all();
    for (const row of rows) ids.set(row.key, row.id);
  }
  return ids;
}
